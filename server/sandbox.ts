import fs from 'node:fs';
import path from 'node:path';

export const SANDBOX_ROOT = path.resolve(process.cwd(), 'android_sandbox');
export const HOME_VIRTUAL = '/data/data/com.droidfs/files/home';
export const SDCARD_VIRTUAL = '/storage/emulated/0';

const META_VIRTUAL = '/var/lib/droidfs/meta.json';

export interface FileMetaEntry {
  mode: string;
  owner: string;
  group: string;
  executable: boolean;
}

export interface FileEntry {
  name: string;
  path: string;
  type: 'dir' | 'file';
  size: number;
  mtime: string;
  mode: string;
  owner: string;
  group: string;
  executable: boolean;
  extension: string;
  language: string | null;
}

function normalizePosix(p: string): string {
  const parts = p.split('/').filter(Boolean);
  const stack: string[] = [];
  for (const part of parts) {
    if (part === '.') continue;
    if (part === '..') {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return '/' + stack.join('/');
}

export function expandVirtualAlias(rawPath: string, cwdVirtual: string): string {
  let target = (rawPath || '').trim();
  if (!target) return cwdVirtual;

  if (target === '~') {
    target = HOME_VIRTUAL;
  } else if (target.startsWith('~/')) {
    target = `${HOME_VIRTUAL}/${target.slice(2)}`;
  }

  if (target === '/sdcard' || target.startsWith('/sdcard/')) {
    target = target === '/sdcard'
      ? SDCARD_VIRTUAL
      : `${SDCARD_VIRTUAL}/${target.slice('/sdcard/'.length)}`;
  }

  if (!target.startsWith('/')) {
    target = `${cwdVirtual === '/' ? '' : cwdVirtual}/${target}`;
  }

  return normalizePosix(target);
}

export function resolveSandboxPath(rawPath: string, cwdVirtual = HOME_VIRTUAL): {
  virtualPath: string;
  absPath: string;
} {
  const virtualPath = expandVirtualAlias(rawPath, cwdVirtual);
  const rel = virtualPath === '/' ? '' : virtualPath.slice(1);
  const absPath = path.resolve(SANDBOX_ROOT, rel);

  if (absPath !== SANDBOX_ROOT && !absPath.startsWith(SANDBOX_ROOT + path.sep)) {
    throw new Error('Access denied: path escapes Android sandbox');
  }

  // Ensure sandbox root exists and resolve its canonical realpath
  fs.mkdirSync(SANDBOX_ROOT, { recursive: true });
  const sandboxReal = fs.realpathSync(SANDBOX_ROOT);

  // Verify any existing ancestor/target inside sandbox is not a symlink escaping SANDBOX_ROOT
  let probe = absPath;
  while (probe !== SANDBOX_ROOT && !fs.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) break;
    probe = parent;
  }
  if (fs.existsSync(probe)) {
    const real = fs.realpathSync(probe);
    if (real !== sandboxReal && !real.startsWith(sandboxReal + path.sep)) {
      throw new Error('Access denied: symlink escapes sandbox');
    }
  }

  return { virtualPath, absPath };
}

function getMetaAbsPath(): string {
  return path.resolve(SANDBOX_ROOT, META_VIRTUAL.slice(1));
}

export function loadMetaMap(): Record<string, FileMetaEntry> {
  const metaAbs = getMetaAbsPath();
  if (!fs.existsSync(metaAbs)) return {};
  try {
    const raw = fs.readFileSync(metaAbs, 'utf8');
    return JSON.parse(raw) as Record<string, FileMetaEntry>;
  } catch {
    return {};
  }
}

export function saveMetaMap(map: Record<string, FileMetaEntry>): void {
  const metaAbs = getMetaAbsPath();
  fs.mkdirSync(path.dirname(metaAbs), { recursive: true });
  fs.writeFileSync(metaAbs, JSON.stringify(map, null, 2), 'utf8');
}

export function setFileMeta(virtualPath: string, patch: Partial<FileMetaEntry>): void {
  const map = loadMetaMap();
  const existing = map[virtualPath] || {
    mode: 'rw-r--r--',
    owner: 'u0_a241',
    group: 'u0_a241',
    executable: false,
  };
  map[virtualPath] = { ...existing, ...patch };
  saveMetaMap(map);
}

export function detectLanguage(filename: string): string | null {
  const ext = path.extname(filename).toLowerCase();
  const map: Record<string, string> = {
    '.sh': 'bash',
    '.bash': 'bash',
    '.py': 'python',
    '.js': 'javascript',
    '.mjs': 'javascript',
    '.cjs': 'javascript',
    '.ts': 'typescript',
    '.tsx': 'typescript',
    '.c': 'c',
    '.cpp': 'cpp',
    '.cc': 'cpp',
    '.go': 'go',
    '.rs': 'rust',
    '.rb': 'ruby',
    '.php': 'php',
    '.json': 'json',
    '.md': 'markdown',
    '.yml': 'yaml',
    '.yaml': 'yaml',
    '.list': 'config',
    '.conf': 'config',
    '.txt': 'text',
  };
  return map[ext] || null;
}

export function isSystemProtectedPath(virtualPath: string): boolean {
  return (
    virtualPath === '/etc' ||
    virtualPath.startsWith('/etc/') ||
    virtualPath === '/usr' ||
    virtualPath.startsWith('/usr/') ||
    virtualPath === '/var' ||
    virtualPath.startsWith('/var/') ||
    virtualPath === '/bin' ||
    virtualPath.startsWith('/bin/')
  );
}

export function ensureSandboxSeeded(): void {
  const dirs = [
    '/storage/emulated/0/Download',
    '/storage/emulated/0/Documents',
    '/storage/emulated/0/DCIM',
    '/storage/emulated/0/Android/data',
    '/storage/emulated/0/Projects',
    '/data/data/com.droidfs/files/home/scripts',
    '/data/data/com.droidfs/files/home/repos',
    '/etc/apt',
    '/usr/bin',
    '/usr/lib',
    '/var/lib/dpkg',
    '/var/lib/droidfs',
    '/tmp',
  ];

  for (const d of dirs) {
    const { absPath } = resolveSandboxPath(d, '/');
    fs.mkdirSync(absPath, { recursive: true });
  }

  const seedFiles: Array<{ path: string; content: string; executable?: boolean; owner?: string }> = [
    {
      path: `${HOME_VIRTUAL}/.bashrc`,
      content: `# DroidFS Interactive Shell Profile
export HOME="${HOME_VIRTUAL}"
export PATH="/usr/local/bin:/usr/bin:/bin"
export LANG="en_US.UTF-8"
export TERM="xterm-256color"

alias ll='ls -la'
alias gs='git status'
alias gp='git push'
`,
    },
    {
      path: `${HOME_VIRTUAL}/scripts/sysinfo.sh`,
      executable: true,
      content: `#!/usr/bin/env bash
echo "=== Android Linux Runtime Diagnostic ==="
uname -a
echo "User: $(whoami)"
echo "Working Dir: $(pwd)"
echo "Installed Tools:"
which git python3 node gcc bash
echo "Storage Summary:"
df -h
`,
    },
    {
      path: `${HOME_VIRTUAL}/scripts/hello.py`,
      executable: true,
      content: `#!/usr/bin/env python3
import os
import platform
import sys

def main():
    print("Python Runtime:", sys.version.split()[0])
    print("Platform:", platform.platform())
    print("CWD:", os.getcwd())
    squares = [n * n for n in range(1, 7)]
    print("Sample compute:", squares)

if __name__ == "__main__":
    main()
`,
    },
    {
      path: `${HOME_VIRTUAL}/scripts/deploy.js`,
      executable: true,
      content: `#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const targetDir = process.cwd();
const files = fs.readdirSync(targetDir);

console.log("DroidFS Node Deployment Check");
console.log("Node:", process.version);
console.log("Target Directory:", targetDir);
console.log("Entries Found:", files.length);
for (const entry of files.slice(0, 8)) {
  const stat = fs.statSync(path.join(targetDir, entry));
  console.log(\` - \${entry} (\${stat.isDirectory() ? 'dir' : stat.size + ' B'})\`);
}
`,
    },
    {
      path: `${HOME_VIRTUAL}/scripts/hello.ts`,
      executable: true,
      content: `interface TaskSummary {
  runtime: string;
  target: string;
  verified: boolean;
}

const summary: TaskSummary = {
  runtime: "TypeScript via tsx",
  target: "Android ARM64 / Linux",
  verified: true,
};

console.log("TypeScript Execution:", JSON.stringify(summary, null, 2));
`,
    },
    {
      path: `${HOME_VIRTUAL}/scripts/fast_fib.c`,
      content: `#include <stdio.h>

int main(void) {
    long a = 0, b = 1;
    printf("Fibonacci sequence (C / GCC):\\n");
    for (int i = 0; i < 12; i++) {
        printf("%ld%s", a, i == 11 ? "\\n" : ", ");
        long next = a + b;
        a = b;
        b = next;
    }
    return 0;
}
`,
    },
    {
      path: `${SDCARD_VIRTUAL}/Documents/device-notes.md`,
      content: `# Android Workspace Notes

- Internal storage: \`/storage/emulated/0\` (aliased at \`/sdcard\`)
- Termux/Linux home: \`/data/data/com.droidfs/files/home\` (\`~\`)
- Package managers: \`pkg install <name>\` or \`sudo apt install <name>\`
- Switch to root shell: \`su\` or \`sudo su\`
- Clone GitHub repositories directly into \`~/repos\` and push edits from the Explorer or Terminal.
`,
    },
    {
      path: `${SDCARD_VIRTUAL}/Projects/README.md`,
      content: `# Mobile Projects

Store shared Android scripts, cloned repositories, or deployment artifacts here so both Android apps and Linux shell sessions can access them.
`,
    },
    {
      path: '/etc/apt/sources.list',
      owner: 'root',
      content: `# DroidFS Debian / Termux Repository Mirrors
deb https://packages.termux.dev/apt/termux-main stable main
deb https://deb.debian.org/debian bookworm main contrib non-free
deb https://deb.debian.org/debian-security bookworm-security main
`,
    },
    {
      path: '/etc/os-release',
      owner: 'root',
      content: `PRETTY_NAME="DroidFS Linux (Android 15 / Debian Bookworm)"
NAME="DroidFS Linux"
VERSION_ID="15"
ID=droidfs
ID_LIKE=debian
HOME_URL="https://github.com"
`,
    },
  ];

  const meta = loadMetaMap();
  let metaDirty = false;

  for (const item of seedFiles) {
    const { absPath } = resolveSandboxPath(item.path, '/');
    if (!fs.existsSync(absPath)) {
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, item.content, 'utf8');
      if (item.executable) {
        try {
          fs.chmodSync(absPath, 0o755);
        } catch {
          // ignore on systems without posix chmod
        }
      }
      meta[item.path] = {
        mode: item.executable ? 'rwxr-xr-x' : 'rw-r--r--',
        owner: item.owner || 'u0_a241',
        group: item.owner || 'u0_a241',
        executable: Boolean(item.executable),
      };
      metaDirty = true;
    }
  }

  if (metaDirty) {
    saveMetaMap(meta);
  }
}

export function listDirectory(virtualPathInput: string, showHidden = true): {
  path: string;
  entries: FileEntry[];
} {
  const { virtualPath, absPath } = resolveSandboxPath(virtualPathInput, '/');
  if (!fs.existsSync(absPath)) {
    throw new Error(`Directory not found: ${virtualPath}`);
  }
  const stat = fs.statSync(absPath);
  if (!stat.isDirectory()) {
    throw new Error(`Not a directory: ${virtualPath}`);
  }

  const metaMap = loadMetaMap();
  const names = fs.readdirSync(absPath);
  const entries: FileEntry[] = [];

  for (const name of names) {
    if (!showHidden && name.startsWith('.')) continue;
    const childVirtual = virtualPath === '/' ? `/${name}` : `${virtualPath}/${name}`;
    const childAbs = path.join(absPath, name);
    let cstat: fs.Stats;
    try {
      cstat = fs.statSync(childAbs);
    } catch {
      continue;
    }

    const isDir = cstat.isDirectory();
    const meta = metaMap[childVirtual];
    const owner = meta?.owner || (isSystemProtectedPath(childVirtual) ? 'root' : 'u0_a241');
    const group = meta?.group || owner;
    const executable = isDir || Boolean(meta?.executable) || (cstat.mode & 0o111) !== 0;
    const modePrefix = isDir ? 'd' : '-';
    const perms = meta?.mode || (isDir ? 'rwxr-xr-x' : executable ? 'rwxr-xr-x' : 'rw-r--r--');

    entries.push({
      name,
      path: childVirtual,
      type: isDir ? 'dir' : 'file',
      size: isDir ? 4096 : cstat.size,
      mtime: cstat.mtime.toISOString(),
      mode: `${modePrefix}${perms}`,
      owner,
      group,
      executable,
      extension: isDir ? '' : path.extname(name).toLowerCase(),
      language: isDir ? null : detectLanguage(name),
    });
  }

  entries.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return { path: virtualPath, entries };
}

export function readFileContent(virtualPathInput: string): {
  path: string;
  name: string;
  content: string;
  size: number;
  mtime: string;
  language: string | null;
  executable: boolean;
  isBinary: boolean;
} {
  const { virtualPath, absPath } = resolveSandboxPath(virtualPathInput, '/');
  if (!fs.existsSync(absPath)) {
    throw new Error(`File not found: ${virtualPath}`);
  }
  const stat = fs.statSync(absPath);
  if (stat.isDirectory()) {
    throw new Error(`Cannot read directory as file: ${virtualPath}`);
  }

  const maxBytes = 1024 * 1024; // 1 MB text editor cap
  if (stat.size > maxBytes) {
    throw new Error(`File exceeds 1 MB editor preview limit (${stat.size} bytes)`);
  }

  const buffer = fs.readFileSync(absPath);
  // Simple null-byte check for binary files
  const isBinary = buffer.includes(0);
  const meta = loadMetaMap()[virtualPath];
  const executable = Boolean(meta?.executable) || (stat.mode & 0o111) !== 0;

  return {
    path: virtualPath,
    name: path.basename(virtualPath),
    content: isBinary ? `[Binary file: ${stat.size} bytes]` : buffer.toString('utf8'),
    size: stat.size,
    mtime: stat.mtime.toISOString(),
    language: detectLanguage(virtualPath),
    executable,
    isBinary,
  };
}

export function writeFileContent(
  virtualPathInput: string,
  content: string,
  options?: { executable?: boolean; owner?: string }
): void {
  const { virtualPath, absPath } = resolveSandboxPath(virtualPathInput, '/');
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, content, 'utf8');

  const isExec = options?.executable ?? (virtualPath.endsWith('.sh') || content.startsWith('#!'));
  if (isExec) {
    try {
      fs.chmodSync(absPath, 0o755);
    } catch {
      // ignore
    }
  }

  setFileMeta(virtualPath, {
    mode: isExec ? 'rwxr-xr-x' : 'rw-r--r--',
    executable: isExec,
    owner: options?.owner || (isSystemProtectedPath(virtualPath) ? 'root' : 'u0_a241'),
    group: options?.owner || (isSystemProtectedPath(virtualPath) ? 'root' : 'u0_a241'),
  });
}

export function createDirectory(virtualPathInput: string, owner = 'u0_a241'): void {
  const { virtualPath, absPath } = resolveSandboxPath(virtualPathInput, '/');
  fs.mkdirSync(absPath, { recursive: true });
  setFileMeta(virtualPath, {
    mode: 'rwxr-xr-x',
    executable: true,
    owner,
    group: owner,
  });
}

export function deleteEntry(virtualPathInput: string): void {
  const { virtualPath, absPath } = resolveSandboxPath(virtualPathInput, '/');
  if (virtualPath === '/' || virtualPath === HOME_VIRTUAL || virtualPath === SDCARD_VIRTUAL) {
    throw new Error(`Refusing to delete protected mount point: ${virtualPath}`);
  }
  if (!fs.existsSync(absPath)) {
    throw new Error(`No such file or directory: ${virtualPath}`);
  }
  fs.rmSync(absPath, { recursive: true, force: true });

  const meta = loadMetaMap();
  delete meta[virtualPath];
  for (const key of Object.keys(meta)) {
    if (key.startsWith(`${virtualPath}/`)) {
      delete meta[key];
    }
  }
  saveMetaMap(meta);
}

export function renameEntry(oldVirtualInput: string, newVirtualInput: string): string {
  const src = resolveSandboxPath(oldVirtualInput, '/');
  const dst = resolveSandboxPath(newVirtualInput, '/');
  if (!fs.existsSync(src.absPath)) {
    throw new Error(`Source not found: ${src.virtualPath}`);
  }
  if (fs.existsSync(dst.absPath)) {
    throw new Error(`Destination already exists: ${dst.virtualPath}`);
  }
  fs.mkdirSync(path.dirname(dst.absPath), { recursive: true });
  fs.renameSync(src.absPath, dst.absPath);

  const meta = loadMetaMap();
  if (meta[src.virtualPath]) {
    meta[dst.virtualPath] = meta[src.virtualPath];
    delete meta[src.virtualPath];
    saveMetaMap(meta);
  }
  return dst.virtualPath;
}

export function copyEntry(oldVirtualInput: string, newVirtualInput: string): string {
  const src = resolveSandboxPath(oldVirtualInput, '/');
  const dst = resolveSandboxPath(newVirtualInput, '/');
  if (!fs.existsSync(src.absPath)) {
    throw new Error(`Source not found: ${src.virtualPath}`);
  }
  fs.mkdirSync(path.dirname(dst.absPath), { recursive: true });
  fs.cpSync(src.absPath, dst.absPath, { recursive: true });
  return dst.virtualPath;
}

export function computeDirStats(absDir: string): { totalBytes: number; fileCount: number; dirCount: number } {
  let totalBytes = 0;
  let fileCount = 0;
  let dirCount = 0;

  function walk(dir: string): void {
    let items: fs.Dirent[];
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      const full = path.join(dir, item.name);
      if (item.isDirectory()) {
        dirCount++;
        walk(full);
      } else if (item.isFile()) {
        fileCount++;
        try {
          totalBytes += fs.statSync(full).size;
        } catch {
          // ignore
        }
      }
    }
  }

  if (fs.existsSync(absDir)) {
    walk(absDir);
  }
  return { totalBytes, fileCount, dirCount };
}
