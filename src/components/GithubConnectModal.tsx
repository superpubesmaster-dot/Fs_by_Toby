import { Check, Copy, ExternalLink, KeyRound, LogOut, X } from 'lucide-react';
import { useState } from 'react';
import { apiFetch, setMemorySessionToken } from '../api';
import type { GithubUser } from '../types';

interface GithubConnectModalProps {
  open: boolean;
  onClose: () => void;
  user: GithubUser | null;
  oauthConfigured: boolean;
  callbackUrl: string;
  onConnected: (user: GithubUser) => void;
  onDisconnected: () => void;
}

export function GithubConnectModal({
  open,
  onClose,
  user,
  oauthConfigured,
  callbackUrl,
  onConnected,
  onDisconnected,
}: GithubConnectModalProps) {
  const [pat, setPat] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleOAuthPopup = async () => {
    setError(null);
    setLoading(true);
    try {
      const { url } = await apiFetch<{ url: string }>('/api/auth/github/url');
      const popup = window.open(url, 'oauth_popup', 'width=600,height=700');
      if (!popup) {
        setError('Popup was blocked by your browser. Please allow popups for this preview.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start GitHub OAuth');
    } finally {
      setLoading(false);
    }
  };

  const handlePatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pat.trim()) return;
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ connected: boolean; user: GithubUser; sessionToken: string }>(
        '/api/auth/github/pat',
        {
          method: 'POST',
          body: JSON.stringify({ token: pat.trim() }),
        }
      );
      setMemorySessionToken(res.sessionToken);
      setPat('');
      onConnected(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Token verification failed');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    setLoading(true);
    try {
      await apiFetch('/api/auth/github/logout', { method: 'POST' });
      setMemorySessionToken(null);
      onDisconnected();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disconnect');
    } finally {
      setLoading(false);
    }
  };

  const copyCallback = () => {
    navigator.clipboard.writeText(callbackUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#03050B]/80 p-0 backdrop-blur-md sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="github-modal-title"
    >
      <div className="w-full max-w-lg rounded-t-3xl border border-[#243254] bg-[#0F1629] p-6 shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-[#1E2944] pb-4">
          <h2 id="github-modal-title" className="font-display text-lg font-semibold text-slate-50">
            GitHub Repository Connection
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-400 hover:bg-[#19233E] hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {user ? (
          <div className="mt-5 space-y-5">
            <div className="flex items-center gap-4 rounded-2xl border border-[#1E2944] bg-[#090E1A] p-4">
              <img
                src={user.avatar_url}
                alt={user.login}
                referrerPolicy="no-referrer"
                className="h-12 w-12 rounded-full border border-[#2B3B61] object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="font-display text-base font-semibold text-slate-100 truncate">
                  {user.name || user.login}
                </p>
                <p className="font-mono text-xs text-slate-400 truncate">
                  @{user.login} · {user.public_repos} public repos
                </p>
              </div>
              <a
                href={user.html_url}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#28375A] bg-[#141D35] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#1B2746] whitespace-nowrap"
              >
                Profile
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            <p className="text-sm text-slate-400 leading-relaxed">
              Your GitHub session is held in server memory. You can clone repositories, commit and push changes directly from the file system, and deploy scripts as GitHub Gists.
            </p>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] rounded-xl border border-[#28375A] px-4 py-2 text-sm font-medium text-slate-300 hover:bg-[#18223D]"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loading}
                className="flex min-h-[40px] items-center gap-2 rounded-xl bg-rose-600/90 px-4 py-2 text-sm font-medium text-white hover:bg-rose-500 disabled:opacity-50"
              >
                <LogOut className="h-4 w-4" />
                Disconnect
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-6">
            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
                {error}
              </div>
            )}

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-200">GitHub OAuth Sign-In</h3>
                <span className="font-mono text-xs text-slate-400">
                  {oauthConfigured ? 'Configured' : 'Requires Client ID & Secret'}
                </span>
              </div>
              <button
                type="button"
                onClick={handleOAuthPopup}
                disabled={loading || !oauthConfigured}
                className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-400 disabled:cursor-not-allowed disabled:bg-[#172038] disabled:text-slate-500"
              >
                Continue with GitHub OAuth
              </button>
              <div className="rounded-xl border border-[#1E2944] bg-[#090E1A] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-400">OAuth Callback URL</span>
                  <button
                    type="button"
                    onClick={copyCallback}
                    className="flex items-center gap-1 text-xs text-indigo-300 hover:text-indigo-200"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="mt-1 font-mono text-xs text-slate-300 break-all">{callbackUrl}</p>
              </div>
            </div>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-[#1E2944]" />
              <span className="mx-3 text-xs text-slate-500">or connect immediately with token</span>
              <div className="flex-grow border-t border-[#1E2944]" />
            </div>

            <form onSubmit={handlePatSubmit} className="space-y-3">
              <label htmlFor="github-pat-input" className="block text-sm font-semibold text-slate-200">
                Personal Access Token (PAT)
              </label>
              <p className="text-xs text-slate-400 leading-relaxed">
                Paste a GitHub token with <code className="text-slate-300">repo</code> and{' '}
                <code className="text-slate-300">gist</code> scopes. Stored only in active server memory.
              </p>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    id="github-pat-input"
                    type="password"
                    value={pat}
                    onChange={(e) => setPat(e.target.value)}
                    placeholder="ghp_... or github_pat_..."
                    className="h-11 w-full rounded-xl border border-[#243254] bg-[#090E1A] pl-9 pr-3 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-indigo-400 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading || !pat.trim()}
                  className="min-h-[44px] rounded-xl border border-[#28375A] bg-[#16203B] px-4 py-2 text-sm font-medium text-slate-100 hover:bg-[#1E2B4E] disabled:opacity-50 whitespace-nowrap"
                >
                  {loading ? 'Verifying...' : 'Connect'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
