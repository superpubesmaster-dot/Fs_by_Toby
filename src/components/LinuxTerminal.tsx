import {
  ChevronUp,
  Eraser,
  FileCode2,
  Folder,
  History,
  Package,
  Shield,
  Sparkles,
  Terminal as TerminalIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../api';
import type { RepoPackage, TerminalBlock, TerminalSessionState } from '../types';

interface LinuxTerminalProps {
  session: TerminalSessionState;
  onSessionChange: (next: TerminalSessionState) => void;
  blocks: TerminalBlock[];
  onAppendBlock: (block: TerminalBlock) => void;
  onClearBlocks: () => void;
}

interface SuggestionItem {
  id: string;
  label: string;
  insertValue: string;
  kind: 'command' | 'subcommand' | 'package' | 'dir' | 'file' | 'history';
  detail: string;
}

const COMMAND_CATALOG: Array<{ cmd: string; detail: string }> = [
  { cmd: 'ls', detail: 'List directory contents (-la, -lh)' },
  { cmd: 'cd', detail: 'Change working directory' },
  { cmd: 'pwd', detail: 'Print working directory' },
  { cmd: 'sudo', detail: 'Run command as root (uid=0)' },
  { cmd: 'su', detail: 'Switch shell user to root' },
  { cmd: 'apt', detail: 'Debian package manager (requires sudo)' },
  { cmd: 'pkg', detail: 'Termux package manager' },
  { cmd: 'python3', detail: 'Run Python 3 script or inline code' },
  { cmd: 'node', detail: 'Run Node.js JavaScript file' },
  { cmd: 'tsx', detail: 'Run TypeScript file directly' },
  { cmd: 'gcc', detail: 'Compile C source file' },
  { cmd: 'g++', detail: 'Compile C++ source file' },
  { cmd: 'bash', detail: 'Execute shell script' },
  { cmd: 'git', detail: 'Version control & GitHub sync' },
  { cmd: 'cat', detail: 'Print file contents' },
  { cmd: 'head', detail: 'Print first lines of file' },
  { cmd: 'tail', detail: 'Print last lines of file' },
  { cmd: 'grep', detail: 'Search text patterns (-i, -n)' },
  { cmd: 'find', detail: 'Search files in directory tree' },
  { cmd: 'tree', detail: 'Display recursive directory tree' },
  { cmd: 'mkdir', detail: 'Create directory' },
  { cmd: 'touch', detail: 'Create empty file or update mtime' },
  { cmd: 'cp', detail: 'Copy files or directories' },
  { cmd: 'mv', detail: 'Move or rename files' },
  { cmd: 'rm', detail: 'Remove files or directories (-rf)' },
  { cmd: 'chmod', detail: 'Change file executable permissions' },
  { cmd: 'chown', detail: 'Change file owner (root)' },
  { cmd: 'echo', detail: 'Print text or redirect to file' },
  { cmd: 'whoami', detail: 'Print effective user name' },
  { cmd: 'id', detail: 'Print user and group IDs' },
  { cmd: 'uname', detail: 'Print kernel and architecture (-a)' },
  { cmd: 'df', detail: 'Show filesystem storage usage (-h)' },
  { cmd: 'free', detail: 'Show memory usage (-h)' },
  { cmd: 'ps', detail: 'List active processes' },
  { cmd: 'which', detail: 'Locate installed binary path' },
  { cmd: 'env', detail: 'Show environment variables' },
  { cmd: 'clear', detail: 'Clear terminal screen' },
  { cmd: 'help', detail: 'List built-in commands' },
];

const PKG_SUBCOMMANDS = [
  { cmd: 'update', detail: 'Refresh repository package index' },
  { cmd: 'upgrade', detail: 'Upgrade installed packages' },
  { cmd: 'install', detail: 'Install one or more packages' },
  { cmd: 'remove', detail: 'Uninstall package from sandbox' },
  { cmd: 'search', detail: 'Search available packages' },
  { cmd: 'show', detail: 'Inspect package metadata & dependencies' },
  { cmd: 'list', detail: 'List packages (--installed)' },
];

const GIT_SUBCOMMANDS = [
  { cmd: 'status', detail: 'Show working tree status' },
  { cmd: 'init', detail: 'Create empty Git repository' },
  { cmd: 'add', detail: 'Stage file changes' },
  { cmd: 'commit', detail: 'Record changes (-m "message")' },
  { cmd: 'push', detail: 'Push commits to GitHub remote' },
  { cmd: 'pull', detail: 'Fetch and integrate remote updates' },
  { cmd: 'clone', detail: 'Clone GitHub repository URL' },
  { cmd: 'log', detail: 'Show commit history' },
  { cmd: 'branch', detail: 'List or create branches' },
  { cmd: 'diff', detail: 'Show unstaged changes' },
  { cmd: 'remote', detail: 'Manage remote connections' },
];

const QUICK_COMMANDS = [
  'ls -la',
  'sudo apt update',
  'pkg search python',
  'python3 ~/scripts/hello.py',
  'node ~/scripts/deploy.js',
  'gcc ~/scripts/fast_fib.c -o fib && ./fib',
  'git status',
];

const MOBILE_KEYS = [
  { label: 'Tab', action: 'tab' as const },
  { label: 'sudo ', insert: 'sudo ' },
  { label: 'su', insert: 'su' },
  { label: 'cd ..', insert: 'cd ..' },
  { label: '| ', insert: ' | ' },
  { label: '> ', insert: ' > ' },
  { label: '~/', insert: '~/' },
];

export function LinuxTerminal({
  session,
  onSessionChange,
  blocks,
  onAppendBlock,
  onClearBlocks,
}: LinuxTerminalProps) {
  const [input, setInput] = useState('');
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [packages, setPackages] = useState<RepoPackage[]>([]);
  const [pathSuggestions, setPathSuggestions] = useState<SuggestionItem[]>([]);
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(0);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    apiFetch<{ packages: RepoPackage[] }>('/api/packages')
      .then((res) => setPackages(res.packages))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [blocks, running]);

  // Parse current input segment (after &&, ;, |) for context-aware autocomplete
  const tokenContext = useMemo(() => {
    const segMatch = input.match(/(?:^|&&|;|\|)\s*(.*)$/);
    const segment = segMatch ? segMatch[1] : input;
    const prefixBeforeSegment = input.slice(0, input.length - segment.length);
    const hasTrailingSpace = /\s$/.test(segment);
    const rawParts = segment.trim().length > 0 ? segment.trim().split(/\s+/) : [];
    const parts = hasTrailingSpace ? [...rawParts, ''] : rawParts;

    // Strip leading 'sudo' when computing command context
    const isSudoPrefix = parts[0] === 'sudo' && parts.length > 1;
    const effectiveParts = isSudoPrefix ? parts.slice(1) : parts;
    const currentToken = effectiveParts[effectiveParts.length - 1] || '';
    const cmdName = effectiveParts[0] || '';

    return {
      segment,
      prefixBeforeSegment,
      parts,
      effectiveParts,
      currentToken,
      cmdName,
      isCommandPos: effectiveParts.length <= 1,
      isSudoPrefix,
    };
  }, [input]);

  // Fetch live path suggestions whenever typing a file/path argument
  useEffect(() => {
    const { isCommandPos, cmdName, effectiveParts, currentToken } = tokenContext;
    const isPkgArg =
      (cmdName === 'apt' || cmdName === 'apt-get' || cmdName === 'pkg') &&
      effectiveParts.length >= 2;
    const isGitSub = cmdName === 'git' && effectiveParts.length === 2;

    if (
      !input.trim() ||
      suggestionsDismissed ||
      (isCommandPos && !currentToken.includes('/') && !currentToken.startsWith('.')) ||
      isPkgArg ||
      isGitSub
    ) {
      setPathSuggestions([]);
      return;
    }

    const dirsOnly = cmdName === 'cd';
    const timer = setTimeout(() => {
      apiFetch<{
        suggestions: Array<{
          name: string;
          type: 'dir' | 'file';
          virtualPath: string;
          completion: string;
          size: number;
        }>;
      }>(
        `/api/fs/suggest?cwd=${encodeURIComponent(session.cwd)}&prefix=${encodeURIComponent(
          currentToken
        )}&dirsOnly=${dirsOnly}`
      )
        .then((res) => {
          setPathSuggestions(
            res.suggestions.map((s) => ({
              id: `path-${s.virtualPath}`,
              label: s.completion,
              insertValue: s.completion,
              kind: s.type === 'dir' ? 'dir' : 'file',
              detail: s.type === 'dir' ? 'directory' : `${s.size} B`,
            }))
          );
        })
        .catch(() => setPathSuggestions([]));
    }, 65);

    return () => clearTimeout(timer);
  }, [input, session.cwd, suggestionsDismissed, tokenContext]);

  const suggestions = useMemo<SuggestionItem[]>(() => {
    if (!input.trim() || suggestionsDismissed) return [];

    const { effectiveParts, currentToken, cmdName, isCommandPos } = tokenContext;
    const lowerToken = currentToken.toLowerCase();
    const items: SuggestionItem[] = [];

    // 1. Matching command history at full input level
    for (const h of history) {
      if (h.toLowerCase().startsWith(input.toLowerCase()) && h !== input) {
        items.push({
          id: `hist-${h}`,
          label: h,
          insertValue: h,
          kind: 'history',
          detail: 'recent command',
        });
      }
      if (items.length >= 2) break;
    }

    // 2. Command position
    if (isCommandPos && !currentToken.includes('/') && !currentToken.startsWith('.')) {
      for (const entry of COMMAND_CATALOG) {
        if (entry.cmd.startsWith(lowerToken)) {
          items.push({
            id: `cmd-${entry.cmd}`,
            label: entry.cmd,
            insertValue: `${entry.cmd} `,
            kind: 'command',
            detail: entry.detail,
          });
        }
      }
      return items.slice(0, 7);
    }

    // 3. apt / pkg subcommands & packages
    if (cmdName === 'apt' || cmdName === 'apt-get' || cmdName === 'pkg') {
      if (effectiveParts.length === 2) {
        for (const sub of PKG_SUBCOMMANDS) {
          if (sub.cmd.startsWith(lowerToken)) {
            items.push({
              id: `pkgsub-${sub.cmd}`,
              label: sub.cmd,
              insertValue: `${sub.cmd} `,
              kind: 'subcommand',
              detail: sub.detail,
            });
          }
        }
        return items.slice(0, 7);
      }

      const sub = effectiveParts[1];
      if (['install', 'remove', 'uninstall', 'show', 'search'].includes(sub)) {
        for (const p of packages) {
          if (sub === 'remove' && !p.installed) continue;
          if (p.name.startsWith(lowerToken) || p.summary.toLowerCase().includes(lowerToken)) {
            items.push({
              id: `pkg-${p.name}`,
              label: p.name,
              insertValue: `${p.name} `,
              kind: 'package',
              detail: `${p.version}${p.installed ? ' · installed' : ''} · ${p.summary}`,
            });
          }
        }
        return items.slice(0, 7);
      }
    }

    // 4. git subcommands
    if (cmdName === 'git' && effectiveParts.length === 2) {
      for (const sub of GIT_SUBCOMMANDS) {
        if (sub.cmd.startsWith(lowerToken)) {
          items.push({
            id: `gitsub-${sub.cmd}`,
            label: sub.cmd,
            insertValue: `${sub.cmd} `,
            kind: 'subcommand',
            detail: sub.detail,
          });
        }
      }
      return items.slice(0, 7);
    }

    // 5. Filesystem path suggestions
    for (const p of pathSuggestions) {
      items.push(p);
    }

    return items.slice(0, 7);
  }, [history, input, packages, pathSuggestions, suggestionsDismissed, tokenContext]);

  useEffect(() => {
    setActiveSuggestionIdx(0);
  }, [suggestions.length, input]);

  const applySuggestion = (item: SuggestionItem) => {
    if (item.kind === 'history') {
      setInput(item.insertValue);
      setSuggestionsDismissed(true);
      inputRef.current?.focus();
      return;
    }

    // Replace only the last token in the current segment
    const trailingSpace = /\s$/.test(input);
    let nextInput = '';
    if (trailingSpace) {
      nextInput = `${input}${item.insertValue}`;
    } else {
      const lastSpace = input.lastIndexOf(' ');
      if (lastSpace === -1) {
        nextInput = item.insertValue;
      } else {
        nextInput = `${input.slice(0, lastSpace + 1)}${item.insertValue}`;
      }
    }
    setInput(nextInput);
    inputRef.current?.focus();
  };

  const runCommand = async (rawCommand: string) => {
    const cmd = rawCommand.trim();
    if (!cmd || running) return;

    setInput('');
    setSuggestionsDismissed(false);
    setHistory((prev) => [cmd, ...prev.filter((h) => h !== cmd).slice(0, 99)]);
    setHistoryIdx(-1);
    setRunning(true);

    const promptUser = session.user;
    const promptCwd = session.cwd;

    try {
      const res = await apiFetch<{
        stdout: string;
        stderr: string;
        exitCode: number;
        clear?: boolean;
        session: TerminalSessionState;
      }>('/api/terminal/exec', {
        method: 'POST',
        body: JSON.stringify({ command: cmd, session }),
      });

      onSessionChange(res.session);
      if (res.clear) {
        onClearBlocks();
      } else {
        onAppendBlock({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          promptUser,
          promptCwd,
          command: cmd,
          stdout: res.stdout,
          stderr: res.stderr,
          exitCode: res.exitCode,
          timestamp: new Date().toLocaleTimeString(),
        });
      }
    } catch (err) {
      onAppendBlock({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        promptUser,
        promptCwd,
        command: cmd,
        stdout: '',
        stderr: err instanceof Error ? err.message : 'Terminal request failed',
        exitCode: 1,
        timestamp: new Date().toLocaleTimeString(),
      });
    } finally {
      setRunning(false);
      inputRef.current?.focus();
    }
  };

  const handleToggleRoot = () => {
    if (session.user === 'root') {
      runCommand('exit');
    } else {
      runCommand('su');
    }
  };

  const handleKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setSuggestionsDismissed(true);
      return;
    }

    if (e.key === ' ' && e.ctrlKey) {
      e.preventDefault();
      setSuggestionsDismissed((v) => !v);
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      if (suggestions.length > 0) {
        const chosen = suggestions[activeSuggestionIdx] || suggestions[0];
        applySuggestion(chosen);
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      await runCommand(input);
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (suggestions.length > 0 && input.trim().length > 0 && !suggestionsDismissed && historyIdx === -1) {
        setActiveSuggestionIdx((prev) => (prev - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (history.length === 0) return;
      const nextIdx = Math.min(historyIdx + 1, history.length - 1);
      setHistoryIdx(nextIdx);
      setSuggestionsDismissed(true);
      setInput(history[nextIdx]);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (suggestions.length > 0 && input.trim().length > 0 && !suggestionsDismissed && historyIdx === -1) {
        setActiveSuggestionIdx((prev) => (prev + 1) % suggestions.length);
        return;
      }
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setInput('');
      } else {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        setInput(history[nextIdx]);
      }
      return;
    }
  };

  const formatPromptPath = (cwd: string) => {
    const home = '/data/data/com.droidfs/files/home';
    if (cwd === home) return '~';
    if (cwd.startsWith(`${home}/`)) return `~/${cwd.slice(home.length + 1)}`;
    return cwd;
  };

  return (
    <div className="mx-auto max-w-[1600px] px-4 py-4 pb-20 md:px-6 md:py-5 md:pb-6">
      <div className="relative flex h-[calc(100vh-180px)] min-h-[520px] flex-col rounded-2xl border border-[#1E2944] bg-[#080C18] overflow-hidden shadow-lg shadow-black/40">
        {/* Terminal Header Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2944] bg-[#0F1629] px-4 py-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <TerminalIcon className="h-4 w-4 text-indigo-300 shrink-0" />
            <span className="font-mono text-xs text-slate-200 truncate">
              {session.user}@android:{formatPromptPath(session.cwd)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleRoot}
              className={`flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                session.user === 'root'
                  ? 'border-amber-400/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  : 'border-[#28375A] bg-[#141D35] text-slate-200 hover:bg-[#1B2746]'
              }`}
            >
              <Shield className="h-3.5 w-3.5" />
              {session.user === 'root' ? 'Exit Root (uid=0)' : 'Switch to Root (su)'}
            </button>
            <button
              type="button"
              onClick={onClearBlocks}
              className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#28375A] bg-[#141D35] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#1B2746] hover:text-slate-100 whitespace-nowrap"
            >
              <Eraser className="h-3.5 w-3.5" />
              Clear
            </button>
          </div>
        </div>

        {/* Quick Command Ribbon */}
        <div className="flex items-center gap-2 overflow-x-auto border-b border-[#19233E] bg-[#0B1020] px-4 py-2">
          <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">Quick run:</span>
          {QUICK_COMMANDS.map((cmd) => (
            <button
              key={cmd}
              type="button"
              onClick={() => runCommand(cmd)}
              className="rounded-lg border border-[#1E2944] bg-[#111930] px-2.5 py-1 font-mono text-[11px] text-slate-300 hover:border-indigo-400/40 hover:text-indigo-200 whitespace-nowrap shrink-0"
            >
              {cmd}
            </button>
          ))}
        </div>

        {/* Scrollable Terminal Buffer */}
        <div
          ref={scrollRef}
          onClick={() => inputRef.current?.focus()}
          className="flex-1 overflow-y-auto p-4 font-mono text-[13px] leading-relaxed"
        >
          {blocks.length === 0 ? (
            <div className="text-slate-400 space-y-1.5">
              <p className="text-slate-100 font-medium">
                DroidFS Linux Shell (aarch64 Android 15 / Debian Bookworm)
              </p>
              <p className="text-xs text-slate-400">
                Start typing any command, package name, or file path for live autocomplete suggestions. Press{' '}
                <span className="text-indigo-300">Tab</span> to accept, or type{' '}
                <span className="text-teal-300">help</span> for all commands.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {blocks.map((b) => (
                <div key={b.id} className="space-y-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span
                      className={
                        b.promptUser === 'root' ? 'text-amber-300 font-medium' : 'text-teal-300 font-medium'
                      }
                    >
                      {b.promptUser}@android:{formatPromptPath(b.promptCwd)}
                      {b.promptUser === 'root' ? '#' : '$'}
                    </span>
                    <span className="text-slate-100 break-all">{b.command}</span>
                    {b.exitCode !== 0 && (
                      <span className="ml-auto text-[11px] text-rose-400">exit {b.exitCode}</span>
                    )}
                  </div>
                  {b.stdout && (
                    <pre className="whitespace-pre-wrap break-words text-slate-300">{b.stdout}</pre>
                  )}
                  {b.stderr && (
                    <pre className="whitespace-pre-wrap break-words text-rose-300">{b.stderr}</pre>
                  )}
                </div>
              ))}
            </div>
          )}

          {running && (
            <div className="mt-3 font-mono text-xs text-indigo-300">Executing command...</div>
          )}
        </div>

        {/* Autocomplete Suggestions Drawer above Prompt */}
        {suggestions.length > 0 && (
          <div className="border-t border-[#223055] bg-[#10182E] px-3 py-2">
            <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] text-slate-400">
              <span className="flex items-center gap-1.5">
                <Sparkles className="h-3 w-3 text-indigo-300" />
                Suggestions · Tab to complete
              </span>
              <button
                type="button"
                onClick={() => setSuggestionsDismissed(true)}
                className="text-slate-500 hover:text-slate-300"
              >
                Hide (Esc)
              </button>
            </div>
            <div className="max-h-48 overflow-y-auto divide-y divide-[#1A2544] rounded-xl border border-[#1E2944] bg-[#0B1020]">
              {suggestions.map((item, idx) => {
                const active = idx === activeSuggestionIdx;
                const Icon =
                  item.kind === 'dir'
                    ? Folder
                    : item.kind === 'file'
                      ? FileCode2
                      : item.kind === 'package'
                        ? Package
                        : item.kind === 'history'
                          ? History
                          : TerminalIcon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applySuggestion(item);
                    }}
                    className={`flex w-full min-h-[38px] items-center justify-between gap-3 px-3 py-1.5 text-left transition-colors ${
                      active ? 'bg-indigo-500/20 text-slate-50' : 'text-slate-300 hover:bg-[#141E38]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Icon
                        className={`h-3.5 w-3.5 shrink-0 ${
                          item.kind === 'dir'
                            ? 'text-amber-300'
                            : item.kind === 'package'
                              ? 'text-indigo-300'
                              : item.kind === 'history'
                                ? 'text-teal-300'
                                : 'text-slate-400'
                        }`}
                      />
                      <span className="font-mono text-xs font-medium truncate">{item.label}</span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 truncate max-w-[50%]">
                      {item.detail}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Mobile Shortcut Keys */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-t border-[#1A243F] bg-[#0B1020] px-3 py-1.5 md:hidden">
          {MOBILE_KEYS.map((k) => (
            <button
              key={k.label}
              type="button"
              onClick={() => {
                if ('action' in k && k.action === 'tab') {
                  if (suggestions.length > 0) {
                    applySuggestion(suggestions[activeSuggestionIdx] || suggestions[0]);
                  }
                } else if ('insert' in k) {
                  setSuggestionsDismissed(false);
                  setInput((prev) => `${prev}${k.insert}`);
                  inputRef.current?.focus();
                }
              }}
              className="min-h-[34px] rounded-lg border border-[#253358] bg-[#141D35] px-2.5 font-mono text-xs text-slate-200 whitespace-nowrap shrink-0"
            >
              {k.label}
            </button>
          ))}
        </div>

        {/* Command Input Prompt */}
        <div className="flex items-center gap-2 border-t border-[#1E2944] bg-[#0F1629] px-4 py-3">
          <span
            className={`font-mono text-xs font-semibold whitespace-nowrap ${
              session.user === 'root' ? 'text-amber-300' : 'text-teal-300'
            }`}
          >
            {session.user}@android:{formatPromptPath(session.cwd)}
            {session.user === 'root' ? '#' : '$'}
          </span>
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setHistoryIdx(-1);
              setSuggestionsDismissed(false);
            }}
            onKeyDown={handleKeyDown}
            disabled={running}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Type a command, package, or path (Tab to autocomplete)..."
            className="h-9 flex-1 bg-transparent font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none"
          />
          {history.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const nextIdx = Math.min(historyIdx + 1, history.length - 1);
                setHistoryIdx(nextIdx);
                setSuggestionsDismissed(true);
                setInput(history[nextIdx]);
                inputRef.current?.focus();
              }}
              title="Previous command"
              className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl border border-[#263458] text-slate-400 hover:bg-[#17213E] hover:text-slate-100"
            >
              <ChevronUp className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => runCommand(input)}
            disabled={running || !input.trim()}
            className="min-h-[38px] rounded-xl bg-indigo-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-40 whitespace-nowrap"
          >
            Run
          </button>
        </div>
      </div>
    </div>
  );
}
