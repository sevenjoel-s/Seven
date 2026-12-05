import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileText,
  Handshake,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MessageSquare,
  Moon,
  Phone,
  RefreshCw,
  Shield,
  ShoppingBag,
  ShoppingCart,
  Sun,
  Truck,
  UserCheck,
  Video,
  Zap,
} from 'lucide-react';
import { PortalIntent, useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { PWAInstallButton } from '../shared/PWAComponents';

interface PortalGatewayProps {
  onGuestJoinCode: (code: string, passcode: string) => void;
  onOpenDownloads?: () => void;
  onClearEmailAction?: () => void;
}

const PORTAL_CAPABILITY_HIGHLIGHTS = [
  { label: 'Product Catalog', Icon: ShoppingCart },
  { label: 'Audio Call', Icon: Phone },
  { label: 'Video Call', Icon: Video },
  { label: 'Chat & Message', Icon: MessageSquare },
  { label: 'Send Message', Icon: Mail },
  { label: 'Place Order', Icon: ShoppingBag },
  { label: 'Video Message', Icon: Video },
  { label: 'Track Order', Icon: FileText },
] as const;

export const PortalGateway: React.FC<PortalGatewayProps> = ({
  onGuestJoinCode,
  onOpenDownloads,
  onClearEmailAction,
}) => {
  const {
    firebaseUser,
    profile,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    resendVerificationEmail,
    requestPasswordReset,
    logout,
    authError,
    clearAuthError,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [activePortal, setActivePortal] = useState<PortalIntent>('customer');
  const [authMode, setAuthMode] = useState<'signin' | 'register' | 'reset'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [meetingCode, setMeetingCode] = useState('');
  const [meetingPasscode, setMeetingPasscode] = useState('');
  const [busy, setBusy] = useState(false);
  const [checkingVerify, setCheckingVerify] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  const [emailActionResult, setEmailActionResult] = useState<{
    kind: 'verify' | 'reset' | 'unsubscribe';
    ok: boolean;
    title: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const verifyToken = params.get('verifyEmailToken');
    const resetToken = params.get('resetToken');
    const unsubEmail = params.get('unsubscribe');

    if (verifyToken) {
      fetch('/api/email/verification/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: verifyToken }),
      })
        .then((r) => r.json())
        .then((data) => {
          setEmailActionResult({
            kind: 'verify',
            ok: Boolean(data.verified),
            title: data.verified ? 'Email Address Verified' : 'Verification Link Invalid or Expired',
            message: data.message || 'Verification processed.',
          });
        })
        .catch(() => {
          setEmailActionResult({
            kind: 'verify',
            ok: false,
            title: 'Verification Error',
            message: 'Could not reach verification server. Please try again.',
          });
        });
    } else if (resetToken) {
      fetch('/api/email/password-reset/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken }),
      })
        .then((r) => r.json())
        .then((data) => {
          setEmailActionResult({
            kind: 'reset',
            ok: Boolean(data.valid),
            title: data.valid ? 'Password Reset Token Verified' : 'Reset Link Expired or Used',
            message: data.valid
              ? `Reset authorized for ${data.email}. Follow the Firebase reset link in your inbox or sign in with your updated password.`
              : data.message || 'Reset token invalid.',
          });
        })
        .catch(() => {});
    } else if (unsubEmail) {
      fetch('/api/email/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: unsubEmail }),
      })
        .then((r) => r.json())
        .then((data) => {
          setEmailActionResult({
            kind: 'unsubscribe',
            ok: Boolean(data.unsubscribed),
            title: 'Email Preferences Updated',
            message: data.unsubscribed
              ? `${unsubEmail} has been unsubscribed from 7Sunday Ethiopia promotional emails.`
              : 'Unable to update email preferences.',
          });
        })
        .catch(() => {});
    }
  }, []);

  const handlePortalSwitch = (intent: PortalIntent) => {
    setActivePortal(intent);
    setAuthMode('signin');
    setNotice(null);
    clearAuthError();
  };

  const handleGoogle = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await signInWithGoogle(activePortal);
    } catch {
      // handled by context
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      if (authMode === 'reset') {
        await requestPasswordReset(email);
        setNotice('If an account exists for that email address, a password reset link has been sent.');
      } else if (authMode === 'register') {
        await registerWithEmail({
          intent: activePortal,
          fullName,
          email,
          password,
          phone: activePortal === 'customer' ? phone : undefined,
        });
        setCooldownSeconds(60);
        setNotice('Account created. Check your email & verify your address before signing in.');
      } else {
        await signInWithEmail(email, password, activePortal);
      }
    } catch {
      // handled by context
    } finally {
      setBusy(false);
    }
  };

  const handleGuestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meetingCode.trim()) return;
    setBusy(true);
    try {
      if (!firebaseUser) {
        await signInWithGoogle('guest');
      }
      onGuestJoinCode(meetingCode.trim().toUpperCase(), meetingPasscode.trim());
    } catch {
      // handled by context
    } finally {
      setBusy(false);
    }
  };

  const handleCheckVerification = async () => {
    if (!firebaseUser) return;
    setCheckingVerify(true);
    setNotice(null);
    try {
      if (typeof firebaseUser.reload === 'function') {
        await firebaseUser.reload();
      }
      if (firebaseUser.emailVerified) {
        window.location.reload();
      } else {
        setNotice('Email is not verified yet. Check your inbox (and spam folder), click the verification link, then try again.');
      }
    } catch {
      window.location.reload();
    } finally {
      setCheckingVerify(false);
    }
  };

  if (emailActionResult) {
    return (
      <div className="min-h-screen bg-[#F5F8FC] dark:bg-slate-950 flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-5 shadow-sm">
          <div className="flex items-center gap-3">
            <CheckCircle2 className={`w-6 h-6 ${emailActionResult.ok ? 'text-emerald-600' : 'text-amber-600'}`} />
            <h2 className="text-lg font-bold text-[#15243A] dark:text-slate-100">{emailActionResult.title}</h2>
          </div>
          <p className="text-sm text-[#293858] dark:text-slate-300 leading-relaxed">{emailActionResult.message}</p>
          <button
            type="button"
            onClick={() => {
              setEmailActionResult(null);
              if (onClearEmailAction) onClearEmailAction();
              else window.history.replaceState({}, '', '/');
            }}
            className="w-full min-h-[44px] rounded-lg bg-[#1178B9] hover:bg-[#0D6096] text-white text-sm font-semibold"
          >
            Continue to 7Sunday Meet
          </button>
        </div>
      </div>
    );
  }

  // Strictly block workspace access until email is verified
  if (firebaseUser && !firebaseUser.emailVerified) {
    return (
      <div className="min-h-screen bg-[#F5F8FC] dark:bg-slate-950 flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-5 shadow-lg">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/seven_sunday_app_icon_crcle-removebg-preview_d14ccd7b.png"
              alt="7Sunday Meet"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full object-contain"
            />
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#1178B9]">Check Your Email &amp; Verification</p>
              <h2 className="text-xl font-bold text-[#15243A] dark:text-slate-100">Verify Your Email Address</h2>
            </div>
          </div>
          <p className="text-sm text-[#293858] dark:text-slate-300 leading-relaxed">
            A verification email has been sent to{' '}
            <strong className="text-[#082B59] dark:text-white">{firebaseUser.email}</strong>. Portal access is blocked
            until you verify your email address.
          </p>
          <div className="rounded-lg bg-[#EAF4FF] dark:bg-[#082B59]/40 border border-[#1178B9]/25 p-3 text-xs text-[#082B59] dark:text-[#EAF4FF] flex items-start gap-2.5">
            <Mail className="w-4 h-4 shrink-0 mt-0.5 text-[#1178B9]" />
            <span>Open the verification link in your inbox, then click &ldquo;I Have Verified&rdquo; below to continue.</span>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={cooldownSeconds > 0}
              onClick={async () => {
                const res = await resendVerificationEmail();
                setCooldownSeconds(res.cooldownRemainingSeconds || 60);
                setNotice(res.message || 'Verification link resent to your inbox.');
              }}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-[#1178B9] hover:bg-[#0D6096] disabled:opacity-50 text-white text-sm font-medium"
            >
              {cooldownSeconds > 0 ? `Resend Available in ${cooldownSeconds}s` : 'Resend Verification Email'}
            </button>
            <button
              type="button"
              disabled={checkingVerify}
              onClick={handleCheckVerification}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-[#293858] dark:text-slate-200 hover:bg-[#EAF4FF] dark:hover:bg-slate-800"
            >
              <RefreshCw className={`w-4 h-4 ${checkingVerify ? 'animate-spin' : ''}`} />
              <span>{checkingVerify ? 'Checking...' : 'I Have Verified'}</span>
            </button>
            <button
              type="button"
              onClick={logout}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-[#293858] dark:text-slate-200 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30 dark:hover:text-red-400"
            >
              <LogOut className="w-4 h-4" />
              <span>Log Out</span>
            </button>
          </div>
          {notice && <p className="text-xs text-[#1178B9] dark:text-[#087CEB]">{notice}</p>}
        </div>
      </div>
    );
  }

  if (firebaseUser && profile && profile.status !== 'active') {
    return (
      <div className="min-h-screen bg-[#F5F8FC] dark:bg-slate-950 flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-lg w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-5 shadow-lg">
          <div className="flex items-center gap-3 text-[#15243A] dark:text-slate-100">
            <Shield className="w-6 h-6 text-[#1178B9]" />
            <h2 className="text-xl font-semibold">
              {profile.status === 'pending_approval'
                ? 'Employee Verification Pending'
                : `Account ${profile.status.replace('_', ' ')}`}
            </h2>
          </div>
          <p className="text-sm text-[#293858] dark:text-slate-300 leading-relaxed">
            {profile.status === 'pending_approval'
              ? `Your corporate profile (${profile.email}) is queued for administrator approval. A Super Administrator or HR Manager must approve and assign your department before internal tools open.`
              : 'Your access to Seven Sunday Connect is currently restricted by an administrator. Contact IT Administration for assistance.'}
          </p>
          <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1 border-t border-slate-200 dark:border-slate-800 pt-4">
            <div>Account ID: <span className="font-mono">{profile.uid}</span></div>
            <div>Email: {profile.email}</div>
            <div>Status: {profile.status}</div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-[#1178B9] hover:bg-[#0D6096] text-white text-sm font-medium"
            >
              Check Approval Status
            </button>
            <button
              type="button"
              onClick={logout}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-[#293858] dark:text-slate-200 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30 dark:hover:text-red-400"
            >
              <LogOut className="w-4 h-4" />
              <span>Log Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-[#082B59] via-[#0B3C7A] to-[#1178B9] dark:from-slate-950 dark:via-[#082B59] dark:to-slate-900 text-white">
      {/* Clean Top Bar: Logo, Company Name & Theme Toggle */}
      <header className="w-full max-w-7xl mx-auto px-4 sm:px-8 pt-5 pb-2 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <img
            src="/assets/aistudio/seven_sunday_app_icon_crcle-removebg-preview_d14ccd7b.png"
            alt="7Sunday Meet Logo"
            referrerPolicy="no-referrer"
            className="w-11 h-11 rounded-full bg-white p-0.5 object-contain shadow-sm"
          />
          <div>
            <span className="text-xl font-bold tracking-tight font-display text-white block leading-none">
              7Sunday Meet
            </span>
            <span className="text-xs font-medium text-[#EAF4FF]/85">
              Seven Sunday Connect
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenDownloads ? (
            <button
              type="button"
              onClick={onOpenDownloads}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#1178B9] hover:bg-[#087CEB] border border-white/20 text-xs font-semibold text-white transition-colors shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download App</span>
            </button>
          ) : (
            <PWAInstallButton compact onOpenDownloads={onOpenDownloads} />
          )}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#082B59]/80 hover:bg-[#082B59] border border-white/20 text-xs font-semibold text-white transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-300" /> : <Moon className="w-3.5 h-3.5 text-[#EAF4FF]" />}
            <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
          </button>
          {firebaseUser && (
            <button
              type="button"
              onClick={logout}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-red-600/90 hover:bg-red-600 text-xs font-semibold text-white transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log Out</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Login & Portal Gateway Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-8 py-6 lg:py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
        {/* Left Column: Clean Portal Brand Presentation */}
        <div className="lg:col-span-6 space-y-6">
          <div className="space-y-3">
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight leading-tight text-white">
              Welcome to
              <span className="block text-[#7FD0FF]">7Sunday Meet</span>
            </h1>
            <p className="text-lg font-semibold text-[#EAF4FF] tracking-wide">
              Connect · Collaborate · Grow
            </p>
            <p className="text-sm sm:text-base text-[#EAF4FF]/85 max-w-lg leading-relaxed">
              A unified platform for employees, customers, and business partners of Seven Sunday Manufacturing and Trading PLC.
            </p>
          </div>

          {/* Signed-in Feature Overview Card (Icons only, no public product catalog) */}
          <div className="rounded-2xl border border-white/20 bg-[#082B59]/55 backdrop-blur-sm p-5 space-y-4 shadow-lg">
            <div className="inline-flex items-center gap-2 rounded-lg bg-[#1178B9] px-3 py-1.5 text-xs font-semibold text-white">
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>Customer Features After Sign-In</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {PORTAL_CAPABILITY_HIGHLIGHTS.map(({ label, Icon }) => (
                <div
                  key={label}
                  className="rounded-xl border border-white/15 bg-white/10 px-3 py-3 flex flex-col items-center justify-center gap-2 text-center"
                >
                  <div className="w-9 h-9 rounded-lg bg-[#1178B9] text-white flex items-center justify-center shadow-sm">
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="text-[11px] font-medium text-[#EAF4FF] leading-tight">{label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Security & Trust Highlights */}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#EAF4FF]/90 pt-1">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-[#7FD0FF]" />
              Secure &amp; Encrypted
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-[#7FD0FF]" />
              Real-Time Communication
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Handshake className="w-4 h-4 text-[#7FD0FF]" />
              Trusted Platform
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Truck className="w-4 h-4 text-[#7FD0FF]" />
              Verified Ordering
            </span>
          </div>
        </div>

        {/* Right Column: Focused Login & Portal Selection Card */}
        <div className="lg:col-span-6 flex justify-center lg:justify-end">
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[#293858] dark:text-slate-100 p-6 sm:p-8 space-y-6 shadow-2xl">
            {/* Card Logo Lockup */}
            <div className="flex items-center justify-center gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
              <img
                src="/assets/aistudio/seven_sunday_app_icon_crcle-removebg-preview_d14ccd7b.png"
                alt="7Sunday Meet"
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-full object-contain"
              />
              <div>
                <p className="text-xl font-bold font-display text-[#082B59] dark:text-white leading-none">
                  7Sunday Meet
                </p>
                <p className="text-xs font-medium text-[#1178B9] dark:text-[#7FD0FF] mt-0.5">
                  Seven Sunday Connect
                </p>
              </div>
            </div>

            {/* Four Portal Options */}
            <div className="space-y-2.5">
              <p className="text-center text-xs font-semibold text-[#082B59] dark:text-slate-300 uppercase tracking-wider">
                Select Your Portal
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { id: 'employee', label: 'Employee Portal', Icon: Building2 },
                    { id: 'customer', label: 'Customer Portal', Icon: ShoppingBag },
                    { id: 'admin', label: 'Administration Portal', Icon: Shield },
                    { id: 'guest', label: 'Join Meeting', Icon: Video },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const selected = activePortal === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handlePortalSwitch(id)}
                      className={`min-h-[68px] flex flex-col items-center justify-center gap-1.5 px-2 py-2.5 rounded-xl border text-[11px] font-semibold text-center leading-tight transition-all ${
                        selected
                          ? 'border-[#1178B9] bg-[#EAF4FF] dark:bg-[#082B59] text-[#082B59] dark:text-white shadow-sm ring-1 ring-[#1178B9]'
                          : 'border-slate-200 dark:border-slate-800 bg-[#F5F8FC] dark:bg-slate-800/60 text-[#293858] dark:text-slate-300 hover:bg-[#EAF4FF]/60 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${selected ? 'text-[#1178B9] dark:text-[#7FD0FF]' : 'text-[#082B59] dark:text-slate-300'}`} />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {activePortal === 'guest' ? (
              <form onSubmit={handleGuestSubmit} className="space-y-4">
                <div className="text-center space-y-1">
                  <h2 className="text-xl font-bold text-[#15243A] dark:text-white">Join Meeting</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Enter your meeting code to join as an external guest via waiting room verification.
                  </p>
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-[#293858] dark:text-slate-300 mb-1">
                      Meeting Code
                    </label>
                    <input
                      type="text"
                      required
                      value={meetingCode}
                      onChange={(e) => setMeetingCode(e.target.value)}
                      placeholder="e.g. 7SM-4829"
                      className="w-full min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3 py-2.5 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-[#1178B9]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#293858] dark:text-slate-300 mb-1">
                      Meeting Passcode (Optional)
                    </label>
                    <input
                      type="password"
                      value={meetingPasscode}
                      onChange={(e) => setMeetingPasscode(e.target.value)}
                      placeholder="Optional passcode"
                      className="w-full min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1178B9]"
                    />
                  </div>
                </div>
                {authError && (
                  <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
                    {authError}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#082B59] hover:bg-[#1178B9] disabled:opacity-50 text-white py-2.5 px-4 text-sm font-semibold transition-colors"
                >
                  <Video className="w-4 h-4" />
                  <span>{busy ? 'Connecting...' : 'Verify Identity & Enter Waiting Room'}</span>
                </button>
              </form>
            ) : (
              <>
                <div className="text-center space-y-1">
                  <h2 className="text-xl font-bold text-[#15243A] dark:text-white">
                    {authMode === 'register'
                      ? activePortal === 'customer'
                        ? 'Create Customer Account'
                        : 'Create Account'
                      : authMode === 'reset'
                      ? 'Reset Password'
                      : 'Sign In'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {activePortal === 'employee' && 'Access your corporate Employee Portal'}
                    {activePortal === 'customer' && 'Access your Customer Portal after verified sign-in'}
                    {activePortal === 'admin' && 'Authorized Administration Portal access'}
                  </p>
                </div>

                {/* Email / Password Form */}
                <form onSubmit={handleEmailSubmit} className="space-y-3.5">
                  {authMode === 'register' && (
                    <div>
                      <label className="block text-xs font-medium text-[#293858] dark:text-slate-300 mb-1">
                        Full Name
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Abebe Bikila"
                        className="w-full min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1178B9]"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-[#293858] dark:text-slate-300 mb-1">
                      {activePortal === 'employee' ? 'Corporate Email' : 'Email Address'}
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={activePortal === 'employee' ? 'user@sevensundayethiopia.com' : 'Email Address'}
                        className="w-full min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1178B9]"
                      />
                    </div>
                  </div>

                  {authMode === 'register' && activePortal === 'customer' && (
                    <div>
                      <label className="block text-xs font-medium text-[#293858] dark:text-slate-300 mb-1">
                        Phone Number
                      </label>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+251 911 000 000"
                        className="w-full min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1178B9]"
                      />
                    </div>
                  )}

                  {authMode !== 'reset' && (
                    <div>
                      <label className="block text-xs font-medium text-[#293858] dark:text-slate-300 mb-1">
                        Password
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Password"
                          className="w-full min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 pl-9 pr-10 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1178B9]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-[#1178B9]"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  )}

                  {authError && (
                    <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
                      {authError}
                    </div>
                  )}
                  {notice && (
                    <div className="rounded-lg border border-[#1178B9]/30 bg-[#EAF4FF] dark:bg-[#082B59]/40 p-3 text-xs text-[#082B59] dark:text-[#EAF4FF] flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#1178B9]" />
                      <span>{notice}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#082B59] hover:bg-[#1178B9] disabled:opacity-50 text-white py-2.5 px-4 text-sm font-semibold transition-colors"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>
                      {busy
                        ? 'Processing...'
                        : authMode === 'register'
                        ? 'Create Verified Account'
                        : authMode === 'reset'
                        ? 'Send Password Reset Link'
                        : 'Sign In'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>

                <div className="relative flex items-center py-0.5">
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                  <span className="shrink mx-3 text-xs text-slate-400">or continue with</span>
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                </div>

                {/* Google Sign-In */}
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGoogle}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-[#EAF4FF]/60 dark:hover:bg-slate-800 py-2.5 px-4 text-sm font-semibold text-[#15243A] dark:text-slate-100 transition-colors"
                >
                  <UserCheck className="w-4 h-4 text-[#1178B9] dark:text-[#7FD0FF]" />
                  <span>
                    {activePortal === 'admin' ? 'Sign in with Google (Admin)' : 'Sign in with Google'}
                  </span>
                </button>

                {/* Forgot Password & Register Links */}
                <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-[#1178B9] dark:text-[#7FD0FF] pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode(authMode === 'reset' ? 'signin' : 'reset');
                      clearAuthError();
                      setNotice(null);
                    }}
                    className="hover:underline font-medium"
                  >
                    {authMode === 'reset' ? 'Back to Sign In' : 'Forgot Password?'}
                  </button>
                  {activePortal !== 'admin' && (
                    <>
                      <span className="text-slate-300 dark:text-slate-700">|</span>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode(authMode === 'register' ? 'signin' : 'register');
                          clearAuthError();
                          setNotice(null);
                        }}
                        className="hover:underline font-medium"
                      >
                        {authMode === 'register' ? 'Sign In' : 'Register Account'}
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </main>

      {/* Clean Minimal Copyright Footer */}
      <footer className="py-4 px-4 text-center text-xs text-[#EAF4FF]/80 border-t border-white/10">
        © {new Date().getFullYear()} 7Sunday Meet | Seven Sunday Ethiopia. All rights reserved.
      </footer>
    </div>
  );
};
