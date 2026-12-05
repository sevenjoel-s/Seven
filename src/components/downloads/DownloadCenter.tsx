import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Laptop,
  Monitor,
  QrCode,
  Share2,
  ShieldCheck,
  Smartphone,
  Terminal,
} from 'lucide-react';
import { AppPlatform, AppRelease } from '../../types/domain';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { PWAInstallButton } from '../shared/PWAComponents';

type DetectedDevice = 'android' | 'ios' | 'windows' | 'macos' | 'linux' | 'chromebook' | 'web';

function detectDevice(): { device: DetectedDevice; label: string; browser: string } {
  if (typeof navigator === 'undefined') {
    return { device: 'windows', label: 'Windows / Desktop Browser', browser: 'Browser' };
  }
  const ua = navigator.userAgent.toLowerCase();
  const isIOS =
    /iphone|ipad|ipod/.test(ua) ||
    (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
  const browser = ua.includes('edg/')
    ? 'Microsoft Edge'
    : ua.includes('firefox')
    ? 'Firefox'
    : ua.includes('safari') && !ua.includes('chrome')
    ? 'Safari'
    : ua.includes('chrome')
    ? 'Chrome / Chromium'
    : 'Browser';

  if (isIOS) return { device: 'ios', label: 'iPhone / iPad (iOS)', browser };
  if (/android/.test(ua)) return { device: 'android', label: 'Android Device', browser };
  if (/cros/.test(ua)) return { device: 'chromebook', label: 'Chromebook (ChromeOS)', browser };
  if (/win/.test(ua)) return { device: 'windows', label: 'Windows 10 / 11', browser };
  if (/mac/.test(ua)) return { device: 'macos', label: 'macOS', browser };
  if (/linux/.test(ua)) return { device: 'linux', label: 'Linux Desktop', browser };
  return { device: 'windows', label: 'Desktop Browser', browser };
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const PLATFORM_GROUPS: Array<{
  id: DetectedDevice;
  title: string;
  subtitle: string;
  Icon: React.ElementType;
  platforms: Array<{ key: AppPlatform; label: string; note: string }>;
  directPackageUrl?: string;
  directPackageFile?: string;
  directPackageLabel?: string;
  directPackageNote?: string;
  pwaTip: string;
}> = [
  {
    id: 'android',
    title: 'Android Phone & Tablet',
    subtitle: 'Android Chrome WebAPK install, APK release, or Google Play',
    Icon: Smartphone,
    platforms: [
      { key: 'android_apk', label: 'Download Android APK', note: 'Direct signed Android package (.apk)' },
      { key: 'google_play', label: 'Get on Google Play', note: 'Official Google Play Store listing' },
    ],
    directPackageUrl: '/api/downloads/app/android',
    directPackageFile: '7Sunday-Meet-Android-Launcher.html',
    directPackageLabel: 'Download Android App Launcher',
    directPackageNote: 'Install directly via Android Chrome (WebAPK) or open launcher package',
    pwaTip: 'In Chrome on Android, tap "Install App" for full-screen native WebAPK launch.',
  },
  {
    id: 'ios',
    title: 'iPhone & iPad (iOS / iPadOS)',
    subtitle: 'Apple Home Screen Web Clip (.mobileconfig), App Store, or Safari install',
    Icon: Smartphone,
    platforms: [
      { key: 'ios_app_store', label: 'Download on App Store', note: 'Official Apple App Store release' },
      { key: 'ios_testflight', label: 'Join TestFlight Beta', note: 'Early access iOS testing' },
    ],
    directPackageUrl: '/api/downloads/app/ios',
    directPackageFile: '7Sunday-Meet-iOS-App.mobileconfig',
    directPackageLabel: 'Download iOS App (.mobileconfig)',
    directPackageNote: 'Official Apple Web Clip profile — installs 7Sunday Meet on Home Screen',
    pwaTip: 'Or in Safari: tap Share -> Add to Home Screen to install immediately.',
  },
  {
    id: 'windows',
    title: 'Windows 10 / 11 Desktop',
    subtitle: 'Windows Desktop App package (.zip) or uploaded .exe / .msix installer',
    Icon: Monitor,
    platforms: [
      { key: 'windows_exe', label: 'Windows Installer (.exe)', note: 'Standard 64-bit desktop setup' },
      { key: 'windows_msix', label: 'Windows Package (.msix)', note: 'Enterprise MSIX deployment' },
    ],
    directPackageUrl: '/api/downloads/app/windows',
    directPackageFile: '7Sunday-Meet-Windows-App.zip',
    directPackageLabel: 'Download Windows App (.zip)',
    directPackageNote: 'Includes standalone launcher (.cmd) & Desktop/Start Menu shortcut installer (.ps1)',
    pwaTip: 'Also installable directly from Edge or Chrome address bar.',
  },
  {
    id: 'macos',
    title: 'macOS (Apple Silicon & Intel)',
    subtitle: 'macOS Desktop App launcher (.zip), .dmg, or Safari Web App',
    Icon: Laptop,
    platforms: [
      { key: 'macos_dmg', label: 'macOS Disk Image (.dmg)', note: 'Universal macOS desktop app' },
      { key: 'macos_pkg', label: 'macOS Package (.pkg)', note: 'Enterprise managed package' },
    ],
    directPackageUrl: '/api/downloads/app/macos',
    directPackageFile: '7Sunday-Meet-macOS-App.zip',
    directPackageLabel: 'Download macOS App (.zip)',
    directPackageNote: 'Includes standalone macOS .command app launcher for Chrome / Edge / Safari',
    pwaTip: 'Safari 17+: File -> Add to Dock, or install via Chrome.',
  },
  {
    id: 'linux',
    title: 'Linux (Ubuntu / Debian / Fedora)',
    subtitle: 'Linux Desktop launcher (.desktop + script), AppImage, .deb, or .rpm',
    Icon: Terminal,
    platforms: [
      { key: 'linux_appimage', label: 'Linux AppImage', note: 'Portable executable package' },
      { key: 'linux_deb', label: 'Debian / Ubuntu (.deb)', note: 'APT-compatible package' },
      { key: 'linux_rpm', label: 'Fedora / RHEL (.rpm)', note: 'DNF-compatible package' },
    ],
    directPackageUrl: '/api/downloads/app/linux',
    directPackageFile: '7Sunday-Meet-Linux-App.zip',
    directPackageLabel: 'Download Linux App (.zip)',
    directPackageNote: 'Includes XDG .desktop entry & install-7sunday-meet.sh launcher',
    pwaTip: 'Works out of the box on Chrome/Chromium/Edge/Brave.',
  },
  {
    id: 'chromebook',
    title: 'Chromebook & Web Browser',
    subtitle: 'Zero-install offline-ready Progressive Web App across any modern browser',
    Icon: Globe,
    platforms: [],
    pwaTip: 'Click Install App to run 7Sunday Meet full-screen with offline caching.',
  },
];

interface DownloadCenterProps {
  onBackToSignIn?: () => void;
  embedded?: boolean;
}

export const DownloadCenter: React.FC<DownloadCenterProps> = ({ onBackToSignIn, embedded = false }) => {
  const detected = useMemo(() => detectDevice(), []);
  const { isInstallable, isInstalled } = usePWAInstall();

  const [releases, setReleases] = useState<AppRelease[]>([]);
  const [loading, setLoading] = useState(true);
  const [qrData, setQrData] = useState<{ url: string; pngDataUrl: string; svg: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/downloads/releases')
      .then((r) => r.json())
      .then((data) => {
        if (active && Array.isArray(data.releases)) setReleases(data.releases);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });

    fetch('/api/downloads/qr')
      .then((r) => r.json())
      .then((data) => {
        if (active && data?.pngDataUrl) setQrData(data);
      })
      .catch(() => {});

    fetch('/api/downloads/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isPageView: true, platform: detected.device }),
    }).catch(() => {});

    return () => {
      active = false;
    };
  }, [detected.device]);

  const officialUrl = qrData?.url || (typeof window !== 'undefined' ? `${window.location.origin}/download` : '/download');

  const releaseByPlatform = useMemo(() => {
    const map = new Map<AppPlatform, AppRelease>();
    for (const rel of releases) {
      if (!rel.published) continue;
      const existing = map.get(rel.platform);
      if (!existing || rel.isLatest || rel.createdAt > existing.createdAt) {
        map.set(rel.platform, rel);
      }
    }
    return map;
  }, [releases]);

  const recommendedGroup = useMemo(() => {
    const found = PLATFORM_GROUPS.find((g) => g.id === detected.device);
    return found || PLATFORM_GROUPS[2];
  }, [detected.device]);

  const recommendedRelease = useMemo(() => {
    const rec = releases.find((r) => r.published && r.isRecommended && recommendedGroup.platforms.some((p) => p.key === r.platform));
    if (rec) return rec;
    for (const p of recommendedGroup.platforms) {
      const match = releaseByPlatform.get(p.key);
      if (match) return match;
    }
    return null;
  }, [releases, recommendedGroup, releaseByPlatform]);

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2500);
    } catch {
      setShareFeedback(`Link: ${text}`);
    }
  };

  const handleShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: '7Sunday Ethiopia — Download App',
          text: 'Download 7Sunday Ethiopia / Seven Sunday Connect on Android, iPhone, Windows, macOS, or Linux.',
          url: officialUrl,
        });
        return;
      } catch {
        // Fallback to copy below
      }
    }
    await copyText(officialUrl, 'share');
    setShareFeedback('Official download link copied to clipboard.');
  };

  const trackClick = (rel: AppRelease) => {
    if (rel.isUploadedFile) return; // /api/downloads/file tracks server-side
    fetch('/api/downloads/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ releaseId: rel.id, platform: rel.platform }),
    }).catch(() => {});
  };

  return (
    <div className={embedded ? 'space-y-6' : 'min-h-screen bg-[#F5F8FC] dark:bg-slate-950 text-[#293858] dark:text-slate-100 flex flex-col'}>
      {!embedded && (
        <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <img
                src="/assets/aistudio/seven_sunday_app_icon_crcle-removebg-preview_d14ccd7b.png"
                alt="7Sunday Ethiopia"
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-contain"
              />
              <div>
                <span className="font-display font-bold text-base text-[#082B59] dark:text-white block leading-none">
                  7Sunday Meet
                </span>
                <span className="text-[11px] font-medium text-[#1178B9] dark:text-[#087CEB]">
                  Multi-Device App &amp; Download Center
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <PWAInstallButton compact />
              {onBackToSignIn && (
                <button
                  type="button"
                  onClick={onBackToSignIn}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#082B59] hover:bg-[#1178B9] text-white text-xs font-semibold"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to Sign In
                </button>
              )}
            </div>
          </div>
        </header>
      )}

      <div className={embedded ? 'space-y-6' : 'max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6 flex-1'}>
        {/* Hero Recommendation + QR Banner */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-8 rounded-2xl bg-[#082B59] text-white p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 rounded-lg bg-white/10 px-3 py-1 text-xs font-semibold text-[#EAF4FF]">
                <recommendedGroup.Icon className="w-4 h-4 text-[#087CEB]" />
                <span>Detected Device: {detected.label} · {detected.browser}</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
                Download 7Sunday Meet App for Every Device
              </h1>
              <p className="text-xs sm:text-sm text-[#EAF4FF]/85 max-w-2xl leading-relaxed">
                Install Seven Sunday Connect on Android phones, iPhones &amp; iPads, Windows, macOS, Linux, or ChromeOS. Place orders, track shipments, join WebRTC audio/video calls, and manage your workspace anywhere.
              </p>
            </div>

            {/* Recommended Primary Action */}
            <div className="rounded-xl bg-white/10 border border-white/15 p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-[11px] uppercase tracking-wider font-semibold text-[#EAF4FF]/75">
                  Ready for your {detected.label}
                </p>
                {recommendedRelease ? (
                  <>
                    <p className="text-sm font-bold">
                      {recommendedRelease.title} · v{recommendedRelease.version}{' '}
                      <span className="text-[11px] font-normal text-[#EAF4FF]/80">
                        ({recommendedRelease.releaseChannel})
                      </span>
                    </p>
                    <p className="text-xs text-[#EAF4FF]/75">
                      {recommendedRelease.minOsVersion ? `Requires ${recommendedRelease.minOsVersion} · ` : ''}
                      {recommendedRelease.fileSizeBytes ? `${formatBytes(recommendedRelease.fileSizeBytes)} · ` : ''}
                      Released {new Date(recommendedRelease.releaseDate).toLocaleDateString()}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-bold">
                      {isInstalled
                        ? '7Sunday Meet App Installed'
                        : isInstallable
                        ? 'Install 7Sunday Meet App Now'
                        : recommendedGroup.directPackageLabel || recommendedGroup.title}
                    </p>
                    <p className="text-xs text-[#EAF4FF]/75">
                      {recommendedGroup.directPackageNote || recommendedGroup.pwaTip}
                    </p>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {recommendedRelease ? (
                  <a
                    href={recommendedRelease.downloadUrl}
                    download={recommendedRelease.isUploadedFile ? recommendedRelease.fileName || true : undefined}
                    target={recommendedRelease.isUploadedFile ? undefined : '_blank'}
                    rel={recommendedRelease.isUploadedFile ? undefined : 'noopener noreferrer'}
                    onClick={() => trackClick(recommendedRelease)}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1178B9] hover:bg-[#087CEB] text-white text-xs font-semibold shadow-sm"
                  >
                    <Download className="w-4 h-4" />
                    Download v{recommendedRelease.version}
                  </a>
                ) : (
                  <>
                    {recommendedGroup.directPackageUrl && (
                      <a
                        href={recommendedGroup.directPackageUrl}
                        download={recommendedGroup.directPackageFile || true}
                        className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1178B9] hover:bg-[#087CEB] text-white text-xs font-semibold shadow-sm"
                      >
                        <Download className="w-4 h-4" />
                        {recommendedGroup.directPackageLabel || 'Download App'}
                      </a>
                    )}
                    <PWAInstallButton label="Install Web App" />
                  </>
                )}
                <button
                  type="button"
                  onClick={handleShare}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-white/25 hover:bg-white/10 text-xs font-semibold"
                >
                  <Share2 className="w-4 h-4" />
                  Share Link
                </button>
              </div>
            </div>
            {shareFeedback && <p className="text-xs text-[#EAF4FF]">{shareFeedback}</p>}
          </div>

          {/* Scannable Official QR Code Card */}
          <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-[#15243A] dark:text-slate-100 flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-[#1178B9]" /> Scan to Install on Mobile
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Point your iPhone or Android camera at this code to open the official installer page.
                </p>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center rounded-xl bg-[#F5F8FC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4">
              {qrData?.pngDataUrl ? (
                <img
                  src={qrData.pngDataUrl}
                  alt="Official 7Sunday Ethiopia Download QR Code"
                  className="w-44 h-44 rounded-lg bg-white p-2 object-contain"
                />
              ) : (
                <div className="w-44 h-44 flex items-center justify-center text-xs text-slate-400">
                  Generating QR...
                </div>
              )}
              <p className="text-[10px] font-mono text-slate-500 mt-2 break-all text-center">{officialUrl}</p>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <a
                href="/api/downloads/qr?format=png&download=1"
                download="7sunday-download-qr.png"
                className="min-h-[38px] inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1178B9] hover:bg-[#0D6096] text-white font-semibold"
              >
                <Download className="w-3.5 h-3.5" /> PNG
              </a>
              <a
                href="/api/downloads/qr?format=svg&download=1"
                download="7sunday-download-qr.svg"
                className="min-h-[38px] inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-[#EAF4FF] dark:hover:bg-slate-800 font-semibold"
              >
                <Download className="w-3.5 h-3.5" /> SVG
              </a>
              <button
                type="button"
                onClick={() => copyText(officialUrl, 'qr-url')}
                className="min-h-[38px] inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-[#EAF4FF] dark:hover:bg-slate-800 font-semibold"
              >
                {copiedId === 'qr-url' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedId === 'qr-url' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>

        {/* All Platform Installers */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-[#15243A] dark:text-slate-100">All Supported Platforms</h2>
              <p className="text-xs text-slate-500">
                Direct OS app packages, published binary installers with SHA-256 verification, and instant Web App installation.
              </p>
            </div>
            {loading && <span className="text-xs text-slate-400">Checking published releases...</span>}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {PLATFORM_GROUPS.map((group) => {
              const isCurrentDevice = group.id === detected.device;
              const publishedPlatforms = group.platforms
                .map((plat) => ({ plat, rel: releaseByPlatform.get(plat.key) }))
                .filter((item): item is { plat: (typeof group.platforms)[number]; rel: AppRelease } => Boolean(item.rel));

              return (
                <div
                  key={group.id}
                  className={`rounded-xl border p-5 bg-white dark:bg-slate-900 flex flex-col justify-between gap-4 ${
                    isCurrentDevice
                      ? 'border-[#1178B9] ring-1 ring-[#1178B9]/25'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-lg bg-[#EAF4FF] dark:bg-[#082B59]/50 flex items-center justify-center text-[#1178B9]">
                          <group.Icon className="w-5 h-5" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-[#15243A] dark:text-slate-100">{group.title}</h3>
                          <p className="text-[11px] text-slate-500">{group.subtitle}</p>
                        </div>
                      </div>
                      {isCurrentDevice && (
                        <span className="px-2 py-0.5 rounded bg-[#EAF4FF] dark:bg-[#082B59] text-[#082B59] dark:text-[#EAF4FF] text-[10px] font-bold shrink-0">
                          Your Device
                        </span>
                      )}
                    </div>

                    {/* Published Binary / Store Releases (when uploaded by Super Admin) */}
                    {publishedPlatforms.length > 0 && (
                      <div className="space-y-2 pt-1">
                        {publishedPlatforms.map(({ plat, rel }) => (
                          <div
                            key={plat.key}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 p-3 space-y-2 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-bold text-[#15243A] dark:text-slate-100 truncate">
                                  {rel.title} · v{rel.version}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {rel.fileSizeBytes ? `${formatBytes(rel.fileSizeBytes)} · ` : ''}
                                  {rel.minOsVersion ? `${rel.minOsVersion} · ` : ''}
                                  {rel.downloadCount} downloads
                                </p>
                              </div>
                              <a
                                href={rel.downloadUrl}
                                download={rel.isUploadedFile ? rel.fileName || true : undefined}
                                target={rel.isUploadedFile ? undefined : '_blank'}
                                rel={rel.isUploadedFile ? undefined : 'noopener noreferrer'}
                                onClick={() => trackClick(rel)}
                                className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1178B9] hover:bg-[#0D6096] text-white font-semibold shrink-0"
                              >
                                {rel.isUploadedFile ? (
                                  <Download className="w-3.5 h-3.5" />
                                ) : (
                                  <ExternalLink className="w-3.5 h-3.5" />
                                )}
                                <span>{rel.isUploadedFile ? 'Download' : 'Open Store'}</span>
                              </a>
                            </div>

                            {rel.sha256 && (
                              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-800 text-[10px] text-slate-500">
                                <span className="inline-flex items-center gap-1 font-mono truncate">
                                  <ShieldCheck className="w-3 h-3 text-emerald-600 shrink-0" />
                                  SHA-256: {rel.sha256.slice(0, 18)}...
                                </span>
                                <button
                                  type="button"
                                  onClick={() => copyText(rel.sha256!, `sha-${rel.id}`)}
                                  className="text-[#1178B9] hover:underline font-medium shrink-0"
                                >
                                  {copiedId === `sha-${rel.id}` ? 'Copied SHA' : 'Copy SHA'}
                                </button>
                              </div>
                            )}
                            {rel.changelog && (
                              <p className="text-[11px] text-slate-600 dark:text-slate-400">{rel.changelog}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Guaranteed Real App Package Download for Every OS */}
                    {group.directPackageUrl && (
                      <div className="rounded-lg border border-[#1178B9]/25 bg-[#F5F8FC] dark:bg-slate-950 p-3 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#082B59] dark:text-white">
                            {group.directPackageLabel}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">{group.directPackageNote}</p>
                        </div>
                        <a
                          href={group.directPackageUrl}
                          download={group.directPackageFile || true}
                          className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#082B59] hover:bg-[#1178B9] text-white font-semibold shrink-0 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download</span>
                        </a>
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>{group.pwaTip}</span>
                    {group.id === 'chromebook' && <PWAInstallButton compact />}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
