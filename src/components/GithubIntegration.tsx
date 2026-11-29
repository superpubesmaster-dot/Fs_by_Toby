import { ExternalLink, FolderGit2, GitBranch, Plus, RefreshCw, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api';
import type { FileEntry, GithubRepo, GithubUser } from '../types';

interface GithubIntegrationProps {
  user: GithubUser | null;
  onOpenConnectModal: () => void;
  onOpenInExplorer: (path: string) => void;
  onOpenInTerminal: (path: string) => void;
}

export function GithubIntegration({
  user,
  onOpenConnectModal,
  onOpenInExplorer,
  onOpenInTerminal,
}: GithubIntegrationProps) {
  const [repos, setRepos] = useState<GithubRepo[]>([]);
  const [localRepos, setLocalRepos] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [cloningUrl, setCloningUrl] = useState<string | null>(null);
  const [quickCloneUrl, setQuickCloneUrl] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newRepoName, setNewRepoName] = useState('');
  const [newRepoDesc, setNewRepoDesc] = useState('');
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadLocalRepos = useCallback(async () => {
    try {
      const res = await apiFetch<{ entries: FileEntry[] }>(
        `/api/fs/list?path=${encodeURIComponent('/data/data/com.droidfs/files/home/repos')}&hidden=false`
      );
      setLocalRepos(res.entries.filter((e) => e.type === 'dir'));
    } catch {
      setLocalRepos([]);
    }
  }, []);

  const loadRemoteRepos = useCallback(async () => {
    if (!user) {
      setRepos([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ repos: GithubRepo[] }>('/api/github/repos');
      setRepos(res.repos);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load GitHub repositories');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadLocalRepos();
    loadRemoteRepos();
  }, [loadLocalRepos, loadRemoteRepos]);

  const handleClone = async (cloneUrl: string, folderName?: string) => {
    setCloningUrl(cloneUrl);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ virtualPath: string; output: string }>('/api/github/clone', {
        method: 'POST',
        body: JSON.stringify({ cloneUrl, folderName }),
      });
      setNotice(`Cloned repository to ${res.virtualPath}`);
      setQuickCloneUrl('');
      await loadLocalRepos();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Clone failed');
    } finally {
      setCloningUrl(null);
    }
  };

  const handleCreateRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRepoName.trim()) return;
    setCreating(true);
    setError(null);
    try {
      await apiFetch('/api/github/repos', {
        method: 'POST',
        body: JSON.stringify({
          name: newRepoName.trim(),
          description: newRepoDesc.trim(),
          isPrivate: newRepoPrivate,
        }),
      });
      setNewRepoName('');
      setNewRepoDesc('');
      setShowCreateForm(false);
      setNotice('Created repository on GitHub.');
      await loadRemoteRepos();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create repository');
    } finally {
      setCreating(false);
    }
  };

  const filteredRepos = repos.filter(
    (r) =>
      r.name.toLowerCase().includes(search.trim().toLowerCase()) ||
      (r.description || '').toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div className="mx-auto max-w-[1600px] px-4 py-4 pb-20 md:px-6 md:py-5 md:pb-6 space-y-6">
      {/* Public / Direct Clone Bar */}
      <div className="rounded-2xl border border-[#1E2944] bg-[#0F1629] p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-slate-50">
              GitHub Repositories &amp; Version Control
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Clone repositories directly into <code className="text-slate-300">~/repos</code>, commit edits from the file explorer, or deploy scripts.
            </p>
          </div>
          {user && (
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              New Repository
            </button>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (quickCloneUrl.trim()) handleClone(quickCloneUrl.trim());
          }}
          className="mt-4 flex flex-col gap-2 sm:flex-row"
        >
          <input
            type="url"
            value={quickCloneUrl}
            onChange={(e) => setQuickCloneUrl(e.target.value)}
            placeholder="https://github.com/owner/repository.git"
            className="h-11 flex-1 rounded-xl border border-[#243254] bg-[#090E1A] px-3.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!quickCloneUrl.trim() || cloningUrl !== null}
            className="min-h-[44px] rounded-xl border border-[#28375A] bg-[#16203B] px-4 py-2 text-xs font-medium text-slate-100 hover:bg-[#1E2B4E] disabled:opacity-40 whitespace-nowrap"
          >
            {cloningUrl === quickCloneUrl ? 'Cloning...' : 'Clone URL to ~/repos'}
          </button>
        </form>

        {showCreateForm && user && (
          <form onSubmit={handleCreateRepo} className="mt-4 space-y-3 border-t border-[#1E2944] pt-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                required
                value={newRepoName}
                onChange={(e) => setNewRepoName(e.target.value)}
                placeholder="Repository name (e.g. android-scripts)"
                className="h-10 rounded-xl border border-[#243254] bg-[#090E1A] px-3 font-mono text-xs text-slate-100 focus:border-indigo-400 focus:outline-none"
              />
              <input
                type="text"
                value={newRepoDesc}
                onChange={(e) => setNewRepoDesc(e.target.value)}
                placeholder="Description (optional)"
                className="h-10 rounded-xl border border-[#243254] bg-[#090E1A] px-3 text-xs text-slate-100 focus:border-indigo-400 focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={newRepoPrivate}
                  onChange={(e) => setNewRepoPrivate(e.target.checked)}
                  className="h-4 w-4 rounded border-[#28375A] bg-[#090E1A] accent-indigo-500"
                />
                Private repository
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="min-h-[36px] rounded-xl border border-[#28375A] px-3 py-1.5 text-xs text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="min-h-[36px] rounded-xl bg-indigo-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
                >
                  {creating ? 'Creating...' : 'Create on GitHub'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {notice && (
        <div className="rounded-xl border border-teal-500/30 bg-teal-950/30 px-4 py-3 text-xs text-teal-200">
          {notice}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/30 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Local Cloned Workspaces */}
      <div className="rounded-2xl border border-[#1E2944] bg-[#0F1629]">
        <div className="flex items-center justify-between border-b border-[#1E2944] px-5 py-3.5">
          <h2 className="font-display text-sm font-semibold text-slate-200">
            Local Sandboxed Repositories (~/repos)
          </h2>
          <span className="font-mono text-xs text-slate-500">{localRepos.length} cloned</span>
        </div>
        {localRepos.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-400">
            No repositories cloned locally yet. Clone a repository below or paste any GitHub HTTPS URL above.
          </div>
        ) : (
          <div className="divide-y divide-[#1A243F]">
            {localRepos.map((dir) => (
              <div
                key={dir.path}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FolderGit2 className="h-4 w-4 text-indigo-300 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-mono text-sm font-medium text-slate-100 truncate">{dir.name}</p>
                    <p className="font-mono text-[11px] text-slate-500 truncate">{dir.path}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenInExplorer(dir.path)}
                    className="min-h-[36px] rounded-xl border border-[#28375A] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#17213E]"
                  >
                    Open Explorer
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenInTerminal(dir.path)}
                    className="min-h-[36px] rounded-xl border border-[#28375A] px-3 py-1.5 text-xs font-medium text-teal-300 hover:bg-[#17213E]"
                  >
                    Open Shell
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Authenticated GitHub Account Repositories */}
      {!user ? (
        <div className="rounded-2xl border border-[#1E2944] bg-[#0F1629] px-6 py-12 text-center">
          <GitBranch className="mx-auto h-7 w-7 text-slate-500" />
          <h2 className="mt-3 font-display text-base font-semibold text-slate-200">
            Connect GitHub to Browse Your Repositories
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-400 leading-relaxed">
            Sign in via GitHub OAuth or Personal Access Token to view private repositories, push commits from the file manager, and deploy scripts directly as Gists.
          </p>
          <button
            type="button"
            onClick={onOpenConnectModal}
            className="mt-5 min-h-[42px] rounded-xl bg-indigo-500 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
          >
            Connect GitHub Account
          </button>
        </div>
      ) : (
        <div className="rounded-2xl border border-[#1E2944] bg-[#0F1629]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2944] px-5 py-3.5">
            <h2 className="font-display text-sm font-semibold text-slate-200">
              @{user.login} Repositories
            </h2>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter repos..."
                  className="h-9 w-48 rounded-xl border border-[#1E2944] bg-[#090E1A] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-400 focus:outline-none sm:w-64"
                />
              </div>
              <button
                type="button"
                onClick={loadRemoteRepos}
                aria-label="Refresh repositories"
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl border border-[#1E2944] bg-[#090E1A] text-slate-300 hover:text-slate-100"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <div className="divide-y divide-[#1A243F]">
            {loading && repos.length === 0 ? (
              <div className="space-y-2 p-4">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-14 animate-pulse rounded-xl bg-[#16203B]" />
                ))}
              </div>
            ) : filteredRepos.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-slate-400">
                No repositories found matching your filter.
              </div>
            ) : (
              filteredRepos.map((repo) => (
                <div
                  key={repo.id}
                  className="flex flex-col justify-between gap-3 px-5 py-3.5 sm:flex-row sm:items-center hover:bg-[#151F38]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-100">
                        {repo.full_name}
                      </span>
                      <span className="font-mono text-xs text-slate-500">
                        {repo.private ? 'Private' : 'Public'} · {repo.default_branch}
                        {repo.language ? ` · ${repo.language}` : ''} · {repo.stargazers_count} stars
                      </span>
                    </div>
                    {repo.description && (
                      <p className="mt-1 text-xs text-slate-400 truncate">{repo.description}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={repo.html_url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex min-h-[36px] items-center gap-1 rounded-xl border border-[#28375A] px-3 py-1.5 text-xs text-slate-300 hover:bg-[#17213E]"
                    >
                      GitHub
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => handleClone(repo.clone_url, repo.name)}
                      disabled={cloningUrl === repo.clone_url}
                      className="min-h-[36px] rounded-xl border border-indigo-400/40 bg-indigo-500/15 px-3.5 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-50 whitespace-nowrap"
                    >
                      {cloningUrl === repo.clone_url ? 'Cloning...' : 'Clone'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
