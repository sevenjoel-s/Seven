import React, { useState } from 'react';
import { Download, ExternalLink, Laptop, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  onOpenDownloads?: () => void;
  className?: string;
  label?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact,
  onOpenDownloads,
  className,
  label,
}) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, detectedOS, detectedOSLabel, install } = usePWAInstall();
  const [showInstallModal, setShowInstallModal] = useState(false);

  // Never display install trigger once already running inside standalone installed mode
  if (isInstalled) return null;

  const standaloneUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/?install=1` : '/?install=1';
  const packageUrl = `/api/downloads/app/${detectedOS}`;

  const handlePrimaryClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (ok) return;
    }
    setShowInstallModal(true);
  };

  const buttonText =
    label ||
    (isIOS
      ? compact
        ? 'Install App'
        : 'Install on iPhone / iPad'
      : compact
      ? 'Install App'
      : 'Download / Install App');

  return (
    <>
      <button
        type="button"
        onClick={handlePrimaryClick}
        className={
          className ||
          'min-h-[40px] inline-flex items-center gap-2 rounded-lg bg-[#1178B9] hover:bg-[#0D6096] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 shadow-sm'
        }
      >
        {isIOS ? <Smartphone className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
        <span>{buttonText}</span>
      </button>

      {showInstallModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-app-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#082B59]/75 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 shadow-2xl text-[#293858] dark:text-slate-100">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/assets/aistudio/seven_sunday_app_icon_crcle-removebg-preview_d14ccd7b.png"
                  alt="7Sunday Meet"
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-full object-contain bg-[#EAF4FF] p-0.5"
                />
                <div>
                  <h3 id="install-app-modal-title" className="text-base font-bold text-[#082B59] dark:text-white">
                    Download &amp; Install 7Sunday Meet
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Detected platform: {detectedOSLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close install dialog"
                onClick={() => setShowInstallModal(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-[#15243A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-3">
                <a
                  href="/api/downloads/app/ios"
                  download="7Sunday-Meet-iOS-App.mobileconfig"
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#1178B9] hover:bg-[#0D6096] text-white text-sm font-semibold px-4 py-2.5"
                >
                  <Download className="w-4 h-4" />
                  Download iOS Home Screen App Profile
                </a>
                <ol className="text-xs text-[#293858] dark:text-slate-300 space-y-1.5 list-decimal list-inside bg-[#F5F8FC] dark:bg-slate-950 rounded-xl p-3.5 border border-slate-200 dark:border-slate-800">
                  <li>Or tap the <strong>Share</strong> icon in iPhone / iPad Safari.</li>
                  <li>Choose <strong>Add to Home Screen</strong>.</li>
                  <li>Tap <strong>Add</strong> to launch 7Sunday Meet full-screen.</li>
                </ol>
              </div>
            ) : (
              <div className="space-y-3">
                <a
                  href={packageUrl}
                  download
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#082B59] hover:bg-[#1178B9] text-white text-sm font-semibold px-4 py-2.5 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  Download {detectedOSLabel} App Package
                </a>

                {isInIframe ? (
                  <a
                    href={standaloneUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#1178B9] bg-[#EAF4FF] dark:bg-[#082B59]/50 text-[#082B59] dark:text-white text-sm font-semibold px-4 py-2.5 hover:bg-[#d8ebff] dark:hover:bg-[#082B59]"
                  >
                    <ExternalLink className="w-4 h-4 text-[#1178B9] dark:text-[#7FD0FF]" />
                    Open Standalone Tab to Install Web App
                  </a>
                ) : (
                  <div className="rounded-xl bg-[#F5F8FC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 text-xs text-[#293858] dark:text-slate-300 space-y-1">
                    <p className="font-semibold text-[#082B59] dark:text-white flex items-center gap-1.5">
                      <Laptop className="w-3.5 h-3.5 text-[#1178B9]" />
                      Browser One-Click Install
                    </p>
                    <p>
                      In Chrome or Edge, click the <strong>Install 7Sunday Meet</strong> icon in your browser address bar
                      (or Browser Menu &rarr; Install 7Sunday Meet) to pin it as a native desktop or Android app.
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              {onOpenDownloads ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowInstallModal(false);
                    onOpenDownloads();
                  }}
                  className="text-xs font-semibold text-[#1178B9] hover:underline"
                >
                  View All Platforms (Android, iOS, Windows, macOS, Linux)
                </button>
              ) : (
                <a
                  href="/download"
                  className="text-xs font-semibold text-[#1178B9] hover:underline"
                >
                  All Platforms &amp; QR Code
                </a>
              )}
              <button
                type="button"
                onClick={() => setShowInstallModal(false)}
                className="min-h-[38px] px-4 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed bottom-20 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-[#082B59] border border-[#087CEB] px-3.5 py-2 text-xs font-medium text-white shadow-lg"
    >
      <WifiOff className="w-4 h-4 shrink-0 text-[#087CEB]" />
      <span>Offline Mode — Cached workspace data active</span>
    </div>
  );
};
