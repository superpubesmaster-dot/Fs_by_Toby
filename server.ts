import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  cloneGithubRepoToSandbox,
  createGithubRepo,
  createOAuthState,
  createSession,
  deleteSession,
  deployScriptToGithubGist,
  fetchGithubUser,
  getAppBaseUrl,
  getSandboxGitStatus,
  getSessionById,
  isOAuthConfigured,
  listGithubRepos,
  runSandboxGitAction,
  verifyOAuthState,
} from './server/github.ts';
import {
  getPackagesOverview,
  installPackages,
  removePackages,
  updateRepositories,
} from './server/packages.ts';
import {
  computeDirStats,
  copyEntry,
  createDirectory,
  deleteEntry,
  ensureSandboxSeeded,
  HOME_VIRTUAL,
  listDirectory,
  readFileContent,
  renameEntry,
  resolveSandboxPath,
  SANDBOX_ROOT,
  SDCARD_VIRTUAL,
  setFileMeta,
  writeFileContent,
} from './server/sandbox.ts';
import {
  executeTerminalLine,
  runScriptDirect,
  type TerminalSessionState,
} from './server/terminal.ts';

const PORT = 3000;

ensureSandboxSeeded();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

function extractSessionId(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    const parts = cookieHeader.split(';');
    for (const part of parts) {
      const [k, ...v] = part.trim().split('=');
      if (k === 'droidfs_session') {
        return decodeURIComponent(v.join('='));
      }
    }
  }
  return null;
}

function setSessionCookie(res: Response, sessionId: string): void {
  res.cookie('droidfs_session', sessionId, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

function requireGithubSession(req: Request, res: Response, next: NextFunction): void {
  const sid = extractSessionId(req);
  const session = getSessionById(sid);
  if (!session) {
    res.status(401).json({ error: 'GitHub account is not connected.' });
    return;
  }
  (req as Request & { ghSession: typeof session }).ghSession = session;
  next();
}

// ==========================================
// Filesystem API Routes
// ==========================================

app.get('/api/fs/list', (req: Request, res: Response) => {
  try {
    const targetPath = typeof req.query.path === 'string' ? req.query.path : HOME_VIRTUAL;
    const showHidden = req.query.hidden !== 'false';
    const data = listDirectory(targetPath, showHidden);
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to list directory' });
  }
});

app.get('/api/fs/read', (req: Request, res: Response) => {
  try {
    const targetPath = typeof req.query.path === 'string' ? req.query.path : '';
    if (!targetPath) {
      res.status(400).json({ error: 'Missing path parameter' });
      return;
    }
    const data = readFileContent(targetPath);
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to read file' });
  }
});

app.post('/api/fs/write', (req: Request, res: Response) => {
  try {
    const { path: targetPath, content, executable } = req.body as {
      path?: string;
      content?: string;
      executable?: boolean;
    };
    if (typeof targetPath !== 'string' || typeof content !== 'string') {
      res.status(400).json({ error: 'Invalid path or content' });
      return;
    }
    writeFileContent(targetPath, content, { executable });
    res.json({ ok: true, path: resolveSandboxPath(targetPath, '/').virtualPath });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to write file' });
  }
});

app.post('/api/fs/mkdir', (req: Request, res: Response) => {
  try {
    const { path: targetPath } = req.body as { path?: string };
    if (typeof targetPath !== 'string' || !targetPath.trim()) {
      res.status(400).json({ error: 'Invalid folder path' });
      return;
    }
    createDirectory(targetPath);
    res.json({ ok: true, path: resolveSandboxPath(targetPath, '/').virtualPath });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create folder' });
  }
});

app.post('/api/fs/delete', (req: Request, res: Response) => {
  try {
    const { path: targetPath } = req.body as { path?: string };
    if (typeof targetPath !== 'string' || !targetPath.trim()) {
      res.status(400).json({ error: 'Invalid path' });
      return;
    }
    deleteEntry(targetPath);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete entry' });
  }
});

app.post('/api/fs/rename', (req: Request, res: Response) => {
  try {
    const { oldPath, newPath } = req.body as { oldPath?: string; newPath?: string };
    if (typeof oldPath !== 'string' || typeof newPath !== 'string') {
      res.status(400).json({ error: 'Invalid rename parameters' });
      return;
    }
    const updated = renameEntry(oldPath, newPath);
    res.json({ ok: true, path: updated });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to rename entry' });
  }
});

app.post('/api/fs/copy', (req: Request, res: Response) => {
  try {
    const { sourcePath, targetPath } = req.body as { sourcePath?: string; targetPath?: string };
    if (typeof sourcePath !== 'string' || typeof targetPath !== 'string') {
      res.status(400).json({ error: 'Invalid copy parameters' });
      return;
    }
    const copied = copyEntry(sourcePath, targetPath);
    res.json({ ok: true, path: copied });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to copy entry' });
  }
});

app.post('/api/fs/batch', (req: Request, res: Response) => {
  try {
    const { action, items, targetDir } = req.body as {
      action?: 'copy' | 'move' | 'delete';
      items?: string[];
      targetDir?: string;
    };
    if (!action || !['copy', 'move', 'delete'].includes(action)) {
      res.status(400).json({ error: 'Invalid batch action' });
      return;
    }
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Select at least one file or folder' });
      return;
    }

    if (action === 'delete') {
      for (const item of items) {
        deleteEntry(String(item));
      }
      res.json({ ok: true, action, count: items.length });
      return;
    }

    if (typeof targetDir !== 'string' || !targetDir.trim()) {
      res.status(400).json({ error: 'Target directory is required for copy or move' });
      return;
    }

    const resolvedTargetDir = resolveSandboxPath(targetDir, '/');
    if (!fs.existsSync(resolvedTargetDir.absPath) || !fs.statSync(resolvedTargetDir.absPath).isDirectory()) {
      res.status(400).json({ error: `Target is not a directory: ${resolvedTargetDir.virtualPath}` });
      return;
    }

    const processed: string[] = [];
    for (const rawItem of items) {
      const src = resolveSandboxPath(String(rawItem), '/');
      if (!fs.existsSync(src.absPath)) {
        throw new Error(`Source not found: ${src.virtualPath}`);
      }
      const baseName = path.posix.basename(src.virtualPath);
      let destVirtual =
        resolvedTargetDir.virtualPath === '/'
          ? `/${baseName}`
          : `${resolvedTargetDir.virtualPath}/${baseName}`;

      if (destVirtual === src.virtualPath || destVirtual.startsWith(`${src.virtualPath}/`)) {
        if (action === 'move') {
          throw new Error(`Cannot move "${baseName}" into itself`);
        }
        // Generate non-colliding copy name in same folder
        const ext = path.posix.extname(baseName);
        const stem = ext ? baseName.slice(0, -ext.length) : baseName;
        let idx = 1;
        while (fs.existsSync(resolveSandboxPath(destVirtual, '/').absPath)) {
          const candidate = `${stem}-copy${idx > 1 ? idx : ''}${ext}`;
          destVirtual =
            resolvedTargetDir.virtualPath === '/'
              ? `/${candidate}`
              : `${resolvedTargetDir.virtualPath}/${candidate}`;
          idx++;
        }
      }

      if (action === 'copy') {
        processed.push(copyEntry(src.virtualPath, destVirtual));
      } else {
        processed.push(renameEntry(src.virtualPath, destVirtual));
      }
    }

    res.json({
      ok: true,
      action,
      count: processed.length,
      targetDir: resolvedTargetDir.virtualPath,
      paths: processed,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Batch operation failed' });
  }
});

app.get('/api/fs/suggest', (req: Request, res: Response) => {
  try {
    const cwd = typeof req.query.cwd === 'string' && req.query.cwd ? req.query.cwd : HOME_VIRTUAL;
    const prefix = typeof req.query.prefix === 'string' ? req.query.prefix : '';
    const dirsOnly = req.query.dirsOnly === 'true';

    let dirPart = '';
    let stem = prefix;
    if (prefix.endsWith('/')) {
      dirPart = prefix;
      stem = '';
    } else {
      const lastSlash = prefix.lastIndexOf('/');
      if (lastSlash >= 0) {
        dirPart = prefix.slice(0, lastSlash + 1);
        stem = prefix.slice(lastSlash + 1);
      }
    }

    const { virtualPath } = resolveSandboxPath(dirPart || cwd, cwd);
    const { entries } = listDirectory(virtualPath, true);
    const lowerStem = stem.toLowerCase();

    const suggestions = entries
      .filter((e) => (!dirsOnly || e.type === 'dir') && e.name.toLowerCase().startsWith(lowerStem))
      .slice(0, 12)
      .map((e) => ({
        name: e.name,
        type: e.type,
        virtualPath: e.path,
        completion: `${dirPart}${e.name}${e.type === 'dir' ? '/' : ''}`,
        size: e.size,
      }));

    res.json({ baseDir: virtualPath, suggestions });
  } catch {
    res.json({ baseDir: HOME_VIRTUAL, suggestions: [] });
  }
});

app.post('/api/fs/chmod', (req: Request, res: Response) => {
  try {
    const { path: targetPath, executable } = req.body as { path?: string; executable?: boolean };
    if (typeof targetPath !== 'string') {
      res.status(400).json({ error: 'Invalid path' });
      return;
    }
    const { virtualPath, absPath } = resolveSandboxPath(targetPath, '/');
    if (!fs.existsSync(absPath)) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    const execFlag = Boolean(executable);
    setFileMeta(virtualPath, { mode: execFlag ? 'rwxr-xr-x' : 'rw-r--r--', executable: execFlag });
    try {
      fs.chmodSync(absPath, execFlag ? 0o755 : 0o644);
    } catch {
      // ignore
    }
    res.json({ ok: true, executable: execFlag });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update permissions' });
  }
});

app.get('/api/fs/stats', (_req: Request, res: Response) => {
  const sdStats = computeDirStats(resolveSandboxPath(SDCARD_VIRTUAL, '/').absPath);
  const homeStats = computeDirStats(resolveSandboxPath(HOME_VIRTUAL, '/').absPath);
  const totalStats = computeDirStats(SANDBOX_ROOT);
  res.json({
    sdcard: sdStats,
    home: homeStats,
    total: totalStats,
    homePath: HOME_VIRTUAL,
    sdcardPath: SDCARD_VIRTUAL,
  });
});

app.get('/api/fs/download', (req: Request, res: Response) => {
  try {
    const targetPath = typeof req.query.path === 'string' ? req.query.path : '';
    const { absPath } = resolveSandboxPath(targetPath, '/');
    if (!fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    res.download(absPath, path.basename(absPath));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Download failed' });
  }
});

// ==========================================
// Terminal & Multi-Language Execution Routes
// ==========================================

app.post('/api/terminal/exec', async (req: Request, res: Response) => {
  try {
    const { command, session } = req.body as {
      command?: string;
      session?: Partial<TerminalSessionState>;
    };
    if (typeof command !== 'string') {
      res.status(400).json({ error: 'Command must be a string' });
      return;
    }

    const safeSession: TerminalSessionState = {
      cwd: typeof session?.cwd === 'string' ? resolveSandboxPath(session.cwd, '/').virtualPath : HOME_VIRTUAL,
      user: session?.user === 'root' ? 'root' : 'u0_a241',
      env:
        session?.env && typeof session.env === 'object'
          ? { ...session.env }
          : { HOME: HOME_VIRTUAL, PATH: '/usr/local/bin:/usr/bin:/bin' },
    };

    const ghSession = getSessionById(extractSessionId(req));
    const result = await executeTerminalLine(command, safeSession, ghSession?.token);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Terminal execution error' });
  }
});

app.post('/api/terminal/run-file', async (req: Request, res: Response) => {
  try {
    const { path: targetPath, user } = req.body as { path?: string; user?: 'u0_a241' | 'root' };
    if (typeof targetPath !== 'string' || !targetPath.trim()) {
      res.status(400).json({ error: 'Missing script path' });
      return;
    }
    const ghSession = getSessionById(extractSessionId(req));
    const result = await runScriptDirect(targetPath, user === 'root' ? 'root' : 'u0_a241', ghSession?.token);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Script execution error' });
  }
});

// ==========================================
// Linux Package Manager (apt & pkg) Routes
// ==========================================

app.get('/api/packages', (_req: Request, res: Response) => {
  res.json(getPackagesOverview());
});

app.post('/api/packages/update', (_req: Request, res: Response) => {
  res.json(updateRepositories());
});

app.post('/api/packages/install', (req: Request, res: Response) => {
  const { names } = req.body as { names?: string[] };
  if (!Array.isArray(names) || names.length === 0) {
    res.status(400).json({ error: 'Provide package names array' });
    return;
  }
  const result = installPackages(names.map(String));
  res.status(result.ok ? 200 : 400).json(result);
});

app.post('/api/packages/remove', (req: Request, res: Response) => {
  const { names } = req.body as { names?: string[] };
  if (!Array.isArray(names) || names.length === 0) {
    res.status(400).json({ error: 'Provide package names array' });
    return;
  }
  const result = removePackages(names.map(String));
  res.status(result.ok ? 200 : 400).json(result);
});

// ==========================================
// GitHub OAuth & PAT Auth Routes
// ==========================================

app.get('/api/auth/github/status', (req: Request, res: Response) => {
  const sid = extractSessionId(req);
  const session = getSessionById(sid);
  const baseUrl = getAppBaseUrl();
  res.json({
    connected: Boolean(session),
    user: session?.user || null,
    authMode: session?.authMode || null,
    oauthConfigured: isOAuthConfigured(),
    callbackUrl: `${baseUrl}/auth/callback`,
  });
});

app.get('/api/auth/github/url', (_req: Request, res: Response) => {
  if (!isOAuthConfigured()) {
    res.status(400).json({
      error: 'GitHub OAuth credentials (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET) are not set. Connect with a Personal Access Token or configure OAuth.',
    });
    return;
  }
  const state = createOAuthState();
  const redirectUri = `${getAppBaseUrl()}/auth/callback`;
  const params = new URLSearchParams({
    client_id: process.env.GITHUB_CLIENT_ID!,
    redirect_uri: redirectUri,
    scope: 'repo gist read:user workflow',
    state,
  });
  res.json({ url: `https://github.com/login/oauth/authorize?${params.toString()}` });
});

async function handleOAuthCallback(req: Request, res: Response): Promise<void> {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';

  if (!code || !verifyOAuthState(state)) {
    res.status(400).send(`
      <html><body style="font-family:sans-serif;background:#0b0f17;color:#e2e8f0;padding:24px;">
        <p>GitHub OAuth verification failed or expired. Please close this window and try again.</p>
      </body></html>
    `);
    return;
  }

  try {
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: process.env.GITHUB_CLIENT_ID,
        client_secret: process.env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: `${getAppBaseUrl()}/auth/callback`,
      }),
    });

    const tokenData = (await tokenRes.json()) as { access_token?: string; error_description?: string };
    if (!tokenData.access_token) {
      throw new Error(tokenData.error_description || 'Token exchange failed');
    }

    const user = await fetchGithubUser(tokenData.access_token);
    const sessionId = createSession(tokenData.access_token, user, 'oauth');
    setSessionCookie(res, sessionId);

    res.send(`
      <html>
        <body style="font-family:sans-serif;background:#0b0f17;color:#e2e8f0;padding:24px;">
          <script>
            if (window.opener) {
              window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS', sessionToken: ${JSON.stringify(sessionId)} }, '*');
              window.close();
            } else {
              window.location.href = '/';
            }
          </script>
          <p>GitHub connected. You can close this window.</p>
        </body>
      </html>
    `);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'OAuth error';
    res.status(500).send(`
      <html><body style="font-family:sans-serif;background:#0b0f17;color:#fca5a5;padding:24px;">
        <p>GitHub connection error: ${message.replace(/</g, '&lt;')}</p>
      </body></html>
    `);
  }
}

app.get(['/auth/callback', '/auth/callback/'], handleOAuthCallback);

app.post('/api/auth/github/pat', async (req: Request, res: Response) => {
  try {
    const { token } = req.body as { token?: string };
    if (typeof token !== 'string' || !token.trim()) {
      res.status(400).json({ error: 'Provide a valid GitHub Personal Access Token.' });
      return;
    }
    const cleanToken = token.trim();
    const user = await fetchGithubUser(cleanToken);
    const sessionId = createSession(cleanToken, user, 'pat');
    setSessionCookie(res, sessionId);
    res.json({ connected: true, user, sessionToken: sessionId });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Invalid GitHub token' });
  }
});

app.post('/api/auth/github/logout', (req: Request, res: Response) => {
  const sid = extractSessionId(req);
  deleteSession(sid);
  res.clearCookie('droidfs_session', { path: '/', sameSite: 'none', secure: true });
  res.json({ ok: true });
});

// ==========================================
// GitHub Repository & Sandbox Git Routes
// ==========================================

app.get('/api/github/repos', requireGithubSession, async (req: Request, res: Response) => {
  try {
    const { ghSession } = req as Request & { ghSession: NonNullable<ReturnType<typeof getSessionById>> };
    const repos = await listGithubRepos(ghSession.token);
    res.json({ repos });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to load repos' });
  }
});

app.post('/api/github/repos', requireGithubSession, async (req: Request, res: Response) => {
  try {
    const { ghSession } = req as Request & { ghSession: NonNullable<ReturnType<typeof getSessionById>> };
    const { name, description, isPrivate } = req.body as {
      name?: string;
      description?: string;
      isPrivate?: boolean;
    };
    if (!name) {
      res.status(400).json({ error: 'Repository name is required' });
      return;
    }
    const created = await createGithubRepo(ghSession.token, name.trim(), description || '', Boolean(isPrivate));
    res.json({ repo: created });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create repository' });
  }
});

app.post('/api/github/clone', async (req: Request, res: Response) => {
  try {
    const { cloneUrl, folderName } = req.body as { cloneUrl?: string; folderName?: string };
    if (typeof cloneUrl !== 'string' || !cloneUrl.trim()) {
      res.status(400).json({ error: 'cloneUrl is required' });
      return;
    }
    const ghSession = getSessionById(extractSessionId(req));
    const derivedName =
      folderName?.trim() || path.basename(new URL(cloneUrl).pathname).replace(/\.git$/, '') || 'repo';
    const result = await cloneGithubRepoToSandbox(cloneUrl.trim(), derivedName, ghSession?.token);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Clone failed' });
  }
});

app.get('/api/github/git-status', async (req: Request, res: Response) => {
  try {
    const dir = typeof req.query.path === 'string' ? req.query.path : HOME_VIRTUAL;
    const status = await getSandboxGitStatus(dir);
    res.json(status);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to read git status' });
  }
});

app.post('/api/github/git-action', async (req: Request, res: Response) => {
  try {
    const { path: dir, action, message, remoteUrl, branch } = req.body as {
      path?: string;
      action?: 'init' | 'commit' | 'push' | 'pull';
      message?: string;
      remoteUrl?: string;
      branch?: string;
    };
    if (!dir || !action) {
      res.status(400).json({ error: 'path and action are required' });
      return;
    }
    const ghSession = getSessionById(extractSessionId(req));
    const result = await runSandboxGitAction(dir, action, { message, remoteUrl, branch }, ghSession);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Git action failed' });
  }
});

app.post('/api/github/deploy-gist', requireGithubSession, async (req: Request, res: Response) => {
  try {
    const { ghSession } = req as Request & { ghSession: NonNullable<ReturnType<typeof getSessionById>> };
    const { path: virtualFilePath, description, isPublic } = req.body as {
      path?: string;
      description?: string;
      isPublic?: boolean;
    };
    if (!virtualFilePath) {
      res.status(400).json({ error: 'File path is required' });
      return;
    }
    const fileData = readFileContent(virtualFilePath);
    const gist = await deployScriptToGithubGist(
      ghSession.token,
      fileData.name,
      fileData.content,
      description || '',
      Boolean(isPublic)
    );
    res.json({ gist });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Deployment failed' });
  }
});

// ==========================================
// Vite Dev Middleware / Production Static Serve
// ==========================================

async function startServer(): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DroidFS server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DroidFS server:', err);
  process.exit(1);
});
