import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { buildGitAuthArgs, validateGithubHttpsUrl } from './github.ts';
import {
  getPackagesOverview,
  installPackages,
  isPackageInstalled,
  removePackages,
  REPO_CATALOG,
  updateRepositories,
} from './packages.ts';
import {
  computeDirStats,
  copyEntry,
  createDirectory,
  deleteEntry,
  HOME_VIRTUAL,
  isSystemProtectedPath,
  listDirectory,
  loadMetaMap,
  readFileContent,
  renameEntry,
  resolveSandboxPath,
  SANDBOX_ROOT,
  saveMetaMap,
  SDCARD_VIRTUAL,
  setFileMeta,
  writeFileContent,
} from './sandbox.ts';

const execFileAsync = promisify(execFile);

export interface TerminalSessionState {
  cwd: string;
  user: 'u0_a241' | 'root';
  env: Record<string, string>;
}

export interface TerminalExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  clear?: boolean;
  session: TerminalSessionState;
}

const UNSAFE_GIT_FLAGS = new Set([
  '--upload-pack',
  '--receive-pack',
  '--exec',
  '-u',
]);

function tokenizeLine(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escaped = true;
      continue;
    }
    if ((ch === '"' || ch === "'") && !quote) {
      quote = ch;
      continue;
    }
    if (ch === quote) {
      quote = null;
      continue;
    }
    if (!quote && /\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    if (!quote && (ch === '>' || ch === '|' || ch === ';')) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      if (ch === '>' && input[i + 1] === '>') {
        tokens.push('>>');
        i++;
      } else {
        tokens.push(ch);
      }
      continue;
    }
    if (!quote && ch === '&' && input[i + 1] === '&') {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      tokens.push('&&');
      i++;
      continue;
    }
    current += ch;
  }
  if (current.length > 0) tokens.push(current);
  return tokens;
}

function expandEnvVars(arg: string, session: TerminalSessionState): string {
  return arg.replace(/\$([A-Z_][A-Z0-9_]*)/g, (_, name: string) => {
    if (name === 'PWD') return session.cwd;
    if (name === 'USER') return session.user;
    if (name === 'HOME') return HOME_VIRTUAL;
    return session.env[name] ?? '';
  });
}

function formatBytesHuman(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}K`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}M`;
}

function buildTree(virtualDir: string, prefix = '', depth = 0): string[] {
  if (depth > 3) return [];
  const { entries } = listDirectory(virtualDir, false);
  const lines: string[] = [];
  entries.forEach((entry, idx) => {
    const isLast = idx === entries.length - 1;
    const connector = isLast ? '└── ' : '├── ';
    lines.push(`${prefix}${connector}${entry.name}${entry.type === 'dir' ? '/' : ''}`);
    if (entry.type === 'dir') {
      const nextPrefix = prefix + (isLast ? '    ' : '│   ');
      lines.push(...buildTree(entry.path, nextPrefix, depth + 1));
    }
  });
  return lines;
}

async function runHostRuntime(
  binary: string,
  args: string[],
  absCwd: string,
  session: TerminalSessionState
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  try {
    const { stdout, stderr } = await execFileAsync(binary, args, {
      cwd: absCwd,
      timeout: 10000,
      maxBuffer: 1024 * 512,
      env: {
        PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
        HOME: resolveSandboxPath(HOME_VIRTUAL, '/').absPath,
        USER: session.user,
        LANG: 'en_US.UTF-8',
        ...session.env,
      },
    });
    return { stdout: stdout.replace(/\n$/, ''), stderr: stderr.replace(/\n$/, ''), exitCode: 0 };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; code?: number; message?: string };
    return {
      stdout: (e.stdout || '').replace(/\n$/, ''),
      stderr: (e.stderr || e.message || 'Execution failed').replace(/\n$/, ''),
      exitCode: typeof e.code === 'number' ? e.code : 1,
    };
  }
}

async function runSingleCommand(
  rawTokens: string[],
  session: TerminalSessionState,
  stdinText: string,
  githubToken?: string
): Promise<{ stdout: string; stderr: string; exitCode: number; clear?: boolean }> {
  if (rawTokens.length === 0) return { stdout: '', stderr: '', exitCode: 0 };
  const tokens = rawTokens.map((t) => expandEnvVars(t, session));
  let cmd = tokens[0];
  let args = tokens.slice(1);
  let effectiveUser = session.user;

  // Handle sudo elevation
  if (cmd === 'sudo') {
    if (args.length === 0) {
      return {
        stdout: '',
        stderr: 'usage: sudo <command> [args...]',
        exitCode: 1,
      };
    }
    if (args[0] === 'su' || args[0] === '-i' || args[0] === '-s') {
      session.user = 'root';
      return { stdout: 'Elevated shell session to root (uid=0).', stderr: '', exitCode: 0 };
    }
    effectiveUser = 'root';
    cmd = args[0];
    args = args.slice(1);
  }

  // Handle su
  if (cmd === 'su') {
    const target = args[0] || 'root';
    if (target === 'root' || target === '-') {
      session.user = 'root';
      return { stdout: 'Switched user to root (uid=0). Type "exit" to return.', stderr: '', exitCode: 0 };
    }
    if (target === 'u0_a241') {
      session.user = 'u0_a241';
      return { stdout: 'Switched user to u0_a241.', stderr: '', exitCode: 0 };
    }
    return { stdout: '', stderr: `su: user ${target} does not exist`, exitCode: 1 };
  }

  if (cmd === 'exit') {
    if (session.user === 'root') {
      session.user = 'u0_a241';
      return { stdout: 'logout (returned to u0_a241)', stderr: '', exitCode: 0 };
    }
    return { stdout: 'Shell session remains active in browser tab.', stderr: '', exitCode: 0 };
  }

  const { absPath: absCwd } = resolveSandboxPath(session.cwd, '/');

  switch (cmd) {
    case 'clear':
      return { stdout: '', stderr: '', exitCode: 0, clear: true };

    case 'help':
      return {
        stdout: [
          'DroidFS Linux Shell Built-ins & Runtimes:',
          '  Navigation : pwd, cd, ls [-la|-lh], tree, find, stat',
          '  Files      : cat, head, tail, touch, mkdir [-p], rm [-rf], cp, mv, chmod, chown',
          '  Text       : echo, grep [-i|-n], wc [-l|-w]',
          '  Privilege  : sudo <cmd>, su, whoami, id',
          '  Packages   : pkg <update|search|install|remove|list>, sudo apt <...>',
          '  Languages  : python3, node, tsx, gcc, g++, bash, ./<script>',
          '  Git/GitHub : git <status|init|add|commit|log|branch|clone|push|pull>',
        ].join('\n'),
        stderr: '',
        exitCode: 0,
      };

    case 'pwd':
      return { stdout: session.cwd, stderr: '', exitCode: 0 };

    case 'whoami':
      return { stdout: effectiveUser, stderr: '', exitCode: 0 };

    case 'id':
      return {
        stdout:
          effectiveUser === 'root'
            ? 'uid=0(root) gid=0(root) groups=0(root)'
            : 'uid=10241(u0_a241) gid=10241(u0_a241) groups=10241(u0_a241),3003(inet),9997(everybody)',
        stderr: '',
        exitCode: 0,
      };

    case 'uname':
      return {
        stdout: args.includes('-a')
          ? 'Linux localhost 6.1.75-android15-8-g4a2c #1 SMP PREEMPT aarch64 Android'
          : 'Linux',
        stderr: '',
        exitCode: 0,
      };

    case 'date':
      return { stdout: new Date().toUTCString(), stderr: '', exitCode: 0 };

    case 'env':
      return {
        stdout: [
          `USER=${effectiveUser}`,
          `HOME=${HOME_VIRTUAL}`,
          `PWD=${session.cwd}`,
          `PATH=${session.env.PATH || '/usr/local/bin:/usr/bin:/bin'}`,
          `TERM=xterm-256color`,
          ...Object.entries(session.env)
            .filter(([k]) => !['HOME', 'PATH', 'USER', 'PWD', 'TERM'].includes(k))
            .map(([k, v]) => `${k}=${v}`),
        ].join('\n'),
        stderr: '',
        exitCode: 0,
      };

    case 'export': {
      for (const item of args) {
        const eqIdx = item.indexOf('=');
        if (eqIdx > 0) {
          const key = item.slice(0, eqIdx);
          const val = item.slice(eqIdx + 1);
          if (/^[A-Z_][A-Z0-9_]*$/.test(key)) {
            session.env[key] = val;
          }
        }
      }
      return { stdout: '', stderr: '', exitCode: 0 };
    }

    case 'which': {
      const target = args[0];
      if (!target) return { stdout: '', stderr: 'usage: which <command>', exitCode: 1 };
      const builtins = new Set(['cd', 'pwd', 'ls', 'cat', 'echo', 'mkdir', 'rm', 'cp', 'mv', 'sudo', 'su', 'apt', 'pkg']);
      if (builtins.has(target) || isPackageInstalled(target)) {
        return { stdout: `/usr/bin/${target}`, stderr: '', exitCode: 0 };
      }
      return { stdout: '', stderr: `${target} not found`, exitCode: 1 };
    }

    case 'df': {
      const stats = computeDirStats(SANDBOX_ROOT);
      const usedMb = Math.max(12, Math.round(stats.totalBytes / (1024 * 1024)) + 48);
      return {
        stdout: [
          'Filesystem            Size  Used Avail Use% Mounted on',
          `/dev/block/dm-0       118G  ${String(usedMb).padStart(3)}M  104G   4% ${SDCARD_VIRTUAL}`,
          `/dev/block/userdata   118G  ${String(usedMb).padStart(3)}M  104G   4% /data`,
        ].join('\n'),
        stderr: '',
        exitCode: 0,
      };
    }

    case 'free':
      return {
        stdout: [
          '               total        used        free      shared  buff/cache   available',
          'Mem:           12.0G        4.8G        3.1G        240M        4.1G        7.2G',
          'Swap:           4.0G        128M        3.9G',
        ].join('\n'),
        stderr: '',
        exitCode: 0,
      };

    case 'ps':
      return {
        stdout: [
          '  PID TTY          TIME CMD',
          '    1 ?        00:00:02 init',
          '  412 pts/0    00:00:00 bash',
          `  849 pts/0    00:00:00 droidfs-shell (${effectiveUser})`,
        ].join('\n'),
        stderr: '',
        exitCode: 0,
      };

    case 'cd': {
      const target = args[0] || HOME_VIRTUAL;
      const { virtualPath, absPath } = resolveSandboxPath(target, session.cwd);
      if (!fs.existsSync(absPath)) {
        return { stdout: '', stderr: `bash: cd: ${target}: No such file or directory`, exitCode: 1 };
      }
      if (!fs.statSync(absPath).isDirectory()) {
        return { stdout: '', stderr: `bash: cd: ${target}: Not a directory`, exitCode: 1 };
      }
      session.cwd = virtualPath;
      return { stdout: '', stderr: '', exitCode: 0 };
    }

    case 'ls': {
      let showAll = false;
      let longFmt = false;
      let human = false;
      const targets: string[] = [];

      for (const a of args) {
        if (a.startsWith('-')) {
          if (a.includes('a')) showAll = true;
          if (a.includes('l')) longFmt = true;
          if (a.includes('h')) human = true;
        } else {
          targets.push(a);
        }
      }

      const targetPath = targets[0] || session.cwd;
      const { virtualPath, absPath } = resolveSandboxPath(targetPath, session.cwd);
      if (!fs.existsSync(absPath)) {
        return { stdout: '', stderr: `ls: cannot access '${targetPath}': No such file or directory`, exitCode: 2 };
      }

      const { entries } = listDirectory(virtualPath, showAll);
      if (!longFmt) {
        return {
          stdout: entries.map((e) => (e.type === 'dir' ? `${e.name}/` : e.name)).join('  '),
          stderr: '',
          exitCode: 0,
        };
      }

      const lines = entries.map((e) => {
        const sizeStr = human ? formatBytesHuman(e.size).padStart(6) : String(e.size).padStart(7);
        const dt = e.mtime.slice(0, 16).replace('T', ' ');
        return `${e.mode} ${e.owner.padEnd(7)} ${e.group.padEnd(7)} ${sizeStr} ${dt} ${e.name}${e.type === 'dir' ? '/' : ''}`;
      });
      return { stdout: lines.join('\n'), stderr: '', exitCode: 0 };
    }

    case 'tree': {
      const target = args[0] || session.cwd;
      const { virtualPath } = resolveSandboxPath(target, session.cwd);
      const lines = [virtualPath, ...buildTree(virtualPath)];
      return { stdout: lines.join('\n'), stderr: '', exitCode: 0 };
    }

    case 'echo':
      return { stdout: args.join(' '), stderr: '', exitCode: 0 };

    case 'cat': {
      if (args.length === 0) {
        return { stdout: stdinText, stderr: '', exitCode: 0 };
      }
      const chunks: string[] = [];
      for (const f of args) {
        const { virtualPath } = resolveSandboxPath(f, session.cwd);
        const data = readFileContent(virtualPath);
        chunks.push(data.content);
      }
      return { stdout: chunks.join('\n'), stderr: '', exitCode: 0 };
    }

    case 'head':
    case 'tail': {
      const nIdx = args.indexOf('-n');
      let count = 10;
      const files: string[] = [];
      for (let i = 0; i < args.length; i++) {
        if (i === nIdx) {
          count = parseInt(args[i + 1] || '10', 10) || 10;
          i++;
        } else if (!args[i].startsWith('-')) {
          files.push(args[i]);
        }
      }
      const content =
        files.length > 0
          ? readFileContent(resolveSandboxPath(files[0], session.cwd).virtualPath).content
          : stdinText;
      const lines = content.split('\n');
      const sliced = cmd === 'head' ? lines.slice(0, count) : lines.slice(-count);
      return { stdout: sliced.join('\n'), stderr: '', exitCode: 0 };
    }

    case 'wc': {
      const files = args.filter((a) => !a.startsWith('-'));
      const content =
        files.length > 0
          ? readFileContent(resolveSandboxPath(files[0], session.cwd).virtualPath).content
          : stdinText;
      const lineCount = content ? content.split('\n').length : 0;
      const wordCount = content.trim() ? content.trim().split(/\s+/).length : 0;
      const byteCount = Buffer.byteLength(content, 'utf8');
      if (args.includes('-l')) return { stdout: String(lineCount), stderr: '', exitCode: 0 };
      if (args.includes('-w')) return { stdout: String(wordCount), stderr: '', exitCode: 0 };
      return { stdout: `${lineCount} ${wordCount} ${byteCount}`, stderr: '', exitCode: 0 };
    }

    case 'grep': {
      const ignoreCase = args.includes('-i');
      const lineNums = args.includes('-n');
      const positional = args.filter((a) => !a.startsWith('-'));
      const pattern = positional[0];
      if (!pattern) return { stdout: '', stderr: 'usage: grep [-i|-n] <pattern> [file]', exitCode: 2 };
      const regex = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), ignoreCase ? 'i' : '');
      const content =
        positional[1]
          ? readFileContent(resolveSandboxPath(positional[1], session.cwd).virtualPath).content
          : stdinText;
      const matched = content
        .split('\n')
        .map((line, i) => ({ line, num: i + 1 }))
        .filter((x) => regex.test(x.line))
        .map((x) => (lineNums ? `${x.num}:${x.line}` : x.line));
      return { stdout: matched.join('\n'), stderr: '', exitCode: matched.length > 0 ? 0 : 1 };
    }

    case 'find': {
      const startTarget = args[0] && !args[0].startsWith('-') ? args[0] : session.cwd;
      const nameIdx = args.indexOf('-name');
      const nameFilter = nameIdx >= 0 ? args[nameIdx + 1] : null;
      const { virtualPath } = resolveSandboxPath(startTarget, session.cwd);
      const out: string[] = [];

      function walkFind(vDir: string, depth = 0): void {
        if (depth > 5) return;
        const { entries } = listDirectory(vDir, true);
        for (const e of entries) {
          const matches = !nameFilter || e.name.includes(nameFilter.replace(/\*/g, ''));
          if (matches) out.push(e.path);
          if (e.type === 'dir') walkFind(e.path, depth + 1);
        }
      }
      walkFind(virtualPath);
      return { stdout: out.join('\n'), stderr: '', exitCode: 0 };
    }

    case 'touch': {
      for (const f of args) {
        const { virtualPath, absPath } = resolveSandboxPath(f, session.cwd);
        if (isSystemProtectedPath(virtualPath) && effectiveUser !== 'root') {
          return { stdout: '', stderr: `touch: cannot touch '${f}': Permission denied (try sudo)`, exitCode: 1 };
        }
        if (!fs.existsSync(absPath)) {
          writeFileContent(virtualPath, '', { owner: effectiveUser });
        } else {
          const now = new Date();
          fs.utimesSync(absPath, now, now);
        }
      }
      return { stdout: '', stderr: '', exitCode: 0 };
    }

    case 'mkdir': {
      const dirs = args.filter((a) => !a.startsWith('-'));
      if (dirs.length === 0) return { stdout: '', stderr: 'mkdir: missing operand', exitCode: 1 };
      for (const d of dirs) {
        const { virtualPath } = resolveSandboxPath(d, session.cwd);
        if (isSystemProtectedPath(virtualPath) && effectiveUser !== 'root') {
          return { stdout: '', stderr: `mkdir: cannot create directory '${d}': Permission denied (try sudo)`, exitCode: 1 };
        }
        createDirectory(virtualPath, effectiveUser);
      }
      return { stdout: '', stderr: '', exitCode: 0 };
    }

    case 'rm': {
      const targets = args.filter((a) => !a.startsWith('-'));
      if (targets.length === 0) return { stdout: '', stderr: 'rm: missing operand', exitCode: 1 };
      for (const t of targets) {
        const { virtualPath } = resolveSandboxPath(t, session.cwd);
        if (isSystemProtectedPath(virtualPath) && effectiveUser !== 'root') {
          return { stdout: '', stderr: `rm: cannot remove '${t}': Permission denied (try sudo)`, exitCode: 1 };
        }
        deleteEntry(virtualPath);
      }
      return { stdout: '', stderr: '', exitCode: 0 };
    }

    case 'mv': {
      if (args.length < 2) return { stdout: '', stderr: 'mv: missing destination file operand', exitCode: 1 };
      const src = resolveSandboxPath(args[0], session.cwd);
      let dst = resolveSandboxPath(args[1], session.cwd);
      if (fs.existsSync(dst.absPath) && fs.statSync(dst.absPath).isDirectory()) {
        dst = resolveSandboxPath(`${dst.virtualPath}/${path.basename(src.virtualPath)}`, '/');
      }
      renameEntry(src.virtualPath, dst.virtualPath);
      return { stdout: '', stderr: '', exitCode: 0 };
    }

    case 'cp': {
      const positional = args.filter((a) => !a.startsWith('-'));
      if (positional.length < 2) return { stdout: '', stderr: 'cp: missing destination file operand', exitCode: 1 };
      const src = resolveSandboxPath(positional[0], session.cwd);
      let dst = resolveSandboxPath(positional[1], session.cwd);
      if (fs.existsSync(dst.absPath) && fs.statSync(dst.absPath).isDirectory()) {
        dst = resolveSandboxPath(`${dst.virtualPath}/${path.basename(src.virtualPath)}`, '/');
      }
      copyEntry(src.virtualPath, dst.virtualPath);
      return { stdout: '', stderr: '', exitCode: 0 };
    }

    case 'chmod': {
      if (args.length < 2) return { stdout: '', stderr: 'usage: chmod <+x|755|644> <file>', exitCode: 1 };
      const modeArg = args[0];
      const { virtualPath, absPath } = resolveSandboxPath(args[1], session.cwd);
      if (!fs.existsSync(absPath)) {
        return { stdout: '', stderr: `chmod: cannot access '${args[1]}': No such file`, exitCode: 1 };
      }
      const makeExec = modeArg.includes('+x') || modeArg === '755' || modeArg === '777';
      setFileMeta(virtualPath, {
        mode: makeExec ? 'rwxr-xr-x' : 'rw-r--r--',
        executable: makeExec,
      });
      try {
        fs.chmodSync(absPath, makeExec ? 0o755 : 0o644);
      } catch {
        // ignore
      }
      return { stdout: '', stderr: '', exitCode: 0 };
    }

    case 'chown': {
      if (effectiveUser !== 'root') {
        return { stdout: '', stderr: 'chown: changing ownership: Operation not permitted (try sudo)', exitCode: 1 };
      }
      if (args.length < 2) return { stdout: '', stderr: 'usage: chown <owner> <file>', exitCode: 1 };
      const owner = args[0].split(':')[0];
      const { virtualPath } = resolveSandboxPath(args[1], session.cwd);
      const map = loadMetaMap();
      const existing = map[virtualPath] || { mode: 'rw-r--r--', owner: 'u0_a241', group: 'u0_a241', executable: false };
      map[virtualPath] = { ...existing, owner, group: owner };
      saveMetaMap(map);
      return { stdout: '', stderr: '', exitCode: 0 };
    }

    case 'apt':
    case 'apt-get':
    case 'pkg': {
      const sub = args[0];
      const rest = args.slice(1).filter((a) => !a.startsWith('-'));
      const isApt = cmd === 'apt' || cmd === 'apt-get';

      if (!sub || sub === 'help') {
        return {
          stdout: [
            `Usage: ${cmd} <command> [packages...]`,
            'Commands: update, upgrade, search <query>, show <pkg>, list [--installed], install <pkg>, remove <pkg>',
          ].join('\n'),
          stderr: '',
          exitCode: 0,
        };
      }

      if (sub === 'search') {
        const q = (rest[0] || '').toLowerCase();
        const overview = getPackagesOverview();
        const matches = overview.packages.filter(
          (p) => !q || p.name.includes(q) || p.summary.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)
        );
        return {
          stdout: matches
            .map((p) => `${p.name}/${p.category} ${p.version} ${p.installed ? '[installed]' : ''}\n  ${p.summary}`)
            .join('\n'),
          stderr: '',
          exitCode: 0,
        };
      }

      if (sub === 'list') {
        const overview = getPackagesOverview();
        const onlyInstalled = args.includes('--installed');
        const list = onlyInstalled ? overview.packages.filter((p) => p.installed) : overview.packages;
        return {
          stdout: list.map((p) => `${p.name} (${p.version}) ${p.installed ? '[installed]' : ''}`).join('\n'),
          stderr: '',
          exitCode: 0,
        };
      }

      if (sub === 'show') {
        const pkg = REPO_CATALOG.find((p) => p.name === rest[0]);
        if (!pkg) return { stdout: '', stderr: `N: Unable to locate package ${rest[0] || ''}`, exitCode: 1 };
        return {
          stdout: [
            `Package: ${pkg.name}`,
            `Version: ${pkg.version}`,
            `Section: ${pkg.category}`,
            `Installed-Size: ${pkg.sizeKb} kB`,
            `Depends: ${pkg.dependencies.join(', ') || 'none'}`,
            `Description: ${pkg.summary}`,
          ].join('\n'),
          stderr: '',
          exitCode: 0,
        };
      }

      // Mutating commands: apt requires root/sudo, pkg runs in user space
      if (isApt && effectiveUser !== 'root') {
        return {
          stdout: '',
          stderr: `E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)\nE: Unable to acquire the dpkg frontend lock. Run with 'sudo ${cmd} ${args.join(' ')}' or use 'pkg'.`,
          exitCode: 100,
        };
      }

      if (sub === 'update') {
        const res = updateRepositories();
        return { stdout: res.output, stderr: '', exitCode: 0 };
      }

      if (sub === 'upgrade') {
        const res = updateRepositories();
        return { stdout: `${res.output}\n0 upgraded, 0 newly installed, 0 to remove.`, stderr: '', exitCode: 0 };
      }

      if (sub === 'install') {
        if (rest.length === 0) return { stdout: '', stderr: `${cmd}: specify at least one package name`, exitCode: 1 };
        const res = installPackages(rest);
        return { stdout: res.ok ? res.output : '', stderr: res.ok ? '' : res.output, exitCode: res.ok ? 0 : 1 };
      }

      if (sub === 'remove' || sub === 'uninstall') {
        if (rest.length === 0) return { stdout: '', stderr: `${cmd}: specify at least one package name`, exitCode: 1 };
        const res = removePackages(rest);
        return { stdout: res.ok ? res.output : '', stderr: res.ok ? '' : res.output, exitCode: res.ok ? 0 : 1 };
      }

      return { stdout: '', stderr: `E: Invalid operation ${sub}`, exitCode: 1 };
    }

    case 'python':
    case 'python3': {
      if (!isPackageInstalled('python3')) {
        return { stdout: '', stderr: `python3: command not found. Install with 'pkg install python3'`, exitCode: 127 };
      }
      if (args[0] === '--version' || args[0] === '-V') {
        return runHostRuntime('python3', ['--version'], absCwd, session);
      }
      if (args[0] === '-c' && args[1]) {
        return runHostRuntime('python3', ['-c', args[1]], absCwd, session);
      }
      if (!args[0]) {
        return { stdout: '', stderr: 'usage: python3 <script.py> | python3 -c "<code>"', exitCode: 1 };
      }
      const { absPath } = resolveSandboxPath(args[0], session.cwd);
      if (!fs.existsSync(absPath)) {
        return { stdout: '', stderr: `python3: can't open file '${args[0]}': No such file`, exitCode: 2 };
      }
      return runHostRuntime('python3', [absPath, ...args.slice(1)], absCwd, session);
    }

    case 'node': {
      if (!isPackageInstalled('nodejs')) {
        return { stdout: '', stderr: `node: command not found. Install with 'pkg install nodejs'`, exitCode: 127 };
      }
      if (args[0] === '-v' || args[0] === '--version') {
        return runHostRuntime('node', ['-v'], absCwd, session);
      }
      if (args[0] === '-e' && args[1]) {
        return runHostRuntime('node', ['-e', args[1]], absCwd, session);
      }
      if (!args[0]) {
        return { stdout: '', stderr: 'usage: node <script.js> | node -e "<code>"', exitCode: 1 };
      }
      const { absPath } = resolveSandboxPath(args[0], session.cwd);
      if (!fs.existsSync(absPath)) {
        return { stdout: '', stderr: `node: cannot find module '${args[0]}'`, exitCode: 1 };
      }
      return runHostRuntime('node', [absPath, ...args.slice(1)], absCwd, session);
    }

    case 'tsx':
    case 'ts-node': {
      if (!isPackageInstalled('typescript')) {
        return { stdout: '', stderr: `${cmd}: command not found. Install with 'pkg install typescript'`, exitCode: 127 };
      }
      if (!args[0]) return { stdout: '', stderr: `usage: ${cmd} <file.ts>`, exitCode: 1 };
      const { absPath } = resolveSandboxPath(args[0], session.cwd);
      if (!fs.existsSync(absPath)) {
        return { stdout: '', stderr: `${cmd}: file not found '${args[0]}'`, exitCode: 1 };
      }
      const tsxBin = path.resolve(process.cwd(), 'node_modules/.bin/tsx');
      return runHostRuntime(tsxBin, [absPath, ...args.slice(1)], absCwd, session);
    }

    case 'gcc':
    case 'g++': {
      if (!isPackageInstalled(cmd)) {
        return { stdout: '', stderr: `${cmd}: command not found. Install with 'pkg install ${cmd}'`, exitCode: 127 };
      }
      if (args[0] === '--version') {
        return runHostRuntime(cmd, ['--version'], absCwd, session);
      }
      const outIdx = args.indexOf('-o');
      let outFile = 'a.out';
      const srcFiles: string[] = [];
      for (let i = 0; i < args.length; i++) {
        if (i === outIdx) {
          outFile = args[i + 1] || 'a.out';
          i++;
        } else if (!args[i].startsWith('-')) {
          srcFiles.push(resolveSandboxPath(args[i], session.cwd).absPath);
        }
      }
      if (srcFiles.length === 0) {
        return { stdout: '', stderr: `${cmd}: fatal error: no input files`, exitCode: 1 };
      }
      const outResolved = resolveSandboxPath(outFile, session.cwd);
      const res = await runHostRuntime(cmd, [...srcFiles, '-o', outResolved.absPath], absCwd, session);
      if (res.exitCode === 0) {
        setFileMeta(outResolved.virtualPath, { mode: 'rwxr-xr-x', executable: true, owner: effectiveUser });
      }
      return res;
    }

    case 'bash':
    case 'sh': {
      if (!args[0]) return { stdout: '', stderr: `usage: ${cmd} <script.sh>`, exitCode: 1 };
      const { virtualPath } = resolveSandboxPath(args[0], session.cwd);
      const file = readFileContent(virtualPath);
      return executeShellScript(file.content, session, githubToken);
    }

    case 'git': {
      if (!isPackageInstalled('git')) {
        return { stdout: '', stderr: `git: command not found. Install with 'pkg install git'`, exitCode: 127 };
      }
      for (const a of args) {
        const flag = a.split('=')[0];
        if (UNSAFE_GIT_FLAGS.has(flag) || a.startsWith('ext::')) {
          return { stdout: '', stderr: `git: disallowed unsafe flag '${flag}'`, exitCode: 1 };
        }
      }
      const sub = args[0];
      const needsAuth = sub === 'clone' || sub === 'push' || sub === 'pull' || sub === 'fetch';
      const authArgs = needsAuth ? buildGitAuthArgs(githubToken) : [];

      // For clone into relative dir, ensure resolved inside sandbox
      if (sub === 'clone' && args[1]) {
        try {
          validateGithubHttpsUrl(args[1]);
        } catch (err) {
          return {
            stdout: '',
            stderr: err instanceof Error ? err.message : 'Only https://github.com/ repositories may be cloned.',
            exitCode: 1,
          };
        }
      }

      const finalArgs = [...authArgs, ...args];
      try {
        const { stdout, stderr } = await execFileAsync('git', finalArgs, {
          cwd: absCwd,
          timeout: 30000,
          env: {
            ...process.env,
            GIT_TERMINAL_PROMPT: '0',
          },
        });
        return {
          stdout: stdout.replace(/\n$/, ''),
          stderr: stderr.replace(/\n$/, ''),
          exitCode: 0,
        };
      } catch (err: unknown) {
        const e = err as { stdout?: string; stderr?: string; code?: number; message?: string };
        return {
          stdout: (e.stdout || '').replace(/\n$/, ''),
          stderr: (e.stderr || e.message || 'git command failed').replace(/\n$/, ''),
          exitCode: typeof e.code === 'number' ? e.code : 1,
        };
      }
    }

    default: {
      // Handle ./script.sh, ~/script.sh, or compiled binary inside sandbox
      if (cmd.startsWith('./') || cmd.startsWith('/') || cmd.startsWith('~/')) {
        const resolved = resolveSandboxPath(cmd, session.cwd);
        if (!fs.existsSync(resolved.absPath)) {
          return { stdout: '', stderr: `bash: ${cmd}: No such file or directory`, exitCode: 127 };
        }
        const meta = loadMetaMap()[resolved.virtualPath];
        const stat = fs.statSync(resolved.absPath);
        const isExec = Boolean(meta?.executable) || (stat.mode & 0o111) !== 0;
        if (!isExec) {
          return { stdout: '', stderr: `bash: ${cmd}: Permission denied (run 'chmod +x ${cmd}')`, exitCode: 126 };
        }
        if (resolved.virtualPath.endsWith('.py')) {
          return runHostRuntime('python3', [resolved.absPath, ...args], absCwd, session);
        }
        if (resolved.virtualPath.endsWith('.js')) {
          return runHostRuntime('node', [resolved.absPath, ...args], absCwd, session);
        }
        if (resolved.virtualPath.endsWith('.ts')) {
          const tsxBin = path.resolve(process.cwd(), 'node_modules/.bin/tsx');
          return runHostRuntime(tsxBin, [resolved.absPath, ...args], absCwd, session);
        }
        if (resolved.virtualPath.endsWith('.sh')) {
          const file = readFileContent(resolved.virtualPath);
          return executeShellScript(file.content, session, githubToken);
        }
        // ELF binary (e.g. compiled by gcc)
        return runHostRuntime(resolved.absPath, args, absCwd, session);
      }

      // Check if it's an installed catalog package without native runtime
      const catalogItem = REPO_CATALOG.find((p) => p.name === cmd);
      if (catalogItem) {
        if (!isPackageInstalled(cmd)) {
          return { stdout: '', stderr: `${cmd}: command not found. Install with 'pkg install ${cmd}'`, exitCode: 127 };
        }
        return {
          stdout: `${catalogItem.name} ${catalogItem.version} (${catalogItem.binaryPath}) — package installed in sandbox`,
          stderr: '',
          exitCode: 0,
        };
      }

      return { stdout: '', stderr: `bash: ${cmd}: command not found`, exitCode: 127 };
    }
  }
}

async function executeShellScript(
  scriptContent: string,
  session: TerminalSessionState,
  githubToken?: string
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const lines = scriptContent.split('\n');
  const outChunks: string[] = [];
  const errChunks: string[] = [];
  let lastCode = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    // Basic $(cmd) inline substitution for echo lines
    let expanded = trimmed;
    const subMatches = trimmed.match(/\$\(([^)]+)\)/g);
    if (subMatches) {
      for (const m of subMatches) {
        const inner = m.slice(2, -1);
        const subRes = await executeTerminalLine(inner, { ...session }, githubToken);
        expanded = expanded.replace(m, subRes.stdout.trim());
      }
    }
    const res = await executeTerminalLine(expanded, session, githubToken);
    if (res.stdout) outChunks.push(res.stdout);
    if (res.stderr) errChunks.push(res.stderr);
    lastCode = res.exitCode;
  }

  return {
    stdout: outChunks.join('\n'),
    stderr: errChunks.join('\n'),
    exitCode: lastCode,
  };
}

export async function executeTerminalLine(
  commandLine: string,
  session: TerminalSessionState,
  githubToken?: string
): Promise<TerminalExecResult> {
  const tokens = tokenizeLine(commandLine);
  if (tokens.length === 0) {
    return { stdout: '', stderr: '', exitCode: 0, session };
  }

  // Split into sequences on ';' and '&&'
  const sequences: Array<{ op: 'start' | ';' | '&&'; tokens: string[] }> = [];
  let buf: string[] = [];
  let pendingOp: 'start' | ';' | '&&' = 'start';

  for (const tok of tokens) {
    if (tok === ';' || tok === '&&') {
      sequences.push({ op: pendingOp, tokens: buf });
      buf = [];
      pendingOp = tok;
    } else {
      buf.push(tok);
    }
  }
  if (buf.length > 0) {
    sequences.push({ op: pendingOp, tokens: buf });
  }

  const totalOut: string[] = [];
  const totalErr: string[] = [];
  let lastExit = 0;
  let shouldClear = false;

  for (const seq of sequences) {
    if (seq.op === '&&' && lastExit !== 0) {
      continue;
    }

    // Handle output redirection ('>' or '>>')
    let redirectMode: '>' | '>>' | null = null;
    let redirectTarget: string | null = null;
    let cmdTokens = seq.tokens;

    const gtIdx = seq.tokens.findIndex((t) => t === '>' || t === '>>');
    if (gtIdx >= 0 && seq.tokens[gtIdx + 1]) {
      redirectMode = seq.tokens[gtIdx] as '>' | '>>';
      redirectTarget = seq.tokens[gtIdx + 1];
      cmdTokens = seq.tokens.slice(0, gtIdx);
    }

    // Handle pipes ('|')
    const stages: string[][] = [];
    let stageBuf: string[] = [];
    for (const t of cmdTokens) {
      if (t === '|') {
        stages.push(stageBuf);
        stageBuf = [];
      } else {
        stageBuf.push(t);
      }
    }
    if (stageBuf.length > 0) stages.push(stageBuf);

    let pipeText = '';
    let stageErr = '';
    for (const stage of stages) {
      const res = await runSingleCommand(stage, session, pipeText, githubToken);
      if (res.clear) shouldClear = true;
      pipeText = res.stdout;
      if (res.stderr) stageErr += (stageErr ? '\n' : '') + res.stderr;
      lastExit = res.exitCode;
    }

    if (redirectMode && redirectTarget) {
      const { virtualPath } = resolveSandboxPath(redirectTarget, session.cwd);
      let nextContent = pipeText + (pipeText ? '\n' : '');
      if (redirectMode === '>>') {
        try {
          const prev = readFileContent(virtualPath).content;
          nextContent = prev + (prev && !prev.endsWith('\n') ? '\n' : '') + nextContent;
        } catch {
          // file didn't exist yet
        }
      }
      writeFileContent(virtualPath, nextContent, { owner: session.user });
      pipeText = '';
    }

    if (pipeText) totalOut.push(pipeText);
    if (stageErr) totalErr.push(stageErr);
  }

  return {
    stdout: totalOut.join('\n'),
    stderr: totalErr.join('\n'),
    exitCode: lastExit,
    clear: shouldClear,
    session,
  };
}

export async function runScriptDirect(
  virtualFilePath: string,
  user: 'u0_a241' | 'root',
  githubToken?: string
): Promise<{ stdout: string; stderr: string; exitCode: number; runtime: string; durationMs: number }> {
  const start = Date.now();
  const { virtualPath, absPath } = resolveSandboxPath(virtualFilePath, '/');
  if (!fs.existsSync(absPath)) {
    throw new Error(`Script not found: ${virtualPath}`);
  }
  const dirVirtual = path.posix.dirname(virtualPath);
  const absDir = path.dirname(absPath);
  const session: TerminalSessionState = {
    cwd: dirVirtual,
    user,
    env: { HOME: HOME_VIRTUAL, PATH: '/usr/local/bin:/usr/bin:/bin' },
  };

  const ext = path.extname(virtualPath).toLowerCase();

  if (ext === '.py') {
    const res = await runHostRuntime('python3', [absPath], absDir, session);
    return { ...res, runtime: 'python3', durationMs: Date.now() - start };
  }
  if (ext === '.js' || ext === '.mjs') {
    const res = await runHostRuntime('node', [absPath], absDir, session);
    return { ...res, runtime: 'node', durationMs: Date.now() - start };
  }
  if (ext === '.ts') {
    const tsxBin = path.resolve(process.cwd(), 'node_modules/.bin/tsx');
    const res = await runHostRuntime(tsxBin, [absPath], absDir, session);
    return { ...res, runtime: 'tsx (TypeScript)', durationMs: Date.now() - start };
  }
  if (ext === '.c' || ext === '.cpp') {
    const compiler = ext === '.cpp' ? 'g++' : 'gcc';
    const outBin = `${absPath}.out`;
    const compileRes = await runHostRuntime(compiler, [absPath, '-o', outBin], absDir, session);
    if (compileRes.exitCode !== 0) {
      return { ...compileRes, runtime: compiler, durationMs: Date.now() - start };
    }
    const execRes = await runHostRuntime(outBin, [], absDir, session);
    return {
      stdout: [compileRes.stdout, execRes.stdout].filter(Boolean).join('\n'),
      stderr: [compileRes.stderr, execRes.stderr].filter(Boolean).join('\n'),
      exitCode: execRes.exitCode,
      runtime: `${compiler} + ELF`,
      durationMs: Date.now() - start,
    };
  }
  if (ext === '.sh' || ext === '.bash') {
    const file = readFileContent(virtualPath);
    const res = await executeShellScript(file.content, session, githubToken);
    return { ...res, runtime: 'bash', durationMs: Date.now() - start };
  }

  const res = await executeTerminalLine(`./${path.basename(virtualPath)}`, session, githubToken);
  return {
    stdout: res.stdout,
    stderr: res.stderr,
    exitCode: res.exitCode,
    runtime: 'shell',
    durationMs: Date.now() - start,
  };
}
