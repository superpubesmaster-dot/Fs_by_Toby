import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { HOME_VIRTUAL, resolveSandboxPath } from './sandbox.ts';

const execFileAsync = promisify(execFile);

export interface GithubUser {
  login: string;
  name: string | null;
  avatar_url: string;
  html_url: string;
  public_repos: number;
}

interface GithubSession {
  token: string;
  user: GithubUser;
  authMode: 'oauth' | 'pat';
  createdAt: number;
}

const sessions = new Map<string, GithubSession>();
const oauthStates = new Map<string, number>();

export function createSession(token: string, user: GithubUser, authMode: 'oauth' | 'pat'): string {
  const sessionId = crypto.randomBytes(32).toString('hex');
  sessions.set(sessionId, {
    token,
    user,
    authMode,
    createdAt: Date.now(),
  });
  return sessionId;
}

export function getSessionById(sessionId: string | undefined | null): GithubSession | null {
  if (!sessionId) return null;
  return sessions.get(sessionId) || null;
}

export function deleteSession(sessionId: string | undefined | null): void {
  if (sessionId) sessions.delete(sessionId);
}

export function createOAuthState(): string {
  const state = crypto.randomBytes(16).toString('hex');
  oauthStates.set(state, Date.now());
  // Prune states older than 15 minutes
  const cutoff = Date.now() - 15 * 60 * 1000;
  for (const [k, ts] of oauthStates.entries()) {
    if (ts < cutoff) oauthStates.delete(k);
  }
  return state;
}

export function verifyOAuthState(state: string | undefined): boolean {
  if (!state || !oauthStates.has(state)) return false;
  oauthStates.delete(state);
  return true;
}

export function isOAuthConfigured(): boolean {
  return Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
}

export function getAppBaseUrl(): string {
  const raw = process.env.APP_URL || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export async function fetchGithubUser(token: string): Promise<GithubUser> {
  const res = await fetch('https://api.github.com/user', {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'DroidFS-Workbench',
    },
  });
  if (!res.ok) {
    throw new Error(`GitHub authentication failed (${res.status})`);
  }
  const data = (await res.json()) as GithubUser;
  return {
    login: data.login,
    name: data.name,
    avatar_url: data.avatar_url,
    html_url: data.html_url,
    public_repos: data.public_repos,
  };
}

export async function listGithubRepos(token: string) {
  const res = await fetch('https://api.github.com/user/repos?sort=updated&per_page=30&affiliation=owner,collaborator', {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'DroidFS-Workbench',
    },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch repositories (${res.status})`);
  }
  const repos = (await res.json()) as Array<{
    id: number;
    name: string;
    full_name: string;
    private: boolean;
    html_url: string;
    clone_url: string;
    description: string | null;
    default_branch: string;
    language: string | null;
    updated_at: string;
    stargazers_count: number;
  }>;
  return repos.map((r) => ({
    id: r.id,
    name: r.name,
    full_name: r.full_name,
    private: r.private,
    html_url: r.html_url,
    clone_url: r.clone_url,
    description: r.description,
    default_branch: r.default_branch,
    language: r.language,
    updated_at: r.updated_at,
    stargazers_count: r.stargazers_count,
  }));
}

export async function createGithubRepo(
  token: string,
  name: string,
  description: string,
  isPrivate: boolean
) {
  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(name)) {
    throw new Error('Invalid repository name');
  }
  const res = await fetch('https://api.github.com/user/repos', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'DroidFS-Workbench',
    },
    body: JSON.stringify({
      name,
      description,
      private: isPrivate,
      auto_init: true,
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub create repo failed (${res.status}): ${errText}`);
  }
  return await res.json();
}

export function buildGitAuthArgs(token: string | undefined): string[] {
  if (!token) return [];
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
  return ['-c', `http.https://github.com/.extraheader=AUTHORIZATION: basic ${basic}`];
}

export function validateGithubHttpsUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Invalid repository URL');
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'github.com') {
    throw new Error('Only https://github.com repository URLs are permitted');
  }
  if (!/^\/[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+(\.git)?$/.test(parsed.pathname)) {
    throw new Error('Invalid GitHub repository path');
  }
  return parsed.toString();
}

export async function cloneGithubRepoToSandbox(
  cloneUrl: string,
  targetName: string,
  token?: string
): Promise<{ virtualPath: string; output: string }> {
  const safeUrl = validateGithubHttpsUrl(cloneUrl);
  const cleanName = targetName.replace(/\.git$/, '');
  if (!/^[a-zA-Z0-9._-]+$/.test(cleanName)) {
    throw new Error('Invalid target folder name');
  }

  const destVirtual = `${HOME_VIRTUAL}/repos/${cleanName}`;
  const { absPath } = resolveSandboxPath(destVirtual, '/');
  if (fs.existsSync(absPath)) {
    throw new Error(`Target directory already exists: ${destVirtual}`);
  }

  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  const args = [...buildGitAuthArgs(token), 'clone', safeUrl, absPath];
  const { stdout, stderr } = await execFileAsync('git', args, {
    timeout: 30000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });

  return {
    virtualPath: destVirtual,
    output: [stdout, stderr].filter(Boolean).join('\n').trim() || `Cloned into ${destVirtual}`,
  };
}

export async function getSandboxGitStatus(virtualDir: string) {
  const { virtualPath, absPath } = resolveSandboxPath(virtualDir, '/');
  if (!fs.existsSync(absPath)) {
    throw new Error(`Directory not found: ${virtualPath}`);
  }

  try {
    await execFileAsync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: absPath });
  } catch {
    return {
      isRepo: false,
      path: virtualPath,
      branch: null,
      remoteUrl: null,
      changes: [] as Array<{ code: string; file: string }>,
      commits: [] as Array<{ hash: string; subject: string; date: string; author: string }>,
    };
  }

  let branch = 'main';
  try {
    const b = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: absPath });
    branch = b.stdout.trim() || 'main';
  } catch {
    branch = 'main';
  }

  let remoteUrl: string | null = null;
  try {
    const r = await execFileAsync('git', ['remote', 'get-url', 'origin'], { cwd: absPath });
    remoteUrl = r.stdout.trim() || null;
  } catch {
    remoteUrl = null;
  }

  const st = await execFileAsync('git', ['status', '--porcelain'], { cwd: absPath });
  const changes = st.stdout
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => ({
      code: line.slice(0, 2).trim() || 'M',
      file: line.slice(3).trim(),
    }));

  let commits: Array<{ hash: string; subject: string; date: string; author: string }> = [];
  try {
    const log = await execFileAsync(
      'git',
      ['log', '-n', '10', '--pretty=format:%h|%s|%cr|%an'],
      { cwd: absPath }
    );
    commits = log.stdout
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [hash, subject, date, author] = line.split('|');
        return { hash, subject, date, author };
      });
  } catch {
    commits = [];
  }

  return {
    isRepo: true,
    path: virtualPath,
    branch,
    remoteUrl,
    changes,
    commits,
  };
}

export async function runSandboxGitAction(
  virtualDir: string,
  action: 'init' | 'commit' | 'push' | 'pull',
  options: { message?: string; remoteUrl?: string; branch?: string },
  session?: GithubSession | null
): Promise<{ output: string }> {
  const { virtualPath, absPath } = resolveSandboxPath(virtualDir, '/');
  if (!fs.existsSync(absPath)) {
    throw new Error(`Directory not found: ${virtualPath}`);
  }

  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };

  if (action === 'init') {
    const { stdout, stderr } = await execFileAsync('git', ['init', '-b', 'main'], { cwd: absPath, env });
    if (options.remoteUrl) {
      const safeUrl = validateGithubHttpsUrl(options.remoteUrl);
      await execFileAsync('git', ['remote', 'add', 'origin', safeUrl], { cwd: absPath, env }).catch(() =>
        execFileAsync('git', ['remote', 'set-url', 'origin', safeUrl], { cwd: absPath, env })
      );
    }
    return { output: [stdout, stderr].filter(Boolean).join('\n').trim() || 'Initialized git repository' };
  }

  if (action === 'commit') {
    const msg = (options.message || '').trim() || 'Update from DroidFS';
    await execFileAsync('git', ['add', '-A'], { cwd: absPath, env });
    const authorName = session?.user.name || session?.user.login || 'DroidFS User';
    const authorEmail = session?.user.login
      ? `${session.user.login}@users.noreply.github.com`
      : 'user@droidfs.local';
    const { stdout, stderr } = await execFileAsync(
      'git',
      ['-c', `user.name=${authorName}`, '-c', `user.email=${authorEmail}`, 'commit', '-m', msg],
      { cwd: absPath, env }
    );
    return { output: [stdout, stderr].filter(Boolean).join('\n').trim() };
  }

  if (action === 'push') {
    if (!session?.token) {
      throw new Error('Connect your GitHub account before pushing to remote.');
    }
    if (options.remoteUrl) {
      const safeUrl = validateGithubHttpsUrl(options.remoteUrl);
      await execFileAsync('git', ['remote', 'set-url', 'origin', safeUrl], { cwd: absPath, env }).catch(() =>
        execFileAsync('git', ['remote', 'add', 'origin', safeUrl], { cwd: absPath, env })
      );
    }
    const bRes = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: absPath, env });
    const branch = options.branch || bRes.stdout.trim() || 'main';
    const args = [...buildGitAuthArgs(session.token), 'push', '-u', 'origin', branch];
    const { stdout, stderr } = await execFileAsync('git', args, { cwd: absPath, env, timeout: 30000 });
    return { output: [stdout, stderr].filter(Boolean).join('\n').trim() || `Pushed ${branch} to origin` };
  }

  if (action === 'pull') {
    const args = [...buildGitAuthArgs(session?.token), 'pull', '--ff-only'];
    const { stdout, stderr } = await execFileAsync('git', args, { cwd: absPath, env, timeout: 30000 });
    return { output: [stdout, stderr].filter(Boolean).join('\n').trim() };
  }

  throw new Error('Unsupported git action');
}

export async function deployScriptToGithubGist(
  token: string,
  filename: string,
  content: string,
  description: string,
  isPublic: boolean
) {
  const cleanName = path.basename(filename);
  const res = await fetch('https://api.github.com/gists', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'DroidFS-Workbench',
    },
    body: JSON.stringify({
      description: description || `Deployed from DroidFS: ${cleanName}`,
      public: isPublic,
      files: {
        [cleanName]: { content },
      },
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub Gist deployment failed (${res.status}): ${errText}`);
  }
  const gist = (await res.json()) as { id: string; html_url: string; raw_url?: string };
  return {
    id: gist.id,
    html_url: gist.html_url,
  };
}
