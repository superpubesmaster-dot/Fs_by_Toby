import fs from 'node:fs';
import { resolveSandboxPath, setFileMeta } from './sandbox.ts';

export interface RepoPackage {
  name: string;
  version: string;
  category: 'Languages' | 'Build Tools' | 'VCS & Network' | 'Editors & CLI' | 'Media & DB';
  sizeKb: number;
  summary: string;
  dependencies: string[];
  nativeRuntime: boolean;
  defaultInstalled?: boolean;
  binaryPath: string;
}

export const REPO_CATALOG: RepoPackage[] = [
  {
    name: 'bash',
    version: '5.2.26-1',
    category: 'Editors & CLI',
    sizeKb: 1840,
    summary: 'GNU Bourne-Again SHell for Android/Linux scripting',
    dependencies: [],
    nativeRuntime: true,
    defaultInstalled: true,
    binaryPath: '/usr/bin/bash',
  },
  {
    name: 'coreutils',
    version: '9.4-3',
    category: 'Editors & CLI',
    sizeKb: 3120,
    summary: 'GNU core file, shell, and text manipulation utilities',
    dependencies: [],
    nativeRuntime: true,
    defaultInstalled: true,
    binaryPath: '/usr/bin/ls',
  },
  {
    name: 'git',
    version: '2.45.2',
    category: 'VCS & Network',
    sizeKb: 14600,
    summary: 'Fast distributed version control system with GitHub HTTPS support',
    dependencies: ['curl', 'openssh'],
    nativeRuntime: true,
    defaultInstalled: true,
    binaryPath: '/usr/bin/git',
  },
  {
    name: 'python3',
    version: '3.12.4',
    category: 'Languages',
    sizeKb: 28400,
    summary: 'Interactive high-level object-oriented language runtime',
    dependencies: ['sqlite3'],
    nativeRuntime: true,
    defaultInstalled: true,
    binaryPath: '/usr/bin/python3',
  },
  {
    name: 'nodejs',
    version: '22.23.5',
    category: 'Languages',
    sizeKb: 42800,
    summary: 'Evented JavaScript runtime built on V8 engine',
    dependencies: [],
    nativeRuntime: true,
    defaultInstalled: true,
    binaryPath: '/usr/local/bin/node',
  },
  {
    name: 'typescript',
    version: '5.8.3',
    category: 'Languages',
    sizeKb: 9600,
    summary: 'Typed JavaScript compiler and tsx immediate runner',
    dependencies: ['nodejs'],
    nativeRuntime: true,
    defaultInstalled: true,
    binaryPath: '/usr/local/bin/tsx',
  },
  {
    name: 'gcc',
    version: '13.3.0',
    category: 'Build Tools',
    sizeKb: 54200,
    summary: 'GNU C compiler targeting ARM64 and x86_64 ELF binaries',
    dependencies: ['make'],
    nativeRuntime: true,
    defaultInstalled: true,
    binaryPath: '/usr/bin/gcc',
  },
  {
    name: 'g++',
    version: '13.3.0',
    category: 'Build Tools',
    sizeKb: 58900,
    summary: 'GNU C++ compiler with full C++20 standard library',
    dependencies: ['gcc'],
    nativeRuntime: true,
    defaultInstalled: true,
    binaryPath: '/usr/bin/g++',
  },
  {
    name: 'curl',
    version: '8.8.0',
    category: 'VCS & Network',
    sizeKb: 1420,
    summary: 'Command line tool for transferring data with URL syntax',
    dependencies: [],
    nativeRuntime: true,
    defaultInstalled: true,
    binaryPath: '/usr/bin/curl',
  },
  {
    name: 'openssh',
    version: '9.7p1',
    category: 'VCS & Network',
    sizeKb: 4100,
    summary: 'Secure Shell client, scp, and key generation utilities',
    dependencies: [],
    nativeRuntime: false,
    defaultInstalled: true,
    binaryPath: '/usr/bin/ssh',
  },
  {
    name: 'make',
    version: '4.4.1',
    category: 'Build Tools',
    sizeKb: 920,
    summary: 'GNU build automation tool for Makefiles',
    dependencies: [],
    nativeRuntime: false,
    defaultInstalled: false,
    binaryPath: '/usr/bin/make',
  },
  {
    name: 'cmake',
    version: '3.29.6',
    category: 'Build Tools',
    sizeKb: 22400,
    summary: 'Cross-platform family of tools to build and package software',
    dependencies: ['make', 'g++'],
    nativeRuntime: false,
    defaultInstalled: false,
    binaryPath: '/usr/bin/cmake',
  },
  {
    name: 'clang',
    version: '18.1.8',
    category: 'Build Tools',
    sizeKb: 64100,
    summary: 'LLVM C/C++/Objective-C compiler frontend',
    dependencies: [],
    nativeRuntime: false,
    defaultInstalled: false,
    binaryPath: '/usr/bin/clang',
  },
  {
    name: 'golang',
    version: '1.23.1',
    category: 'Languages',
    sizeKb: 72400,
    summary: 'Go programming language compiler and module toolchain',
    dependencies: ['git'],
    nativeRuntime: false,
    defaultInstalled: false,
    binaryPath: '/usr/bin/go',
  },
  {
    name: 'rust',
    version: '1.80.1',
    category: 'Languages',
    sizeKb: 118000,
    summary: 'Rust compiler (rustc) and Cargo package manager',
    dependencies: ['gcc'],
    nativeRuntime: false,
    defaultInstalled: false,
    binaryPath: '/usr/bin/rustc',
  },
  {
    name: 'ruby',
    version: '3.3.4',
    category: 'Languages',
    sizeKb: 19800,
    summary: 'Dynamic object-oriented scripting language',
    dependencies: [],
    nativeRuntime: false,
    defaultInstalled: false,
    binaryPath: '/usr/bin/ruby',
  },
  {
    name: 'php',
    version: '8.3.9',
    category: 'Languages',
    sizeKb: 24500,
    summary: 'CLI and web scripting interpreter',
    dependencies: [],
    nativeRuntime: false,
    defaultInstalled: false,
    binaryPath: '/usr/bin/php',
  },
  {
    name: 'sqlite3',
    version: '3.46.0',
    category: 'Media & DB',
    sizeKb: 2150,
    summary: 'Command line interface for SQLite embedded databases',
    dependencies: [],
    nativeRuntime: false,
    defaultInstalled: true,
    binaryPath: '/usr/bin/sqlite3',
  },
  {
    name: 'jq',
    version: '1.7.1',
    category: 'Editors & CLI',
    sizeKb: 740,
    summary: 'Lightweight and flexible command-line JSON processor',
    dependencies: [],
    nativeRuntime: false,
    defaultInstalled: false,
    binaryPath: '/usr/bin/jq',
  },
  {
    name: 'vim',
    version: '9.1.0496',
    category: 'Editors & CLI',
    sizeKb: 4860,
    summary: 'Vi IMproved modal terminal text editor',
    dependencies: [],
    nativeRuntime: false,
    defaultInstalled: false,
    binaryPath: '/usr/bin/vim',
  },
  {
    name: 'nano',
    version: '8.0',
    category: 'Editors & CLI',
    sizeKb: 690,
    summary: 'Small, friendly terminal text editor',
    dependencies: [],
    nativeRuntime: false,
    defaultInstalled: true,
    binaryPath: '/usr/bin/nano',
  },
  {
    name: 'tmux',
    version: '3.4',
    category: 'Editors & CLI',
    sizeKb: 1180,
    summary: 'Terminal multiplexer for persistent split sessions',
    dependencies: [],
    nativeRuntime: false,
    defaultInstalled: false,
    binaryPath: '/usr/bin/tmux',
  },
  {
    name: 'htop',
    version: '3.3.0',
    category: 'Editors & CLI',
    sizeKb: 520,
    summary: 'Interactive process viewer for Linux and Android',
    dependencies: [],
    nativeRuntime: false,
    defaultInstalled: false,
    binaryPath: '/usr/bin/htop',
  },
  {
    name: 'tree',
    version: '2.1.1',
    category: 'Editors & CLI',
    sizeKb: 160,
    summary: 'Recursive directory listing in indented tree format',
    dependencies: [],
    nativeRuntime: false,
    defaultInstalled: true,
    binaryPath: '/usr/bin/tree',
  },
  {
    name: 'ripgrep',
    version: '14.1.0',
    category: 'Editors & CLI',
    sizeKb: 3890,
    summary: 'Fast line-oriented regex search tool (rg)',
    dependencies: [],
    nativeRuntime: false,
    defaultInstalled: false,
    binaryPath: '/usr/bin/rg',
  },
  {
    name: 'wget',
    version: '1.24.5',
    category: 'VCS & Network',
    sizeKb: 1680,
    summary: 'Retrieves files from the web via HTTP, HTTPS, and FTP',
    dependencies: [],
    nativeRuntime: false,
    defaultInstalled: false,
    binaryPath: '/usr/bin/wget',
  },
  {
    name: 'ffmpeg',
    version: '7.0.1',
    category: 'Media & DB',
    sizeKb: 68400,
    summary: 'Tools for transcoding, streaming, and inspecting audio/video',
    dependencies: [],
    nativeRuntime: false,
    defaultInstalled: false,
    binaryPath: '/usr/bin/ffmpeg',
  },
  {
    name: 'gh',
    version: '2.53.0',
    category: 'VCS & Network',
    sizeKb: 11200,
    summary: 'GitHub official CLI for PRs, issues, releases, and workflows',
    dependencies: ['git'],
    nativeRuntime: false,
    defaultInstalled: false,
    binaryPath: '/usr/bin/gh',
  },
];

interface PackageStateFile {
  lastUpdated: string;
  installed: Record<string, { version: string; installedAt: string }>;
}

const STATE_VIRTUAL = '/var/lib/dpkg/status.json';

function readState(): PackageStateFile {
  const { absPath } = resolveSandboxPath(STATE_VIRTUAL, '/');
  if (!fs.existsSync(absPath)) {
    const initial: PackageStateFile = {
      lastUpdated: new Date().toISOString(),
      installed: {},
    };
    for (const pkg of REPO_CATALOG) {
      if (pkg.defaultInstalled) {
        initial.installed[pkg.name] = {
          version: pkg.version,
          installedAt: initial.lastUpdated,
        };
      }
    }
    writeState(initial);
    syncBinStubs(initial);
    return initial;
  }

  try {
    return JSON.parse(fs.readFileSync(absPath, 'utf8')) as PackageStateFile;
  } catch {
    return { lastUpdated: new Date().toISOString(), installed: {} };
  }
}

function writeState(state: PackageStateFile): void {
  const { absPath } = resolveSandboxPath(STATE_VIRTUAL, '/');
  fs.writeFileSync(absPath, JSON.stringify(state, null, 2), 'utf8');
}

function syncBinStubs(state: PackageStateFile): void {
  for (const pkg of REPO_CATALOG) {
    const binVirtual = `/usr/bin/${pkg.name}`;
    const { absPath } = resolveSandboxPath(binVirtual, '/');
    if (state.installed[pkg.name]) {
      if (!fs.existsSync(absPath)) {
        fs.writeFileSync(
          absPath,
          `#!/usr/bin/env bash\n# DroidFS Package Binary Wrapper: ${pkg.name} (${pkg.version})\necho "${pkg.name} ${pkg.version}"\n`,
          'utf8'
        );
        setFileMeta(binVirtual, { mode: 'rwxr-xr-x', owner: 'root', group: 'root', executable: true });
      }
    } else if (fs.existsSync(absPath)) {
      fs.rmSync(absPath, { force: true });
    }
  }
}

export function getPackagesOverview(): {
  lastUpdated: string;
  packages: Array<RepoPackage & { installed: boolean; installedAt: string | null }>;
} {
  const state = readState();
  return {
    lastUpdated: state.lastUpdated,
    packages: REPO_CATALOG.map((pkg) => ({
      ...pkg,
      installed: Boolean(state.installed[pkg.name]),
      installedAt: state.installed[pkg.name]?.installedAt || null,
    })),
  };
}

export function isPackageInstalled(name: string): boolean {
  const state = readState();
  return Boolean(state.installed[name]);
}

export function updateRepositories(): { output: string; lastUpdated: string } {
  const state = readState();
  state.lastUpdated = new Date().toISOString();
  writeState(state);
  const output = [
    'Hit:1 https://packages.termux.dev/apt/termux-main stable InRelease',
    'Hit:2 https://deb.debian.org/debian bookworm InRelease',
    'Get:3 https://deb.debian.org/debian-security bookworm-security InRelease [48.0 kB]',
    `Reading package lists... Done`,
    `Building dependency tree... Done`,
    `${REPO_CATALOG.length} packages indexed across 3 repositories.`,
  ].join('\n');
  return { output, lastUpdated: state.lastUpdated };
}

export function installPackages(names: string[]): { ok: boolean; output: string; installed: string[] } {
  const state = readState();
  const toInstall = new Set<string>();
  const missing: string[] = [];

  function resolveDeps(pkgName: string): void {
    const pkg = REPO_CATALOG.find((p) => p.name === pkgName);
    if (!pkg) {
      missing.push(pkgName);
      return;
    }
    for (const dep of pkg.dependencies) {
      if (!state.installed[dep] && !toInstall.has(dep)) {
        resolveDeps(dep);
      }
    }
    if (!state.installed[pkg.name]) {
      toInstall.add(pkg.name);
    }
  }

  for (const name of names) {
    resolveDeps(name);
  }

  if (missing.length > 0) {
    return {
      ok: false,
      installed: [],
      output: `E: Unable to locate package ${missing.join(', ')}`,
    };
  }

  if (toInstall.size === 0) {
    return {
      ok: true,
      installed: [],
      output: `${names.join(', ')} is already the newest version.`,
    };
  }

  const lines: string[] = [
    'Reading package lists... Done',
    'Building dependency tree... Done',
    `The following NEW packages will be installed:`,
    `  ${Array.from(toInstall).join(' ')}`,
  ];

  let totalKb = 0;
  const now = new Date().toISOString();
  for (const pkgName of toInstall) {
    const pkg = REPO_CATALOG.find((p) => p.name === pkgName)!;
    totalKb += pkg.sizeKb;
    state.installed[pkgName] = { version: pkg.version, installedAt: now };
    lines.push(`Get: ${pkg.name} ${pkg.version} (${pkg.sizeKb} kB)`);
  }

  lines.push(`Fetched ${(totalKb / 1024).toFixed(2)} MB in 0.4s`);
  for (const pkgName of toInstall) {
    const pkg = REPO_CATALOG.find((p) => p.name === pkgName)!;
    lines.push(`Unpacking ${pkg.name} (${pkg.version}) ...`);
    lines.push(`Setting up ${pkg.name} (${pkg.version}) ...`);
  }

  writeState(state);
  syncBinStubs(state);

  return {
    ok: true,
    installed: Array.from(toInstall),
    output: lines.join('\n'),
  };
}

export function removePackages(names: string[]): { ok: boolean; output: string; removed: string[] } {
  const state = readState();
  const coreProtected = new Set(['bash', 'coreutils']);
  const removed: string[] = [];
  const lines: string[] = ['Reading package lists... Done', 'Building dependency tree... Done'];

  for (const name of names) {
    if (coreProtected.has(name)) {
      return {
        ok: false,
        removed: [],
        output: `E: Essential package '${name}' cannot be removed.`,
      };
    }
    if (!state.installed[name]) {
      return {
        ok: false,
        removed: [],
        output: `Package '${name}' is not installed, so not removed.`,
      };
    }
    delete state.installed[name];
    removed.push(name);
    lines.push(`Removing ${name} ...`);
  }

  writeState(state);
  syncBinStubs(state);

  return {
    ok: true,
    removed,
    output: lines.join('\n'),
  };
}
