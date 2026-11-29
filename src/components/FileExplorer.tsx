import {
  Columns2,
  GitBranch,
  GitCommitHorizontal,
  Play,
  Rocket,
  Save,
  Square,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api';
import type {
  FileEntry,
  FileReadResult,
  GithubUser,
  GitStatusData,
  ScriptRunResult,
  StorageStats,
} from '../types';
import { type ExplorerClipboard, ExplorerPane } from './ExplorerPane';

interface FileExplorerProps {
  currentPath: string;
  onChangePath: (path: string) => void;
  onOpenInTerminal: (path: string) => void;
  githubUser: GithubUser | null;
  onRequireGithub: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FileExplorer({
  currentPath,
  onChangePath,
  onOpenInTerminal,
  githubUser,
  onRequireGithub,
}: FileExplorerProps) {
  const [dualMode, setDualMode] = useState(true);
  const [activePane, setActivePane] = useState<'A' | 'B'>('A');
  const [mobilePaneTab, setMobilePaneTab] = useState<'A' | 'B'>('A');

  // Pane B defaults to Android Internal Storage so user immediately sees Linux Home (Pane A) <-> Android Storage (Pane B)
  const [paneBPath, setPaneBPath] = useState('/storage/emulated/0');

  const [entriesA, setEntriesA] = useState<FileEntry[]>([]);
  const [entriesB, setEntriesB] = useState<FileEntry[]>([]);
  const [loadingA, setLoadingA] = useState(true);
  const [loadingB, setLoadingB] = useState(true);

  const [selectedA, setSelectedA] = useState<Set<string>>(new Set());
  const [selectedB, setSelectedB] = useState<Set<string>>(new Set());
  const [clipboard, setClipboard] = useState<ExplorerClipboard | null>(null);

  const [stats, setStats] = useState<StorageStats | null>(null);
  const [gitStatus, setGitStatus] = useState<GitStatusData | null>(null);
  const [commitMsg, setCommitMsg] = useState('');
  const [gitBusy, setGitBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Code Editor & Direct Script Runner state
  const [activeFile, setActiveFile] = useState<FileReadResult | null>(null);
  const [editorText, setEditorText] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [runResult, setRunResult] = useState<ScriptRunResult | null>(null);
  const [running, setRunning] = useState(false);
  const [deployMessage, setDeployMessage] = useState<string | null>(null);

  const activeDirPath = activePane === 'A' ? currentPath : paneBPath;

  const loadPaneA = useCallback(async () => {
    setLoadingA(true);
    try {
      const res = await apiFetch<{ entries: FileEntry[] }>(
        `/api/fs/list?path=${encodeURIComponent(currentPath)}&hidden=true`
      );
      setEntriesA(res.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Pane A');
    } finally {
      setLoadingA(false);
    }
  }, [currentPath]);

  const loadPaneB = useCallback(async () => {
    setLoadingB(true);
    try {
      const res = await apiFetch<{ entries: FileEntry[] }>(
        `/api/fs/list?path=${encodeURIComponent(paneBPath)}&hidden=true`
      );
      setEntriesB(res.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Pane B');
    } finally {
      setLoadingB(false);
    }
  }, [paneBPath]);

  const loadMetaAndGit = useCallback(async () => {
    try {
      const [statsRes, gitRes] = await Promise.all([
        apiFetch<StorageStats>('/api/fs/stats'),
        apiFetch<GitStatusData>(`/api/github/git-status?path=${encodeURIComponent(activeDirPath)}`),
      ]);
      setStats(statsRes);
      setGitStatus(gitRes);
    } catch {
      // ignore background meta refresh error
    }
  }, [activeDirPath]);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadPaneA(), loadPaneB(), loadMetaAndGit()]);
  }, [loadPaneA, loadPaneB, loadMetaAndGit]);

  useEffect(() => {
    loadPaneA();
  }, [loadPaneA]);

  useEffect(() => {
    loadPaneB();
  }, [loadPaneB]);

  useEffect(() => {
    loadMetaAndGit();
  }, [loadMetaAndGit]);

  const handleBatchTransfer = async (
    action: 'copy' | 'move' | 'delete',
    items: string[],
    targetDir?: string
  ) => {
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ ok: boolean; count: number; action: string; targetDir?: string }>(
        '/api/fs/batch',
        {
          method: 'POST',
          body: JSON.stringify({ action, items, targetDir }),
        }
      );

      if (action === 'delete') {
        setNotice(`Deleted ${res.count} item${res.count === 1 ? '' : 's'}.`);
        if (activeFile && items.includes(activeFile.path)) {
          setActiveFile(null);
          setRunResult(null);
        }
      } else {
        setNotice(
          `${action === 'copy' ? 'Copied' : 'Moved'} ${res.count} item${
            res.count === 1 ? '' : 's'
          } to ${res.targetDir}.`
        );
      }

      setSelectedA(new Set());
      setSelectedB(new Set());
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'File operation failed');
    }
  };

  const openFile = async (entry: FileEntry) => {
    try {
      setError(null);
      setDeployMessage(null);
      const data = await apiFetch<FileReadResult>(`/api/fs/read?path=${encodeURIComponent(entry.path)}`);
      setActiveFile(data);
      setEditorText(data.content);
      setDirty(false);
      setRunResult(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read file');
    }
  };

  const handleSaveFile = async () => {
    if (!activeFile) return;
    setSaving(true);
    try {
      await apiFetch('/api/fs/write', {
        method: 'POST',
        body: JSON.stringify({
          path: activeFile.path,
          content: editorText,
          executable: activeFile.executable,
        }),
      });
      setDirty(false);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save file');
    } finally {
      setSaving(false);
    }
  };

  const handleRunFile = async (targetPath: string) => {
    setRunning(true);
    setDeployMessage(null);
    try {
      if (activeFile && activeFile.path === targetPath && dirty) {
        await apiFetch('/api/fs/write', {
          method: 'POST',
          body: JSON.stringify({
            path: activeFile.path,
            content: editorText,
            executable: activeFile.executable,
          }),
        });
        setDirty(false);
      }
      if (!activeFile || activeFile.path !== targetPath) {
        const data = await apiFetch<FileReadResult>(`/api/fs/read?path=${encodeURIComponent(targetPath)}`);
        setActiveFile(data);
        setEditorText(data.content);
        setDirty(false);
      }
      const res = await apiFetch<ScriptRunResult>('/api/terminal/run-file', {
        method: 'POST',
        body: JSON.stringify({ path: targetPath }),
      });
      setRunResult(res);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Execution failed');
    } finally {
      setRunning(false);
    }
  };

  const handleDeployGist = async () => {
    if (!activeFile) return;
    if (!githubUser) {
      onRequireGithub();
      return;
    }
    setDeployMessage(null);
    try {
      if (dirty) await handleSaveFile();
      const res = await apiFetch<{ gist: { id: string; html_url: string } }>('/api/github/deploy-gist', {
        method: 'POST',
        body: JSON.stringify({
          path: activeFile.path,
          description: `Deployed from DroidFS (${activeFile.path})`,
          isPublic: false,
        }),
      });
      setDeployMessage(`Deployed Gist: ${res.gist.html_url}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gist deployment failed');
    }
  };

  const handleGitAction = async (action: 'init' | 'commit' | 'push' | 'pull') => {
    if (action === 'push' && !githubUser) {
      onRequireGithub();
      return;
    }
    setGitBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch<{ output: string }>('/api/github/git-action', {
        method: 'POST',
        body: JSON.stringify({
          path: activeDirPath,
          action,
          message: commitMsg.trim() || 'Update from DroidFS Explorer',
        }),
      });
      setNotice(res.output || `git ${action} completed`);
      if (action === 'commit') setCommitMsg('');
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Git ${action} failed`);
    } finally {
      setGitBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1600px] px-4 py-4 pb-20 md:px-6 md:py-5 md:pb-6 space-y-4">
      {/* Top Workspace Control Bar: Layout Mode, Storage & Active Pane Git */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#1E2944] bg-[#0F1629] px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-1 rounded-xl border border-[#222F52] bg-[#080C18] p-1">
            <button
              type="button"
              onClick={() => setDualMode(false)}
              className={`flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                !dualMode ? 'bg-[#1D2847] text-indigo-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Square className="h-3.5 w-3.5" />
              Single Pane
            </button>
            <button
              type="button"
              onClick={() => setDualMode(true)}
              className={`flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                dualMode ? 'bg-[#1D2847] text-indigo-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
              Dual Pane
            </button>
          </div>

          {stats && (
            <span className="hidden sm:inline font-mono text-xs text-slate-400">
              Internal {formatBytes(stats.sdcard.totalBytes)} · Home {formatBytes(stats.home.totalBytes)} ·{' '}
              {stats.total.fileCount} files
            </span>
          )}
        </div>

        {/* Active Pane Contextual Git Strip */}
        <div className="flex flex-wrap items-center gap-2">
          {!gitStatus?.isRepo ? (
            <button
              type="button"
              onClick={() => handleGitAction('init')}
              disabled={gitBusy}
              className="flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#28375A] bg-[#141D35] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1B2746] whitespace-nowrap"
            >
              <GitBranch className="h-3.5 w-3.5 text-indigo-300" />
              Git Init (Pane {activePane})
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-teal-300 whitespace-nowrap">
                {gitStatus.branch} · {gitStatus.changes.length} changed
              </span>
              <input
                type="text"
                value={commitMsg}
                onChange={(e) => setCommitMsg(e.target.value)}
                placeholder="Commit message..."
                className="h-9 w-44 rounded-xl border border-[#243254] bg-[#080C18] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleGitAction('commit')}
                disabled={gitBusy}
                className="flex min-h-[36px] items-center gap-1 rounded-xl bg-indigo-500/20 border border-indigo-400/40 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/30 whitespace-nowrap"
              >
                <GitCommitHorizontal className="h-3.5 w-3.5" />
                Commit
              </button>
              <button
                type="button"
                onClick={() => handleGitAction('push')}
                disabled={gitBusy || !gitStatus.remoteUrl}
                className="min-h-[36px] rounded-xl border border-[#28375A] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1B2746] disabled:opacity-40 whitespace-nowrap"
              >
                Push
              </button>
              <button
                type="button"
                onClick={() => handleGitAction('pull')}
                disabled={gitBusy || !gitStatus.remoteUrl}
                className="min-h-[36px] rounded-xl border border-[#28375A] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1B2746] disabled:opacity-40 whitespace-nowrap"
              >
                Pull
              </button>
            </div>
          )}
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-teal-500/30 bg-teal-950/30 px-4 py-2.5 text-xs text-teal-200">
          <span className="font-mono whitespace-pre-wrap">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-teal-300 hover:text-white ml-4">
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-950/30 px-4 py-2.5 text-xs text-rose-200">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-rose-300 hover:text-white ml-4">
            Dismiss
          </button>
        </div>
      )}

      {/* Mobile Pane Switcher when in Dual Mode */}
      {dualMode && (
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#1E2944] bg-[#0F1629] p-1 lg:hidden">
          <button
            type="button"
            onClick={() => {
              setMobilePaneTab('A');
              setActivePane('A');
            }}
            className={`min-h-[40px] rounded-lg text-xs font-medium ${
              mobilePaneTab === 'A' ? 'bg-[#1D2847] text-indigo-300' : 'text-slate-400'
            }`}
          >
            Pane A ({currentPath.split('/').pop() || '/'})
          </button>
          <button
            type="button"
            onClick={() => {
              setMobilePaneTab('B');
              setActivePane('B');
            }}
            className={`min-h-[40px] rounded-lg text-xs font-medium ${
              mobilePaneTab === 'B' ? 'bg-[#1D2847] text-indigo-300' : 'text-slate-400'
            }`}
          >
            Pane B ({paneBPath.split('/').pop() || '/'})
          </button>
        </div>
      )}

      {/* Dual or Single Pane File Grid */}
      <div className={`grid gap-4 ${dualMode ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
        <div className={dualMode && mobilePaneTab !== 'A' ? 'hidden lg:block' : 'block'}>
          <ExplorerPane
            paneId="A"
            dualMode={dualMode}
            isActive={activePane === 'A'}
            onActivate={() => setActivePane('A')}
            currentPath={currentPath}
            otherPanePath={paneBPath}
            onChangePath={(next) => {
              setSelectedA(new Set());
              onChangePath(next);
            }}
            entries={entriesA}
            loading={loadingA}
            selectedPaths={selectedA}
            onToggleSelect={(p) =>
              setSelectedA((prev) => {
                const next = new Set(prev);
                if (next.has(p)) next.delete(p);
                else next.add(p);
                return next;
              })
            }
            onSelectAll={(paths) => setSelectedA(new Set(paths))}
            onClearSelection={() => setSelectedA(new Set())}
            onRefresh={refreshAll}
            onOpenFile={openFile}
            onRunFile={handleRunFile}
            onOpenInTerminal={onOpenInTerminal}
            onBatchTransfer={handleBatchTransfer}
            clipboard={clipboard}
            onSetClipboard={setClipboard}
            activeFilePath={activeFile?.path || null}
            onError={setError}
          />
        </div>

        {dualMode && (
          <div className={mobilePaneTab !== 'B' ? 'hidden lg:block' : 'block'}>
            <ExplorerPane
              paneId="B"
              dualMode={dualMode}
              isActive={activePane === 'B'}
              onActivate={() => setActivePane('B')}
              currentPath={paneBPath}
              otherPanePath={currentPath}
              onChangePath={(next) => {
                setSelectedB(new Set());
                setPaneBPath(next);
              }}
              entries={entriesB}
              loading={loadingB}
              selectedPaths={selectedB}
              onToggleSelect={(p) =>
                setSelectedB((prev) => {
                  const next = new Set(prev);
                  if (next.has(p)) next.delete(p);
                  else next.add(p);
                  return next;
                })
              }
              onSelectAll={(paths) => setSelectedB(new Set(paths))}
              onClearSelection={() => setSelectedB(new Set())}
              onRefresh={refreshAll}
              onOpenFile={openFile}
              onRunFile={handleRunFile}
              onOpenInTerminal={onOpenInTerminal}
              onBatchTransfer={handleBatchTransfer}
              clipboard={clipboard}
              onSetClipboard={setClipboard}
              activeFilePath={activeFile?.path || null}
              onError={setError}
            />
          </div>
        )}
      </div>

      {/* Code Editor & Direct Script Runner Drawer */}
      {activeFile && (
        <section className="rounded-2xl border border-[#243254] bg-[#0F1629] shadow-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2944] bg-[#131C33] px-4 py-3">
            <div className="min-w-0">
              <h3 className="font-mono text-sm font-semibold text-slate-100 truncate">
                {activeFile.path}
                {dirty ? ' *' : ''}
              </h3>
              <p className="font-mono text-[11px] text-slate-400 truncate">
                {activeFile.language || 'plain'} · {formatBytes(activeFile.size)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSaveFile}
                disabled={saving || !dirty || activeFile.isBinary}
                className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#28375A] bg-[#16203B] px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-[#1E2B4E] disabled:opacity-40 whitespace-nowrap"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Saving...' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() => handleRunFile(activeFile.path)}
                disabled={running || activeFile.isBinary}
                className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-40 whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                {running ? 'Running...' : 'Run Script'}
              </button>
              <button
                type="button"
                onClick={handleDeployGist}
                disabled={activeFile.isBinary}
                className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-indigo-400/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25 whitespace-nowrap"
              >
                <Rocket className="h-3.5 w-3.5" />
                Deploy Gist
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveFile(null);
                  setRunResult(null);
                }}
                aria-label="Close editor"
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl text-slate-400 hover:bg-[#1E2944] hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {deployMessage && (
            <div className="border-b border-teal-500/30 bg-teal-950/30 px-4 py-2 font-mono text-xs text-teal-200 break-all">
              {deployMessage}
            </div>
          )}

          <div className={`grid grid-cols-1 ${runResult ? 'lg:grid-cols-2' : ''}`}>
            <textarea
              value={editorText}
              onChange={(e) => {
                setEditorText(e.target.value);
                setDirty(true);
              }}
              readOnly={activeFile.isBinary}
              spellCheck={false}
              className="min-h-[260px] w-full resize-y bg-[#080C18] p-4 font-mono text-xs leading-6 text-slate-200 focus:outline-none"
            />

            {runResult && (
              <div className="border-t border-[#1E2944] bg-[#060913] p-4 lg:border-l lg:border-t-0">
                <div className="flex items-center justify-between text-xs border-b border-[#1A243F] pb-2">
                  <span className="font-mono text-slate-400">
                    {runResult.runtime} · {runResult.durationMs} ms
                  </span>
                  <span
                    className={`font-mono font-medium ${
                      runResult.exitCode === 0 ? 'text-teal-300' : 'text-rose-400'
                    }`}
                  >
                    exit {runResult.exitCode}
                  </span>
                </div>
                {runResult.stdout && (
                  <pre className="mt-3 max-h-60 overflow-auto font-mono text-xs text-slate-200 whitespace-pre-wrap">
                    {runResult.stdout}
                  </pre>
                )}
                {runResult.stderr && (
                  <pre className="mt-3 max-h-40 overflow-auto font-mono text-xs text-rose-300 whitespace-pre-wrap">
                    {runResult.stderr}
                  </pre>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
