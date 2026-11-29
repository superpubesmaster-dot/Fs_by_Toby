import { useCallback, useEffect, useState } from 'react';
import { apiFetch, setMemorySessionToken } from './api';
import { FileExplorer } from './components/FileExplorer';
import { GithubConnectModal } from './components/GithubConnectModal';
import { GithubIntegration } from './components/GithubIntegration';
import { LinuxTerminal } from './components/LinuxTerminal';
import { PackageManager } from './components/PackageManager';
import { TopBar } from './components/TopBar';
import type { GithubUser, TerminalBlock, TerminalSessionState, WorkspaceTab } from './types';

const HOME_PATH = '/data/data/com.droidfs/files/home';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('explorer');
  const [explorerPath, setExplorerPath] = useState<string>(HOME_PATH);
  const [terminalSession, setTerminalSession] = useState<TerminalSessionState>({
    cwd: HOME_PATH,
    user: 'u0_a241',
    env: {
      HOME: HOME_PATH,
      PATH: '/usr/local/bin:/usr/bin:/bin',
    },
  });
  const [terminalBlocks, setTerminalBlocks] = useState<TerminalBlock[]>([]);

  const [githubUser, setGithubUser] = useState<GithubUser | null>(null);
  const [oauthConfigured, setOauthConfigured] = useState(false);
  const [callbackUrl, setCallbackUrl] = useState('');
  const [connectModalOpen, setConnectModalOpen] = useState(false);

  const refreshGithubStatus = useCallback(async () => {
    try {
      const res = await apiFetch<{
        connected: boolean;
        user: GithubUser | null;
        oauthConfigured: boolean;
        callbackUrl: string;
      }>('/api/auth/github/status');
      setGithubUser(res.connected ? res.user : null);
      setOauthConfigured(res.oauthConfigured);
      setCallbackUrl(res.callbackUrl);
    } catch {
      // ignore initial status fetch error
    }
  }, []);

  useEffect(() => {
    refreshGithubStatus();
  }, [refreshGithubStatus]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin;
      if (!origin.endsWith('.run.app') && !origin.includes('localhost')) {
        return;
      }
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        if (typeof event.data.sessionToken === 'string') {
          setMemorySessionToken(event.data.sessionToken);
        }
        refreshGithubStatus();
        setConnectModalOpen(false);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [refreshGithubStatus]);

  const handleOpenInTerminal = (targetPath: string) => {
    setTerminalSession((prev) => ({ ...prev, cwd: targetPath }));
    setActiveTab('terminal');
  };

  const handleOpenInExplorer = (targetPath: string) => {
    setExplorerPath(targetPath);
    setActiveTab('explorer');
  };

  return (
    <div className="min-h-screen bg-[#060913] text-slate-100">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        githubUser={githubUser}
        onOpenConnectModal={() => setConnectModalOpen(true)}
      />

      <main>
        {activeTab === 'explorer' && (
          <FileExplorer
            currentPath={explorerPath}
            onChangePath={setExplorerPath}
            onOpenInTerminal={handleOpenInTerminal}
            githubUser={githubUser}
            onRequireGithub={() => setConnectModalOpen(true)}
          />
        )}

        {activeTab === 'terminal' && (
          <LinuxTerminal
            session={terminalSession}
            onSessionChange={setTerminalSession}
            blocks={terminalBlocks}
            onAppendBlock={(block) => setTerminalBlocks((prev) => [...prev, block])}
            onClearBlocks={() => setTerminalBlocks([])}
          />
        )}

        {activeTab === 'packages' && <PackageManager />}

        {activeTab === 'github' && (
          <GithubIntegration
            user={githubUser}
            onOpenConnectModal={() => setConnectModalOpen(true)}
            onOpenInExplorer={handleOpenInExplorer}
            onOpenInTerminal={handleOpenInTerminal}
          />
        )}
      </main>

      <GithubConnectModal
        open={connectModalOpen}
        onClose={() => setConnectModalOpen(false)}
        user={githubUser}
        oauthConfigured={oauthConfigured}
        callbackUrl={callbackUrl}
        onConnected={(user) => {
          setGithubUser(user);
          refreshGithubStatus();
        }}
        onDisconnected={() => {
          setGithubUser(null);
          refreshGithubStatus();
        }}
      />
    </div>
  );
}
