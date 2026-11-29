import { FolderOpen, GitBranch, Package, Terminal } from 'lucide-react';
import type { GithubUser, WorkspaceTab } from '../types';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  githubUser: GithubUser | null;
  onOpenConnectModal: () => void;
}

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'explorer', label: 'Explorer' },
  { id: 'terminal', label: 'Terminal' },
  { id: 'packages', label: 'Packages' },
  { id: 'github', label: 'GitHub' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  githubUser,
  onOpenConnectModal,
}: TopBarProps) {
  return (
    <>
      <header className="sticky top-0 z-30 h-13 md:h-14 border-b border-[#1E2944] bg-[#0B1020]/90 backdrop-blur-xl">
        <div className="mx-auto flex h-full max-w-[1600px] items-center justify-between gap-8 px-4 md:px-6">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => onSelectTab('explorer')}
            className="font-display text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded-lg"
          >
            DroidFS
          </button>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav aria-label="Workspace navigation" className="hidden md:flex items-center gap-7">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`relative py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded ${
                    active ? 'text-indigo-300' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-[15px] h-0.5 rounded-full bg-indigo-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onOpenConnectModal}
              className={`min-h-[40px] px-4 py-2 text-xs font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                githubUser
                  ? 'border border-[#273558] bg-[#131B31] text-slate-100 hover:bg-[#1A2440]'
                  : 'bg-indigo-500 text-white hover:bg-indigo-400 font-semibold shadow-sm shadow-indigo-950/60'
              }`}
            >
              {githubUser ? `@${githubUser.login}` : 'Connect GitHub'}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile bottom thumb navigation bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-14 grid-cols-4 border-t border-[#1E2944] bg-[#0B1020]/95 backdrop-blur-xl md:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          const Icon =
            item.id === 'explorer'
              ? FolderOpen
              : item.id === 'terminal'
                ? Terminal
                : item.id === 'packages'
                  ? Package
                  : GitBranch;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 transition-colors ${
                active ? 'text-indigo-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="text-[11px] font-medium whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
