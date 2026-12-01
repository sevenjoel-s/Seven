import React, { useEffect, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  Link2,
  QrCode,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { AppPlatform, AppRelease, AppReleaseChannel } from '../../types/domain';

const BINARY_PLATFORMS: Array<{ value: AppPlatform; label: string }> = [
  { value: 'android_apk', label: 'Android APK (.apk)' },
  { value: 'windows_exe', label: 'Windows Setup (.exe)' },
  { value: 'windows_msix', label: 'Windows MSIX (.msix)' },
  { value: 'macos_dmg', label: 'macOS Disk Image (.dmg)' },
  { value: 'macos_pkg', label: 'macOS Package (.pkg)' },
  { value: 'linux_appimage', label: 'Linux AppImage (.appimage)' },
  { value: 'linux_deb', label: 'Linux Debian/Ubuntu (.deb)' },
  { value: 'linux_rpm', label: 'Linux Fedora/RHEL (.rpm)' },
];

const STORE_PLATFORMS: Array<{ value: AppPlatform; label: string }> = [
  { value: 'google_play', label: 'Google Play Store URL' },
  { value: 'ios_app_store', label: 'Apple App Store URL' },
  { value: 'ios_testflight', label: 'Apple TestFlight Beta URL' },
  { value: 'windows_exe', label: 'Windows External Installer URL' },
  { value: 'macos_dmg', label: 'macOS External Release URL' },
  { value: 'android_apk', label: 'Android External Mirror URL' },
];

export const AppDownloadsManager: React.FC = () => {
  const { profile, getToken } = useAuth();
  const isSuperAdmin = profile?.role === 'super_admin';

  const [releases, setReleases] = useState<AppRelease[]>([]);
  const [stats, setStats] = useState<{
    totalReleases: number;
    publishedReleases: number;
    totalDownloads: number;
    totalPageViews: number;
  } | null>(null);
  const [qrData, setQrData] = useState<{ url: string; pngDataUrl: string; svg: string } | null>(null);

  // Upload binary form
  const [binPlatform, setBinPlatform] = useState<AppPlatform>('android_apk');
  const [binTitle, setBinTitle] = useState('7Sunday Ethiopia Mobile');
  const [binVersion, setBinVersion] = useState('1.0.0');
  const [binChannel, setBinChannel] = useState<AppReleaseChannel>('stable');
  const [binMinOs, setBinMinOs] = useState('Android 9.0+');
  const [binChangelog, setBinChangelog] = useState('Production build with real-time orders, WebRTC calls, and notifications.');
  const [binFile, setBinFile] = useState<File | null>(null);
  const [binLatest, setBinLatest] = useState(true);
  const [binRecommended, setBinRecommended] = useState(true);
  const [binPublished, setBinPublished] = useState(true);

  // Store URL form
  const [storePlatform, setStorePlatform] = useState<AppPlatform>('google_play');
  const [storeTitle, setStoreTitle] = useState('7Sunday Ethiopia (Official Store)');
  const [storeVersion, setStoreVersion] = useState('1.0.0');
  const [storeUrl, setStoreUrl] = useState('');
  const [storeMinOs, setStoreMinOs] = useState('');
  const [storeChangelog, setStoreChangelog] = useState('');

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadAll = async () => {
    const token = await getToken();
    const [relResp, statsResp, qrResp] = await Promise.all([
      fetch('/api/downloads/releases?all=1', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }),
      token
        ? fetch('/api/downloads/stats', { headers: { Authorization: `Bearer ${token}` } })
        : Promise.resolve(null),
      fetch('/api/downloads/qr'),
    ]);
    if (relResp.ok) {
      const d = await relResp.json();
      setReleases(d.releases || []);
    }
    if (statsResp && statsResp.ok) {
      setStats(await statsResp.json());
    }
    if (qrResp.ok) {
      setQrData(await qrResp.json());
    }
  };

  useEffect(() => {
    loadAll().catch(() => {});
  }, []);

  const handleUploadBinary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!binFile) {
      setErrorMsg('Please select an installer file (.apk, .exe, .msix, .dmg, .pkg, .appimage, .deb, .rpm, .zip).');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const token = await getToken();
      if (!token) throw new Error('Authentication token unavailable.');
      const fd = new FormData();
      fd.append('file', binFile);
      fd.append('platform', binPlatform);
      fd.append('title', binTitle.trim());
      fd.append('version', binVersion.trim());
      fd.append('releaseChannel', binChannel);
      fd.append('minOsVersion', binMinOs.trim());
      fd.append('changelog', binChangelog.trim());
      fd.append('isLatest', String(binLatest));
      fd.append('isRecommended', String(binRecommended));
      fd.append('published', String(binPublished));

      const resp = await fetch('/api/downloads/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Upload failed.');
      setBinFile(null);
      setNotice(`Uploaded ${data.release.fileName} (SHA-256: ${data.release.sha256?.slice(0, 16)}...)`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to upload installer.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveStoreRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const token = await getToken();
      if (!token) throw new Error('Authentication token unavailable.');
      const resp = await fetch('/api/downloads/store-release', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          platform: storePlatform,
          title: storeTitle.trim(),
          version: storeVersion.trim(),
          downloadUrl: storeUrl.trim(),
          minOsVersion: storeMinOs.trim() || undefined,
          changelog: storeChangelog.trim() || undefined,
          isLatest: true,
          isRecommended: true,
          published: true,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Unable to save store release.');
      setStoreUrl('');
      setNotice(`Saved store link for ${data.release.platform}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save store release.');
    } finally {
      setBusy(false);
    }
  };

  const toggleFlag = async (rel: AppRelease, field: 'published' | 'isLatest' | 'isRecommended') => {
    setErrorMsg(null);
    try {
      const token = await getToken();
      if (!token) throw new Error('Authentication token unavailable.');
      const resp = await fetch(`/api/downloads/releases/${rel.id}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ [field]: !rel[field] }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Update failed.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update release.');
    }
  };

  const handleDelete = async (id: string) => {
    setErrorMsg(null);
    try {
      const token = await getToken();
      if (!token) throw new Error('Authentication token unavailable.');
      const resp = await fetch(`/api/downloads/releases/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) throw new Error('Delete failed.');
      setConfirmDeleteId(null);
      setNotice('Release removed.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete release.');
    }
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div className="rounded-xl border border-[#1178B9]/30 bg-[#EAF4FF] dark:bg-[#082B59]/40 p-3 text-xs text-[#082B59] dark:text-[#EAF4FF] flex justify-between items-center">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline font-semibold">Dismiss</button>
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300 flex justify-between items-center">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="underline font-semibold">Dismiss</button>
        </div>
      )}

      {/* KPIs + Official QR Download Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-[11px] text-slate-500">Total Releases</p>
            <p className="text-2xl font-bold text-[#082B59] dark:text-[#EAF4FF] tabular-nums">{stats?.totalReleases ?? releases.length}</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-[11px] text-slate-500">Published</p>
            <p className="text-2xl font-bold text-emerald-600 tabular-nums">{stats?.publishedReleases ?? 0}</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-[11px] text-slate-500">Total Downloads</p>
            <p className="text-2xl font-bold text-[#1178B9] tabular-nums">{stats?.totalDownloads ?? 0}</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-[11px] text-slate-500">Center Views</p>
            <p className="text-2xl font-bold text-[#082B59] dark:text-[#EAF4FF] tabular-nums">{stats?.totalPageViews ?? 0}</p>
          </div>
        </div>

        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center gap-4">
          {qrData?.pngDataUrl && (
            <img src={qrData.pngDataUrl} alt="Official Download QR" className="w-20 h-20 rounded-lg bg-white p-1 border shrink-0" />
          )}
          <div className="space-y-2 min-w-0 text-xs">
            <p className="font-bold text-[#15243A] dark:text-slate-100 flex items-center gap-1.5">
              <QrCode className="w-3.5 h-3.5 text-[#1178B9]" /> Official Download QR
            </p>
            <p className="text-[11px] text-slate-500 truncate">{qrData?.url || '/download'}</p>
            <div className="flex gap-2">
              <a
                href="/api/downloads/qr?format=png&download=1"
                download="7sunday-download-qr.png"
                className="px-2.5 py-1 rounded bg-[#1178B9] text-white font-semibold"
              >
                PNG
              </a>
              <a
                href="/api/downloads/qr?format=svg&download=1"
                download="7sunday-download-qr.svg"
                className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 font-semibold"
              >
                SVG
              </a>
            </div>
          </div>
        </div>
      </div>

      {!isSuperAdmin && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/20 p-4 text-xs text-amber-800 dark:text-amber-300">
          Only a Super Administrator can upload binary installers or modify release metadata.
        </div>
      )}

      {isSuperAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Upload Native Binary */}
          <form onSubmit={handleUploadBinary} className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-[#15243A] dark:text-slate-100 flex items-center gap-2">
              <Upload className="w-4 h-4 text-[#1178B9]" /> Upload Real App Installer Binary (Auto SHA-256)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Target Platform</label>
                <select
                  value={binPlatform}
                  onChange={(e) => setBinPlatform(e.target.value as AppPlatform)}
                  className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
                >
                  {BINARY_PLATFORMS.map((p) => (
                    <option key={p.value} value={p.value}>{p.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Release Title</label>
                <input
                  type="text"
                  required
                  value={binTitle}
                  onChange={(e) => setBinTitle(e.target.value)}
                  className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Version</label>
                <input
                  type="text"
                  required
                  value={binVersion}
                  onChange={(e) => setBinVersion(e.target.value)}
                  placeholder="1.0.0"
                  className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Channel & Min OS</label>
                <div className="flex gap-2">
                  <select
                    value={binChannel}
                    onChange={(e) => setBinChannel(e.target.value as AppReleaseChannel)}
                    className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-2"
                  >
                    <option value="stable">Stable</option>
                    <option value="beta">Beta</option>
                  </select>
                  <input
                    type="text"
                    value={binMinOs}
                    onChange={(e) => setBinMinOs(e.target.value)}
                    placeholder="Min OS (e.g. Android 9+)"
                    className="flex-1 min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Installer File (.apk, .exe, .msix, .dmg, .pkg, .appimage, .deb, .rpm, .zip)</label>
              <input
                type="file"
                accept=".apk,.exe,.msix,.dmg,.pkg,.appimage,.deb,.rpm,.zip"
                onChange={(e) => setBinFile(e.target.files?.[0] || null)}
                className="w-full text-xs"
              />
            </div>

            <textarea
              rows={2}
              value={binChangelog}
              onChange={(e) => setBinChangelog(e.target.value)}
              placeholder="Release notes / changelog..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3 py-2"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-4">
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={binLatest} onChange={(e) => setBinLatest(e.target.checked)} /> Latest
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={binRecommended} onChange={(e) => setBinRecommended(e.target.checked)} /> Recommended
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={binPublished} onChange={(e) => setBinPublished(e.target.checked)} /> Published
                </label>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-[#1178B9] hover:bg-[#0D6096] disabled:opacity-50 text-white font-semibold"
              >
                {busy ? 'Uploading...' : 'Upload & Publish Binary'}
              </button>
            </div>
          </form>

          {/* Store Links Form */}
          <form onSubmit={handleSaveStoreRelease} className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-[#15243A] dark:text-slate-100 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[#1178B9]" /> Register App Store / Play Store / External Link
            </h3>
            <select
              value={storePlatform}
              onChange={(e) => setStorePlatform(e.target.value as AppPlatform)}
              className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
            >
              {STORE_PLATFORMS.map((p) => (
                <option key={p.value} value={p.value}>{p.label}</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={storeTitle}
                onChange={(e) => setStoreTitle(e.target.value)}
                placeholder="Release Title"
                className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
              />
              <input
                type="text"
                required
                value={storeVersion}
                onChange={(e) => setStoreVersion(e.target.value)}
                placeholder="Version (1.0.0)"
                className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
              />
            </div>
            <input
              type="url"
              required
              value={storeUrl}
              onChange={(e) => setStoreUrl(e.target.value)}
              placeholder="https://play.google.com/store/apps/details?id=..."
              className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
            />
            <input
              type="text"
              value={storeMinOs}
              onChange={(e) => setStoreMinOs(e.target.value)}
              placeholder="Minimum OS (e.g. iOS 15.0+)"
              className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
            />
            <textarea
              rows={2}
              value={storeChangelog}
              onChange={(e) => setStoreChangelog(e.target.value)}
              placeholder="Store listing release notes..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3 py-2"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[40px] px-4 py-2 rounded-lg bg-[#082B59] hover:bg-[#1178B9] disabled:opacity-50 text-white font-semibold"
            >
              Save Store Release
            </button>
          </form>
        </div>
      )}

      {/* Existing Releases Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-sm font-bold text-[#15243A] dark:text-slate-100 flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[#1178B9]" /> Published & Draft App Releases ({releases.length})
          </span>
        </div>
        {releases.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">
            No installers or store URLs uploaded yet. Users can still install 7Sunday Ethiopia immediately as a cross-platform PWA.
          </p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-[#EAF4FF] dark:bg-slate-950 text-[#082B59] dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5">Release</th>
                <th className="px-4 py-2.5">Platform</th>
                <th className="px-4 py-2.5">Integrity</th>
                <th className="px-4 py-2.5">Downloads</th>
                <th className="px-4 py-2.5">Flags</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {releases.map((rel) => (
                <tr key={rel.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold">{rel.title} · v{rel.version}</p>
                    <p className="text-[11px] text-slate-500">{rel.releaseChannel} · {rel.fileName || rel.downloadUrl}</p>
                  </td>
                  <td className="px-4 py-3 font-mono">{rel.platform}</td>
                  <td className="px-4 py-3">
                    {rel.sha256 ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                        <ShieldCheck className="w-3.5 h-3.5" /> {rel.sha256.slice(0, 12)}...
                      </span>
                    ) : (
                      <span className="text-slate-400">External URL</span>
                    )}
                  </td>
                  <td className="px-4 py-3 tabular-nums font-bold">{rel.downloadCount}</td>
                  <td className="px-4 py-3 space-x-1">
                    {isSuperAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => toggleFlag(rel, 'published')}
                          className={`px-2 py-0.5 rounded font-medium ${rel.published ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-600'}`}
                        >
                          {rel.published ? 'Published' : 'Draft'}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleFlag(rel, 'isLatest')}
                          className={`px-2 py-0.5 rounded font-medium ${rel.isLatest ? 'bg-[#1178B9] text-white' : 'border border-slate-200'}`}
                        >
                          Latest
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleFlag(rel, 'isRecommended')}
                          className={`px-2 py-0.5 rounded font-medium ${rel.isRecommended ? 'bg-[#082B59] text-white' : 'border border-slate-200'}`}
                        >
                          Recommended
                        </button>
                      </>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                    <a
                      href={rel.downloadUrl}
                      target={rel.isUploadedFile ? undefined : '_blank'}
                      rel={rel.isUploadedFile ? undefined : 'noopener noreferrer'}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 hover:bg-[#EAF4FF]"
                    >
                      {rel.isUploadedFile ? <Download className="w-3 h-3" /> : <ExternalLink className="w-3 h-3" />}
                      Get
                    </a>
                    {isSuperAdmin && (
                      confirmDeleteId === rel.id ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDelete(rel.id)}
                            className="px-2 py-1 rounded bg-red-600 text-white"
                          >
                            Confirm <Check className="w-3 h-3 inline" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded border border-slate-200"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(rel.id)}
                          aria-label={`Delete ${rel.title}`}
                          className="p-1 text-red-600 hover:bg-red-50 rounded"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
