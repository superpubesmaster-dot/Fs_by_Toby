import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ClipboardCopy,
  ClipboardPaste,
  Code2,
  Download,
  Eye,
  EyeOff,
  File,
  FilePlus,
  Folder,
  FolderPlus,
  Play,
  RefreshCw,
  Scissors,
  Search,
  ShieldCheck,
  Terminal as TerminalIcon,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api';
import type { FileEntry } from '../types';

export interface ExplorerClipboard {
  mode: 'copy' | 'move';
  items: string[];
  sourcePane: 'A' | 'B';
}

interface PathSuggestion {
  name: string;
  type: 'dir' | 'file';
  virtualPath: string;
  completion: string;
  size: number;
}

interface ExplorerPaneProps {
  paneId: 'A' | 'B';
  dualMode: boolean;
  isActive: boolean;
  onActivate: () => void;
  currentPath: string;
  otherPanePath: string;
  onChangePath: (path: string) => void;
  entries: FileEntry[];
  loading: boolean;
  selectedPaths: Set<string>;
  onToggleSelect: (path: string) => void;
  onSelectAll: (paths: string[]) => void;
  onClearSelection: () => void;
  onRefresh: () => void;
  onOpenFile: (entry: FileEntry) => void;
  onRunFile: (path: string) => void;
  onOpenInTerminal: (path: string) => void;
  onBatchTransfer: (
    action: 'copy' | 'move' | 'delete',
    items: string[],
    targetDir?: string
  ) => Promise<void>;
  clipboard: ExplorerClipboard | null;
  onSetClipboard: (clip: ExplorerClipboard | null) => void;
  activeFilePath: string | null;
  onError: (msg: string) => void;
}

const RUNNABLE_EXTS = new Set(['.sh', '.bash', '.py', '.js', '.mjs', '.ts', '.c', '.cpp']);

const QUICK_MOUNTS = [
  { label: 'Internal (/sdcard)', path: '/storage/emulated/0' },
  { label: 'Home (~)', path: '/data/data/com.droidfs/files/home' },
  { label: 'Scripts', path: '/data/data/com.droidfs/files/home/scripts' },
  { label: 'Repos', path: '/data/data/com.droidfs/files/home/repos' },
  { label: 'System (/etc)', path: '/etc' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function ExplorerPane({
  paneId,
  dualMode,
  isActive,
  onActivate,
  currentPath,
  otherPanePath,
  onChangePath,
  entries,
  loading,
  selectedPaths,
  onToggleSelect,
  onSelectAll,
  onClearSelection,
  onRefresh,
  onOpenFile,
  onRunFile,
  onOpenInTerminal,
  onBatchTransfer,
  clipboard,
  onSetClipboard,
  activeFilePath,
  onError,
}: ExplorerPaneProps) {
  const [search, setSearch] = useState('');
  const [showHidden, setShowHidden] = useState(true);
  const [createMode, setCreateMode] = useState<'file' | 'folder' | null>(null);
  const [newName, setNewName] = useState('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [suggestions, setSuggestions] = useState<PathSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Live path / file autocomplete suggestions while typing in search/jump bar
  useEffect(() => {
    const q = search.trim();
    if (!q || !showSuggestions) {
      setSuggestions([]);
      return;
    }

    const timer = setTimeout(() => {
      apiFetch<{ suggestions: PathSuggestion[] }>(
        `/api/fs/suggest?cwd=${encodeURIComponent(currentPath)}&prefix=${encodeURIComponent(q)}`
      )
        .then((res) => setSuggestions(res.suggestions))
        .catch(() => setSuggestions([]));
    }, 80);

    return () => clearTimeout(timer);
  }, [search, currentPath, showSuggestions]);

  const visibleEntries = entries.filter((e) => {
    if (!showHidden && e.name.startsWith('.')) return false;
    const q = search.trim().toLowerCase();
    if (q && !q.includes('/') && !q.startsWith('~')) {
      return e.name.toLowerCase().includes(q);
    }
    return true;
  });

  const pathSegments = currentPath.split('/').filter(Boolean);
  const parentPath = pathSegments.length <= 1 ? '/' : '/' + pathSegments.slice(0, -1).join('/');
  const allVisibleSelected =
    visibleEntries.length > 0 && visibleEntries.every((e) => selectedPaths.has(e.path));

  const selectedArray = Array.from(selectedPaths);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean || !createMode) return;
    const target = currentPath === '/' ? `/${clean}` : `${currentPath}/${clean}`;
    try {
      if (createMode === 'folder') {
        await apiFetch('/api/fs/mkdir', { method: 'POST', body: JSON.stringify({ path: target }) });
      } else {
        await apiFetch('/api/fs/write', {
          method: 'POST',
          body: JSON.stringify({ path: target, content: '' }),
        });
      }
      setCreateMode(null);
      setNewName('');
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Creation failed');
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent, entry: FileEntry) => {
    e.preventDefault();
    const clean = renameValue.trim();
    if (!clean || clean === entry.name) {
      setRenamingPath(null);
      return;
    }
    const parent = entry.path.slice(0, entry.path.lastIndexOf('/')) || '/';
    const newPath = parent === '/' ? `/${clean}` : `${parent}/${clean}`;
    try {
      await apiFetch('/api/fs/rename', {
        method: 'POST',
        body: JSON.stringify({ oldPath: entry.path, newPath }),
      });
      setRenamingPath(null);
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Rename failed');
    }
  };

  const handleToggleExec = async (entry: FileEntry) => {
    try {
      await apiFetch('/api/fs/chmod', {
        method: 'POST',
        body: JSON.stringify({ path: entry.path, executable: !entry.executable }),
      });
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to change permissions');
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const target = currentPath === '/' ? `/${file.name}` : `${currentPath}/${file.name}`;
      await apiFetch('/api/fs/write', {
        method: 'POST',
        body: JSON.stringify({ path: target, content: text }),
      });
      onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      e.target.value = '';
    }
  };

  const handleSuggestionSelect = (item: PathSuggestion) => {
    setShowSuggestions(false);
    setSearch('');
    if (item.type === 'dir') {
      onChangePath(item.virtualPath);
    } else {
      const match = entries.find((e) => e.path === item.virtualPath);
      if (match) {
        onOpenFile(match);
      } else {
        onOpenFile({
          name: item.name,
          path: item.virtualPath,
          type: 'file',
          size: item.size,
          mtime: new Date().toISOString(),
          mode: '-rw-r--r--',
          owner: 'u0_a241',
          group: 'u0_a241',
          executable: false,
          extension: '',
          language: null,
        });
      }
    }
  };

  return (
    <div
      onMouseDown={onActivate}
      className={`flex flex-col rounded-2xl border bg-[#0F1629] transition-colors shadow-sm ${
        isActive ? 'border-indigo-400/60' : 'border-[#1E2944]'
      }`}
    >
      {/* Pane Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2944] bg-[#131C33] px-3.5 py-2.5 rounded-t-2xl">
        <div className="flex items-center gap-2 min-w-0">
          {dualMode && (
            <span
              className={`font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                isActive ? 'bg-indigo-500/20 text-indigo-200' : 'bg-[#19233E] text-slate-400'
              }`}
            >
              Pane {paneId}
            </span>
          )}
          <select
            aria-label={`Pane ${paneId} quick partition`}
            value={
              QUICK_MOUNTS.find((m) => m.path === currentPath)?.path || ''
            }
            onChange={(e) => {
              if (e.target.value) onChangePath(e.target.value);
            }}
            className="h-8 rounded-lg border border-[#253358] bg-[#0B1020] px-2 text-xs text-slate-200 focus:border-indigo-400 focus:outline-none"
          >
            <option value="" disabled>
              Jump to mount...
            </option>
            {QUICK_MOUNTS.map((m) => (
              <option key={m.path} value={m.path}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenInTerminal(currentPath)}
            title="Open current directory in Terminal"
            className="flex min-h-[34px] items-center gap-1 rounded-lg border border-[#253358] bg-[#0B1020] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-[#19233E] whitespace-nowrap"
          >
            <TerminalIcon className="h-3.5 w-3.5 text-teal-300" />
            <span className="hidden sm:inline">Shell</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            aria-label={`Refresh Pane ${paneId}`}
            className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg border border-[#253358] bg-[#0B1020] text-slate-300 hover:bg-[#19233E]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Breadcrumb Bar */}
      <div className="flex items-center gap-2 border-b border-[#1A243F] px-3.5 py-2">
        <button
          type="button"
          onClick={() => onChangePath(parentPath)}
          disabled={currentPath === '/'}
          aria-label="Go up one folder"
          className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-[#253358] bg-[#0B1020] text-slate-300 hover:bg-[#19233E] disabled:opacity-40"
        >
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto font-mono text-xs text-slate-300">
          <button
            type="button"
            onClick={() => onChangePath('/')}
            className="rounded px-1.5 py-1 text-slate-400 hover:bg-[#19233E] hover:text-slate-100"
          >
            /
          </button>
          {pathSegments.map((seg, i) => {
            const segPath = '/' + pathSegments.slice(0, i + 1).join('/');
            const isLast = i === pathSegments.length - 1;
            return (
              <span key={segPath} className="flex items-center gap-1 shrink-0">
                <span className="text-slate-600">/</span>
                <button
                  type="button"
                  onClick={() => onChangePath(segPath)}
                  className={`rounded px-1.5 py-1 transition-colors ${
                    isLast
                      ? 'text-indigo-300 font-medium'
                      : 'text-slate-400 hover:bg-[#19233E] hover:text-slate-100'
                  }`}
                >
                  {seg}
                </button>
              </span>
            );
          })}
        </div>
      </div>

      {/* Filter/Autocomplete Input & Creation Toolbar */}
      <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-[#1A243F] px-3.5 py-2.5">
        <div className="relative min-w-[160px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={search}
            onFocus={() => setShowSuggestions(true)}
            onBlur={() => setTimeout(() => setShowSuggestions(false), 160)}
            onChange={(e) => {
              setSearch(e.target.value);
              setShowSuggestions(true);
            }}
            placeholder="Filter or type path (~/scripts, /sdcard)..."
            className="h-9 w-full rounded-xl border border-[#222F52] bg-[#080C18] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
          />

          {/* Live Autocomplete Dropdown */}
          {showSuggestions && suggestions.length > 0 && (
            <div className="absolute left-0 right-0 top-10 z-20 max-h-56 overflow-y-auto rounded-xl border border-[#2B3B64] bg-[#0B1020] shadow-xl">
              {suggestions.map((s) => (
                <button
                  key={s.virtualPath}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSuggestionSelect(s);
                  }}
                  className="flex w-full min-h-[38px] items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-[#16203B]"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {s.type === 'dir' ? (
                      <Folder className="h-3.5 w-3.5 text-amber-300 shrink-0" />
                    ) : (
                      <Code2 className="h-3.5 w-3.5 text-indigo-300 shrink-0" />
                    )}
                    <span className="font-mono text-slate-100 truncate">{s.completion}</span>
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 shrink-0">
                    {s.type === 'dir' ? 'open dir' : 'open file'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setCreateMode('file');
              setNewName('');
            }}
            title="New File"
            className="flex min-h-[36px] items-center gap-1 rounded-xl border border-[#222F52] bg-[#0B1020] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-[#19233E]"
          >
            <FilePlus className="h-3.5 w-3.5 text-indigo-300" />
            <span className="hidden sm:inline">File</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setCreateMode('folder');
              setNewName('');
            }}
            title="New Folder"
            className="flex min-h-[36px] items-center gap-1 rounded-xl border border-[#222F52] bg-[#0B1020] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-[#19233E]"
          >
            <FolderPlus className="h-3.5 w-3.5 text-amber-300" />
            <span className="hidden sm:inline">Folder</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Upload file"
            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl border border-[#222F52] bg-[#0B1020] text-teal-300 hover:bg-[#19233E]"
          >
            <Upload className="h-3.5 w-3.5" />
          </button>
          <input ref={fileInputRef} type="file" onChange={handleUpload} className="hidden" />
          <button
            type="button"
            onClick={() => setShowHidden((v) => !v)}
            title={showHidden ? 'Hide dotfiles' : 'Show dotfiles'}
            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl border border-[#222F52] bg-[#0B1020] text-slate-400 hover:text-slate-100"
          >
            {showHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Inline Create Form */}
      {createMode && (
        <form
          onSubmit={handleCreateSubmit}
          className="flex items-center gap-2 border-b border-[#1E2944] bg-[#141D35] px-3.5 py-2.5"
        >
          <span className="text-xs font-medium text-slate-300 whitespace-nowrap">
            New {createMode}:
          </span>
          <input
            type="text"
            autoFocus
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={createMode === 'file' ? 'script.py' : 'workspace'}
            className="h-8 flex-1 rounded-lg border border-[#2D3E69] bg-[#080C18] px-2.5 font-mono text-xs text-slate-100 focus:border-indigo-400 focus:outline-none"
          />
          <button
            type="submit"
            className="min-h-[32px] rounded-lg bg-indigo-500 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-400"
          >
            Create
          </button>
          <button
            type="button"
            onClick={() => setCreateMode(null)}
            className="min-h-[32px] rounded-lg border border-[#28375A] px-2.5 py-1 text-xs text-slate-300"
          >
            Cancel
          </button>
        </form>
      )}

      {/* Bulk Selection & Cross-Pane Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1A243F] bg-[#0B1020] px-3.5 py-2">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            role="checkbox"
            aria-checked={allVisibleSelected}
            aria-label={`Select all in Pane ${paneId}`}
            onClick={() => {
              if (allVisibleSelected) {
                onClearSelection();
              } else {
                onSelectAll(visibleEntries.map((e) => e.path));
              }
            }}
            className={`flex h-5 w-5 items-center justify-center rounded border transition-colors ${
              allVisibleSelected
                ? 'border-indigo-400 bg-indigo-500 text-white'
                : 'border-[#33446E] bg-[#0F1629] hover:border-indigo-400/70'
            }`}
          >
            {allVisibleSelected && <Check className="h-3.5 w-3.5" />}
          </button>
          <span className="font-mono text-xs text-slate-400">
            {selectedArray.length > 0
              ? `${selectedArray.length} selected`
              : `${visibleEntries.length} items`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {selectedArray.length > 0 && (
            <>
              <button
                type="button"
                onClick={() =>
                  onSetClipboard({ mode: 'copy', items: selectedArray, sourcePane: paneId })
                }
                className="flex min-h-[32px] items-center gap-1 rounded-lg border border-[#263458] bg-[#131C33] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-[#1C2847]"
              >
                <ClipboardCopy className="h-3.5 w-3.5 text-indigo-300" />
                Copy
              </button>
              <button
                type="button"
                onClick={() =>
                  onSetClipboard({ mode: 'move', items: selectedArray, sourcePane: paneId })
                }
                className="flex min-h-[32px] items-center gap-1 rounded-lg border border-[#263458] bg-[#131C33] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-[#1C2847]"
              >
                <Scissors className="h-3.5 w-3.5 text-amber-300" />
                Move
              </button>

              {dualMode && (
                <>
                  <button
                    type="button"
                    onClick={() => onBatchTransfer('copy', selectedArray, otherPanePath)}
                    className="flex min-h-[32px] items-center gap-1 rounded-lg bg-indigo-500/20 border border-indigo-400/40 px-2.5 py-1 text-xs font-medium text-indigo-200 hover:bg-indigo-500/30 whitespace-nowrap"
                  >
                    {paneId === 'A' ? (
                      <>
                        Copy to B
                        <ArrowRight className="h-3.5 w-3.5" />
                      </>
                    ) : (
                      <>
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Copy to A
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onBatchTransfer('move', selectedArray, otherPanePath)}
                    className="flex min-h-[32px] items-center gap-1 rounded-lg bg-teal-500/15 border border-teal-400/40 px-2.5 py-1 text-xs font-medium text-teal-200 hover:bg-teal-500/25 whitespace-nowrap"
                  >
                    {paneId === 'A' ? (
                      <>
                        Move to B
                        <ArrowRight className="h-3.5 w-3.5" />
                      </>
                    ) : (
                      <>
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Move to A
                      </>
                    )}
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => onBatchTransfer('delete', selectedArray)}
                className="flex min-h-[32px] items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-950/30 px-2.5 py-1 text-xs font-medium text-rose-300 hover:bg-rose-950/60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </>
          )}

          {clipboard && clipboard.items.length > 0 && (
            <button
              type="button"
              onClick={async () => {
                await onBatchTransfer(clipboard.mode, clipboard.items, currentPath);
                if (clipboard.mode === 'move') onSetClipboard(null);
              }}
              className="flex min-h-[32px] items-center gap-1 rounded-lg bg-indigo-500 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-400 whitespace-nowrap"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              Paste {clipboard.items.length} ({clipboard.mode})
            </button>
          )}
        </div>
      </div>

      {/* File List Rows */}
      <div className="max-h-[460px] overflow-y-auto divide-y divide-[#17203A]">
        {loading && entries.length === 0 ? (
          <div className="space-y-2 p-3.5">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-11 animate-pulse rounded-xl bg-[#151F3A]" />
            ))}
          </div>
        ) : visibleEntries.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm font-medium text-slate-300">
              {search ? 'No matching files in this directory' : 'Directory is empty'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Create files or paste items here from the other pane.
            </p>
          </div>
        ) : (
          visibleEntries.map((entry) => {
            const isChecked = selectedPaths.has(entry.path);
            const isRunnable =
              entry.type === 'file' && (RUNNABLE_EXTS.has(entry.extension) || entry.executable);
            const isSelectedFile = activeFilePath === entry.path;

            return (
              <div
                key={entry.path}
                className={`group flex min-h-[46px] items-center justify-between gap-2 px-3.5 py-2 transition-colors ${
                  isChecked
                    ? 'bg-indigo-500/12'
                    : isSelectedFile
                      ? 'bg-teal-500/10'
                      : 'hover:bg-[#141D35]'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isChecked}
                    aria-label={`Select ${entry.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleSelect(entry.path);
                    }}
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                      isChecked
                        ? 'border-indigo-400 bg-indigo-500 text-white'
                        : 'border-[#33446E] bg-[#0B1020] hover:border-indigo-400/70'
                    }`}
                  >
                    {isChecked && <Check className="h-3.5 w-3.5" />}
                  </button>

                  {entry.type === 'dir' ? (
                    <Folder className="h-4 w-4 shrink-0 text-amber-300" />
                  ) : (
                    <File
                      className={`h-4 w-4 shrink-0 ${
                        entry.executable ? 'text-teal-300' : 'text-slate-400'
                      }`}
                    />
                  )}

                  {renamingPath === entry.path ? (
                    <form
                      onSubmit={(e) => handleRenameSubmit(e, entry)}
                      className="flex flex-1 items-center gap-1.5"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        className="h-8 flex-1 rounded-lg border border-indigo-400 bg-[#080C18] px-2 font-mono text-xs text-slate-100 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-indigo-500 px-2.5 py-1 text-xs font-semibold text-white"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingPath(null)}
                        className="rounded-lg border border-[#28375A] px-2 py-1 text-xs text-slate-300"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        entry.type === 'dir' ? onChangePath(entry.path) : onOpenFile(entry)
                      }
                      className="min-w-0 flex-1 text-left focus-visible:outline-none"
                    >
                      <p
                        className={`text-sm font-medium truncate ${
                          entry.type === 'dir'
                            ? 'text-slate-100'
                            : entry.executable
                              ? 'text-teal-200'
                              : 'text-slate-200'
                        }`}
                      >
                        {entry.name}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 truncate">
                        {entry.mode} · {entry.owner} ·{' '}
                        {entry.type === 'dir' ? 'dir' : formatBytes(entry.size)} ·{' '}
                        {formatShortDate(entry.mtime)}
                      </p>
                    </button>
                  )}
                </div>

                {/* Quick Row Actions */}
                <div className="flex items-center gap-1 shrink-0">
                  {isRunnable && (
                    <button
                      type="button"
                      onClick={() => onRunFile(entry.path)}
                      title="Run script"
                      className="flex min-h-[34px] items-center gap-1 rounded-lg bg-teal-500/15 px-2.5 py-1 text-xs font-medium text-teal-200 hover:bg-teal-500/25"
                    >
                      <Play className="h-3 w-3" />
                      <span className="hidden xl:inline">Run</span>
                    </button>
                  )}
                  {entry.type === 'file' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleToggleExec(entry)}
                        title={entry.executable ? 'Remove +x' : 'Grant +x'}
                        className={`hidden sm:flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg hover:bg-[#1B2644] ${
                          entry.executable ? 'text-teal-300' : 'text-slate-500 hover:text-slate-200'
                        }`}
                      >
                        <ShieldCheck className="h-4 w-4" />
                      </button>
                      <a
                        href={`/api/fs/download?path=${encodeURIComponent(entry.path)}`}
                        title="Download"
                        className="hidden sm:flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-slate-400 hover:bg-[#1B2644] hover:text-slate-100"
                      >
                        <Download className="h-4 w-4" />
                      </a>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setRenamingPath(entry.path);
                      setRenameValue(entry.name);
                    }}
                    className="hidden sm:inline-flex min-h-[34px] items-center rounded-lg px-2 py-1 text-xs text-slate-400 hover:bg-[#1B2644] hover:text-slate-100"
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    onClick={() => onBatchTransfer('delete', [entry.path])}
                    title="Delete"
                    className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-slate-500 hover:bg-rose-950/50 hover:text-rose-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
