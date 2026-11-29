export type WorkspaceTab = 'explorer' | 'terminal' | 'packages' | 'github';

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

export interface FileReadResult {
  path: string;
  name: string;
  content: string;
  size: number;
  mtime: string;
  language: string | null;
  executable: boolean;
  isBinary: boolean;
}

export interface StorageStats {
  sdcard: { totalBytes: number; fileCount: number; dirCount: number };
  home: { totalBytes: number; fileCount: number; dirCount: number };
  total: { totalBytes: number; fileCount: number; dirCount: number };
  homePath: string;
  sdcardPath: string;
}

export interface TerminalSessionState {
  cwd: string;
  user: 'u0_a241' | 'root';
  env: Record<string, string>;
}

export interface TerminalBlock {
  id: string;
  promptUser: 'u0_a241' | 'root';
  promptCwd: string;
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  timestamp: string;
}

export interface RepoPackage {
  name: string;
  version: string;
  category: 'Languages' | 'Build Tools' | 'VCS & Network' | 'Editors & CLI' | 'Media & DB';
  sizeKb: number;
  summary: string;
  dependencies: string[];
  nativeRuntime: boolean;
  binaryPath: string;
  installed: boolean;
  installedAt: string | null;
}

export interface GithubUser {
  login: string;
  name: string | null;
  avatar_url: string;
  html_url: string;
  public_repos: number;
}

export interface GithubRepo {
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
}

export interface GitStatusData {
  isRepo: boolean;
  path: string;
  branch: string | null;
  remoteUrl: string | null;
  changes: Array<{ code: string; file: string }>;
  commits: Array<{ hash: string; subject: string; date: string; author: string }>;
}

export interface ScriptRunResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  runtime: string;
  durationMs: number;
}
