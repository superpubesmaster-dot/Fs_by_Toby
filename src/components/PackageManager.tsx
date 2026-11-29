import { Download, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api';
import type { RepoPackage } from '../types';

const CATEGORIES = ['All', 'Languages', 'Build Tools', 'VCS & Network', 'Editors & CLI', 'Media & DB'] as const;

export function PackageManager() {
  const [packages, setPackages] = useState<RepoPackage[]>([]);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All');
  const [onlyInstalled, setOnlyInstalled] = useState(false);
  const [busyPkg, setBusyPkg] = useState<string | null>(null);
  const [updatingRepo, setUpdatingRepo] = useState(false);
  const [cliLog, setCliLog] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPackages = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ lastUpdated: string; packages: RepoPackage[] }>('/api/packages');
      setPackages(res.packages);
      setLastUpdated(res.lastUpdated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch package index');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPackages();
  }, [loadPackages]);

  const handleUpdateIndex = async () => {
    setUpdatingRepo(true);
    setError(null);
    try {
      const res = await apiFetch<{ output: string; lastUpdated: string }>('/api/packages/update', {
        method: 'POST',
      });
      setLastUpdated(res.lastUpdated);
      setCliLog(res.output);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Repository update failed');
    } finally {
      setUpdatingRepo(false);
    }
  };

  const handleInstall = async (name: string) => {
    setBusyPkg(name);
    setError(null);
    try {
      const res = await apiFetch<{ ok: boolean; output: string }>('/api/packages/install', {
        method: 'POST',
        body: JSON.stringify({ names: [name] }),
      });
      setCliLog(res.output);
      await loadPackages();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to install ${name}`);
    } finally {
      setBusyPkg(null);
    }
  };

  const handleRemove = async (name: string) => {
    setBusyPkg(name);
    setError(null);
    try {
      const res = await apiFetch<{ ok: boolean; output: string }>('/api/packages/remove', {
        method: 'POST',
        body: JSON.stringify({ names: [name] }),
      });
      setCliLog(res.output);
      await loadPackages();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to remove ${name}`);
    } finally {
      setBusyPkg(null);
    }
  };

  const filtered = packages.filter((p) => {
    if (onlyInstalled && !p.installed) return false;
    if (category !== 'All' && p.category !== category) return false;
    const q = search.trim().toLowerCase();
    if (q && !p.name.toLowerCase().includes(q) && !p.summary.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  const installedCount = packages.filter((p) => p.installed).length;

  return (
    <div className="mx-auto max-w-[1600px] px-4 py-4 pb-20 md:px-6 md:py-5 md:pb-6 space-y-5">
      {/* Header & Repository Sync */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#1E2944] bg-[#0F1629] p-5 shadow-sm">
        <div>
          <h1 className="font-display text-xl font-semibold text-slate-50">
            Linux &amp; Termux Repositories
          </h1>
          <p className="mt-1 font-mono text-xs text-slate-400">
            {installedCount} of {packages.length} packages installed · Last indexed{' '}
            {lastUpdated ? new Date(lastUpdated).toLocaleTimeString() : 'just now'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleUpdateIndex}
          disabled={updatingRepo}
          className="flex min-h-[42px] items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50 whitespace-nowrap"
        >
          <RefreshCw className={`h-4 w-4 ${updatingRepo ? 'animate-spin' : ''}`} />
          {updatingRepo ? 'Updating Index...' : 'apt update'}
        </button>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#1E2944] bg-[#0F1629] p-1">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                category === cat
                  ? 'bg-[#1D2847] text-indigo-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex flex-1 items-center gap-2 sm:max-w-md">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search apt / pkg catalog..."
              className="h-10 w-full rounded-xl border border-[#1E2944] bg-[#0F1629] pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setOnlyInstalled((v) => !v)}
            className={`min-h-[40px] rounded-xl border px-3.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
              onlyInstalled
                ? 'border-indigo-400/50 bg-indigo-500/15 text-indigo-200'
                : 'border-[#1E2944] bg-[#0F1629] text-slate-300 hover:border-[#2C3B63]'
            }`}
          >
            Installed ({installedCount})
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-950/30 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {cliLog && (
        <div className="rounded-2xl border border-[#1E2944] bg-[#080C18] p-4">
          <div className="flex items-center justify-between border-b border-[#1E2944] pb-2">
            <span className="font-mono text-xs text-slate-400">Package Manager Output</span>
            <button
              type="button"
              onClick={() => setCliLog(null)}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Dismiss
            </button>
          </div>
          <pre className="mt-2 max-h-44 overflow-auto font-mono text-xs text-slate-300 whitespace-pre-wrap">
            {cliLog}
          </pre>
        </div>
      )}

      {/* Package Catalog Table */}
      <div className="overflow-hidden rounded-2xl border border-[#1E2944] bg-[#0F1629]">
        <div className="divide-y divide-[#1A243F]">
          {loading ? (
            <div className="space-y-2 p-4">
              {[1, 2, 3, 4, 5].map((n) => (
                <div key={n} className="h-14 animate-pulse rounded-xl bg-[#16203B]" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-slate-400">
              No packages match your current filter.
            </div>
          ) : (
            filtered.map((pkg) => (
              <div
                key={pkg.name}
                className="flex flex-col justify-between gap-3 px-5 py-3.5 sm:flex-row sm:items-center hover:bg-[#151F38] transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-mono text-sm font-semibold text-slate-100">{pkg.name}</span>
                    <span className="font-mono text-xs text-slate-500">
                      {pkg.version} · {pkg.category} · {(pkg.sizeKb / 1024).toFixed(1)} MB
                      {pkg.nativeRuntime ? ' · Native host runtime' : ''}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">{pkg.summary}</p>
                  {pkg.dependencies.length > 0 && (
                    <p className="mt-1 font-mono text-[11px] text-slate-500">
                      Depends: {pkg.dependencies.join(', ')}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {pkg.installed ? (
                    <>
                      <span className="font-mono text-xs text-teal-300">Installed</span>
                      <button
                        type="button"
                        onClick={() => handleRemove(pkg.name)}
                        disabled={busyPkg === pkg.name || pkg.name === 'bash' || pkg.name === 'coreutils'}
                        className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#28375A] px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-rose-500/40 hover:bg-rose-950/30 hover:text-rose-300 disabled:opacity-40 whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {busyPkg === pkg.name ? 'Removing...' : 'Remove'}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleInstall(pkg.name)}
                      disabled={busyPkg === pkg.name}
                      className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-indigo-400/40 bg-indigo-500/15 px-3.5 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {busyPkg === pkg.name ? 'Installing...' : 'Install'}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
