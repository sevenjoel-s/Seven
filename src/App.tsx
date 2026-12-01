import React, { useEffect, useState } from 'react';
import { LogOut } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { DirectCallProvider } from './context/DirectCallContext';
import { ThemeProvider } from './context/ThemeContext';
import { WebSocketProvider } from './context/WebSocketContext';
import { IncomingCallOverlay } from './components/calls/IncomingCallOverlay';
import { ErrorBoundary } from './components/shared/ErrorBoundary';
import { OfflineIndicator } from './components/shared/PWAComponents';
import { PortalGateway } from './components/auth/PortalGateway';
import { DownloadCenter } from './components/downloads/DownloadCenter';
import { EmployeeWorkspace } from './components/employee/EmployeeWorkspace';
import { CustomerPortal } from './components/customer/CustomerPortal';
import { MeetingsHub } from './components/meetings/MeetingsHub';
import { Meeting } from './types/domain';

function hasEmailActionQuery(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return Boolean(params.get('verifyEmailToken') || params.get('resetToken') || params.get('unsubscribe'));
}

function isDownloadRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return window.location.pathname === '/download' || params.get('page') === 'download';
}

const AppRouter: React.FC = () => {
  const { firebaseUser, profile, authReady, logout } = useAuth();
  const [guestJoinCode, setGuestJoinCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('meeting');
  });
  const [downloadRouteActive, setDownloadRouteActive] = useState<boolean>(() => isDownloadRoute());
  const [emailActionActive, setEmailActionActive] = useState<boolean>(() => hasEmailActionQuery());
  const [guestMeeting, setGuestMeeting] = useState<Meeting | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('meeting');
    if (code) setGuestJoinCode(code);
    const handlePop = () => {
      setDownloadRouteActive(isDownloadRoute());
      setEmailActionActive(hasEmailActionQuery());
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  if (downloadRouteActive) {
    return (
      <DownloadCenter
        onBackToSignIn={() => {
          setDownloadRouteActive(false);
          window.history.replaceState({}, '', '/');
        }}
      />
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[#F5F8FC] dark:bg-slate-950 text-[#293858] dark:text-slate-300 text-sm">
        <img
          src="/assets/aistudio/seven_sunday_app_icon_crcle-removebg-preview_d14ccd7b.png"
          alt="7Sunday Meet"
          referrerPolicy="no-referrer"
          className="w-12 h-12 rounded-full object-contain animate-pulse"
        />
        <span className="font-medium">Initializing 7Sunday Meet workspace...</span>
      </div>
    );
  }

  if (emailActionActive || !firebaseUser || !profile || !firebaseUser.emailVerified || profile.status !== 'active') {
    return (
      <PortalGateway
        onGuestJoinCode={(code) => {
          setGuestJoinCode(code);
        }}
        onOpenDownloads={() => {
          setDownloadRouteActive(true);
          window.history.pushState({}, '', '/download');
        }}
        onClearEmailAction={() => {
          setEmailActionActive(false);
          window.history.replaceState({}, '', '/');
        }}
      />
    );
  }

  // Strictly separated Customer Portal
  if (profile.accountType === 'customer') {
    return <CustomerPortal />;
  }

  // External Guest Meeting Room only
  if (profile.accountType === 'external_guest') {
    return (
      <div className="min-h-screen bg-[#F5F8FC] dark:bg-slate-950 text-[#293858] dark:text-slate-100 p-4 sm:p-6">
        <div className="max-w-6xl mx-auto space-y-6">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-2.5">
              <img
                src="/assets/aistudio/seven_sunday_app_icon_crcle-removebg-preview_d14ccd7b.png"
                alt="7Sunday Meet"
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-contain"
              />
              <span className="font-display font-bold text-lg text-[#082B59] dark:text-white">
                7Sunday Meet · External Guest Session
              </span>
            </div>
            <button
              type="button"
              onClick={logout}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1178B9] hover:bg-[#0D6096] text-white text-xs font-medium whitespace-nowrap shrink-0"
            >
              <LogOut className="w-4 h-4" />
              <span>Log Out</span>
            </button>
          </div>
          <MeetingsHub
            employees={[]}
            departments={[]}
            activeMeeting={guestMeeting}
            setActiveMeeting={setGuestMeeting}
            initialJoinCode={guestJoinCode}
          />
        </div>
      </div>
    );
  }

  // Internal Employee & Admin Workspace
  return <EmployeeWorkspace initialJoinCode={guestJoinCode} />;
};

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <WebSocketProvider>
            <DirectCallProvider>
              <AppRouter />
              <IncomingCallOverlay />
              <OfflineIndicator />
            </DirectCallProvider>
          </WebSocketProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
