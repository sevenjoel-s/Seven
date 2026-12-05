import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';
import { AppPlatform, AppRelease, AppReleaseChannel } from '../src/types/domain';

export const ALLOWED_RELEASE_EXTENSIONS = new Set([
  '.apk',
  '.exe',
  '.msix',
  '.dmg',
  '.pkg',
  '.appimage',
  '.deb',
  '.rpm',
  '.zip',
]);

interface DownloadsStoreState {
  releases: AppRelease[];
  pageViews: number;
  platformClicks: Record<string, number>;
}

export class DownloadsService {
  private readonly storePath: string;
  private readonly releasesDir: string;
  private state: DownloadsStoreState;

  constructor(opts: { dataDir: string; uploadDir: string }) {
    fs.mkdirSync(opts.dataDir, { recursive: true });
    this.releasesDir = path.join(opts.uploadDir, 'releases');
    fs.mkdirSync(this.releasesDir, { recursive: true });
    this.storePath = path.join(opts.dataDir, 'downloads-store.json');
    this.state = this.loadOrInitState();
  }

  private loadOrInitState(): DownloadsStoreState {
    const initial: DownloadsStoreState = {
      releases: [],
      pageViews: 0,
      platformClicks: {},
    };
    if (fs.existsSync(this.storePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.storePath, 'utf8')) as Partial<DownloadsStoreState>;
        return {
          releases: Array.isArray(parsed.releases) ? parsed.releases : [],
          pageViews: typeof parsed.pageViews === 'number' ? parsed.pageViews : 0,
          platformClicks: parsed.platformClicks || {},
        };
      } catch {
        return initial;
      }
    }
    this.saveState(initial);
    return initial;
  }

  private saveState(state = this.state) {
    const tmp = `${this.storePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, this.storePath);
  }

  public listReleases(includeUnpublished = false): AppRelease[] {
    return this.state.releases
      .filter((r) => includeUnpublished || r.published)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  public getStats() {
    const totalDownloads = this.state.releases.reduce((s, r) => s + (r.downloadCount || 0), 0);
    return {
      totalReleases: this.state.releases.length,
      publishedReleases: this.state.releases.filter((r) => r.published).length,
      totalDownloads,
      pageViews: this.state.pageViews,
      platformClicks: this.state.platformClicks,
    };
  }

  public createBinaryRelease(params: {
    platform: AppPlatform;
    title: string;
    version: string;
    releaseChannel: AppReleaseChannel;
    minOsVersion?: string;
    changelog?: string;
    isLatest: boolean;
    isRecommended: boolean;
    published: boolean;
    originalFileName: string;
    fileBuffer: Buffer;
    createdBy: string;
  }): AppRelease {
    const rawExt = path.extname(params.originalFileName || '').toLowerCase();
    if (!ALLOWED_RELEASE_EXTENSIONS.has(rawExt)) {
      throw new Error(`Unsupported installer file extension: ${rawExt || 'none'}`);
    }
    const id = `rel_${crypto.randomUUID()}`;
    const safeBase = path
      .basename(params.originalFileName, rawExt)
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .slice(0, 80);
    const storedName = `${id}_${safeBase}${rawExt}`;
    const targetPath = path.resolve(this.releasesDir, storedName);
    if (!targetPath.startsWith(this.releasesDir + path.sep)) {
      throw new Error('Invalid release storage path.');
    }

    fs.writeFileSync(targetPath, params.fileBuffer);
    const sha256 = crypto.createHash('sha256').update(params.fileBuffer).digest('hex');
    const now = new Date().toISOString();

    if (params.isLatest) {
      this.state.releases.forEach((r) => {
        if (r.platform === params.platform && r.releaseChannel === params.releaseChannel) {
          r.isLatest = false;
        }
      });
    }

    const release: AppRelease = {
      id,
      platform: params.platform,
      title: params.title.trim().slice(0, 140),
      version: params.version.trim().slice(0, 40),
      releaseChannel: params.releaseChannel,
      downloadUrl: `/api/downloads/file/${storedName}`,
      isUploadedFile: true,
      fileName: storedName,
      fileSizeBytes: params.fileBuffer.length,
      sha256,
      ...(params.minOsVersion?.trim() ? { minOsVersion: params.minOsVersion.trim().slice(0, 80) } : {}),
      ...(params.changelog?.trim() ? { changelog: params.changelog.trim().slice(0, 2000) } : {}),
      releaseDate: now.slice(0, 10),
      isLatest: params.isLatest,
      isRecommended: params.isRecommended,
      published: params.published,
      downloadCount: 0,
      createdBy: params.createdBy,
      createdAt: now,
      updatedAt: now,
    };

    this.state.releases.unshift(release);
    this.saveState();
    return release;
  }

  public createOrUpdateStoreRelease(params: {
    id?: string;
    platform: AppPlatform;
    title: string;
    version: string;
    releaseChannel: AppReleaseChannel;
    downloadUrl: string;
    minOsVersion?: string;
    changelog?: string;
    isLatest: boolean;
    isRecommended: boolean;
    published: boolean;
    createdBy: string;
  }): AppRelease {
    if (!/^https?:\/\//i.test(params.downloadUrl.trim())) {
      throw new Error('Store / release download URL must start with https:// or http://');
    }
    const now = new Date().toISOString();

    if (params.id) {
      const cur = this.state.releases.find((r) => r.id === params.id);
      if (!cur) throw new Error('Release not found.');
      if (params.isLatest) {
        this.state.releases.forEach((r) => {
          if (r.platform === params.platform && r.releaseChannel === params.releaseChannel && r.id !== cur.id) {
            r.isLatest = false;
          }
        });
      }
      cur.platform = params.platform;
      cur.title = params.title.trim().slice(0, 140);
      cur.version = params.version.trim().slice(0, 40);
      cur.releaseChannel = params.releaseChannel;
      cur.downloadUrl = params.downloadUrl.trim().slice(0, 500);
      cur.minOsVersion = params.minOsVersion?.trim().slice(0, 80);
      cur.changelog = params.changelog?.trim().slice(0, 2000);
      cur.isLatest = params.isLatest;
      cur.isRecommended = params.isRecommended;
      cur.published = params.published;
      cur.updatedAt = now;
      this.saveState();
      return cur;
    }

    if (params.isLatest) {
      this.state.releases.forEach((r) => {
        if (r.platform === params.platform && r.releaseChannel === params.releaseChannel) {
          r.isLatest = false;
        }
      });
    }

    const created: AppRelease = {
      id: `rel_${crypto.randomUUID()}`,
      platform: params.platform,
      title: params.title.trim().slice(0, 140),
      version: params.version.trim().slice(0, 40),
      releaseChannel: params.releaseChannel,
      downloadUrl: params.downloadUrl.trim().slice(0, 500),
      isUploadedFile: false,
      ...(params.minOsVersion?.trim() ? { minOsVersion: params.minOsVersion.trim().slice(0, 80) } : {}),
      ...(params.changelog?.trim() ? { changelog: params.changelog.trim().slice(0, 2000) } : {}),
      releaseDate: now.slice(0, 10),
      isLatest: params.isLatest,
      isRecommended: params.isRecommended,
      published: params.published,
      downloadCount: 0,
      createdBy: params.createdBy,
      createdAt: now,
      updatedAt: now,
    };

    this.state.releases.unshift(created);
    this.saveState();
    return created;
  }

  public updateReleaseFlags(
    releaseId: string,
    patch: Partial<Pick<AppRelease, 'published' | 'isLatest' | 'isRecommended' | 'changelog' | 'version'>>
  ): AppRelease {
    const rel = this.state.releases.find((r) => r.id === releaseId);
    if (!rel) throw new Error('Release not found.');
    if (patch.isLatest) {
      this.state.releases.forEach((r) => {
        if (r.platform === rel.platform && r.releaseChannel === rel.releaseChannel) r.isLatest = false;
      });
    }
    if (typeof patch.published === 'boolean') rel.published = patch.published;
    if (typeof patch.isLatest === 'boolean') rel.isLatest = patch.isLatest;
    if (typeof patch.isRecommended === 'boolean') rel.isRecommended = patch.isRecommended;
    if (typeof patch.changelog === 'string') rel.changelog = patch.changelog.slice(0, 2000);
    if (typeof patch.version === 'string' && patch.version.trim()) rel.version = patch.version.trim().slice(0, 40);
    rel.updatedAt = new Date().toISOString();
    this.saveState();
    return rel;
  }

  public deleteRelease(releaseId: string) {
    const rel = this.state.releases.find((r) => r.id === releaseId);
    if (!rel) throw new Error('Release not found.');
    if (rel.isUploadedFile && rel.fileName) {
      const filePath = path.resolve(this.releasesDir, path.basename(rel.fileName));
      if (filePath.startsWith(this.releasesDir + path.sep) && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
    this.state.releases = this.state.releases.filter((r) => r.id !== releaseId);
    this.saveState();
  }

  public resolveReleaseFile(filename: string): { filePath: string; release?: AppRelease } | null {
    const safeName = path.basename(filename || '');
    if (!/^[a-zA-Z0-9_.-]+$/.test(safeName)) return null;
    const filePath = path.resolve(this.releasesDir, safeName);
    if (!filePath.startsWith(this.releasesDir + path.sep) || !fs.existsSync(filePath)) return null;
    const rel = this.state.releases.find((r) => r.fileName === safeName);
    return { filePath, release: rel };
  }

  public trackDownload(params: { releaseId?: string; platform?: string; isPageView?: boolean }) {
    if (params.isPageView) {
      this.state.pageViews += 1;
    }
    if (params.platform) {
      this.state.platformClicks[params.platform] = (this.state.platformClicks[params.platform] || 0) + 1;
    }
    if (params.releaseId) {
      const rel = this.state.releases.find((r) => r.id === params.releaseId);
      if (rel) {
        rel.downloadCount = (rel.downloadCount || 0) + 1;
      }
    }
    this.saveState();
  }

  public async generateQrCode(targetUrl: string): Promise<{ url: string; pngDataUrl: string; svg: string }> {
    const pngDataUrl = await QRCode.toDataURL(targetUrl, {
      width: 512,
      margin: 2,
      color: { dark: '#082B59', light: '#FFFFFF' },
    });
    const svg = await QRCode.toString(targetUrl, {
      type: 'svg',
      width: 512,
      margin: 2,
      color: { dark: '#082B59', light: '#FFFFFF' },
    });
    return { url: targetUrl, pngDataUrl, svg };
  }

  public findLatestUploadedBinaryForOs(
    osTarget: 'windows' | 'macos' | 'linux' | 'ios' | 'android'
  ): { filePath: string; release: AppRelease } | null {
    const platformMap: Record<string, AppPlatform[]> = {
      windows: ['windows_exe', 'windows_msix'],
      macos: ['macos_dmg', 'macos_pkg'],
      linux: ['linux_appimage', 'linux_deb', 'linux_rpm'],
      android: ['android_apk'],
      ios: [],
    };
    const matchingPlatforms = platformMap[osTarget] || [];
    if (matchingPlatforms.length === 0) return null;

    const candidates = this.state.releases
      .filter((r) => r.published && r.isUploadedFile && r.fileName && matchingPlatforms.includes(r.platform))
      .sort((a, b) => {
        if (a.isRecommended !== b.isRecommended) return a.isRecommended ? -1 : 1;
        if (a.isLatest !== b.isLatest) return a.isLatest ? -1 : 1;
        return b.updatedAt.localeCompare(a.updatedAt);
      });

    for (const rel of candidates) {
      const resolved = this.resolveReleaseFile(rel.fileName!);
      if (resolved) {
        return { filePath: resolved.filePath, release: rel };
      }
    }
    return null;
  }

  public buildOsAppPackage(
    target: 'windows' | 'macos' | 'linux' | 'ios' | 'android',
    origin: string
  ): { filename: string; contentType: string; buffer: Buffer } {
    const cleanOrigin = origin.replace(/\/+$/, '');
    const appTitle = '7Sunday Meet';

    if (target === 'windows') {
      const cmdContent = [
        '@echo off',
        `title ${appTitle} - Seven Sunday Ethiopia`,
        `set "APP_URL=${cleanOrigin}/"`,
        'for %%B in (',
        '  "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"',
        '  "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"',
        '  "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"',
        '  "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"',
        '  "%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe"',
        ') do (',
        '  if exist %%B (',
        '    start "" %%B --app="%APP_URL%"',
        '    exit /b 0',
        '  )',
        ')',
        'start "" "%APP_URL%"',
        '',
      ].join('\r\n');

      const ps1Content = [
        `$AppUrl = "${cleanOrigin}/"`,
        '$Desktop = [Environment]::GetFolderPath("Desktop")',
        '$Programs = Join-Path ([Environment]::GetFolderPath("Programs")) "7Sunday Meet"',
        'New-Item -ItemType Directory -Force -Path $Programs | Out-Null',
        '$Browser = @(',
        '  "$env:ProgramFiles(x86)\\Microsoft\\Edge\\Application\\msedge.exe",',
        '  "$env:ProgramFiles\\Microsoft\\Edge\\Application\\msedge.exe",',
        '  "$env:ProgramFiles\\Google\\Chrome\\Application\\chrome.exe",',
        '  "$env:LocalAppData\\Google\\Chrome\\Application\\chrome.exe"',
        ') | Where-Object { Test-Path $_ } | Select-Object -First 1',
        '$Shell = New-Object -ComObject WScript.Shell',
        'foreach ($Dir in @($Desktop, $Programs)) {',
        '  $Shortcut = $Shell.CreateShortcut((Join-Path $Dir "7Sunday Meet.lnk"))',
        '  if ($Browser) {',
        '    $Shortcut.TargetPath = $Browser',
        '    $Shortcut.Arguments = "--app=$AppUrl"',
        '    $Shortcut.IconLocation = "$Browser,0"',
        '  } else {',
        '    $Shortcut.TargetPath = $AppUrl',
        '  }',
        '  $Shortcut.Description = "7Sunday Meet — Seven Sunday Ethiopia"',
        '  $Shortcut.Save()',
        '}',
        'Write-Host "7Sunday Meet desktop and Start Menu shortcuts installed."',
        'if ($Browser) { Start-Process $Browser "--app=$AppUrl" } else { Start-Process $AppUrl }',
        '',
      ].join('\r\n');

      const readme = [
        '7Sunday Meet — Windows Desktop App Package',
        'Seven Sunday Manufacturing and Trading PLC',
        `App Origin: ${cleanOrigin}/`,
        '',
        'Option 1 (Instant App Window):',
        '  Double-click 7Sunday-Meet.cmd to open 7Sunday Meet in a dedicated app window.',
        '',
        'Option 2 (Install Desktop & Start Menu Shortcuts):',
        '  Right-click Install-Desktop-Shortcut.ps1 -> Run with PowerShell.',
        '',
      ].join('\r\n');

      return {
        filename: '7Sunday-Meet-Windows-App.zip',
        contentType: 'application/zip',
        buffer: buildStoreZip([
          { name: '7Sunday-Meet.cmd', content: cmdContent },
          { name: 'Install-Desktop-Shortcut.ps1', content: ps1Content },
          { name: 'README.txt', content: readme },
        ]),
      };
    }

    if (target === 'macos') {
      const commandScript = [
        '#!/bin/bash',
        `APP_URL="${cleanOrigin}/"`,
        'if [ -d "/Applications/Google Chrome.app" ]; then',
        '  open -na "Google Chrome" --args --app="$APP_URL"',
        'elif [ -d "/Applications/Microsoft Edge.app" ]; then',
        '  open -na "Microsoft Edge" --args --app="$APP_URL"',
        'else',
        '  open "$APP_URL"',
        'fi',
        '',
      ].join('\n');

      const readme = [
        '7Sunday Meet — macOS Desktop App Package',
        'Seven Sunday Manufacturing and Trading PLC',
        `App Origin: ${cleanOrigin}/`,
        '',
        '1. Extract this archive and double-click 7Sunday-Meet.command.',
        '2. Or open in Safari 17+ and choose File -> Add to Dock.',
        '',
      ].join('\n');

      return {
        filename: '7Sunday-Meet-macOS-App.zip',
        contentType: 'application/zip',
        buffer: buildStoreZip([
          { name: '7Sunday-Meet.command', content: commandScript, mode: 0o755 },
          { name: 'README.txt', content: readme },
        ]),
      };
    }

    if (target === 'linux') {
      const desktopEntry = [
        '[Desktop Entry]',
        'Version=1.0',
        'Type=Application',
        'Name=7Sunday Meet',
        'Comment=Seven Sunday Manufacturing and Trading PLC — Customer & Enterprise Portal',
        `Exec=sh -c 'if command -v google-chrome >/dev/null 2>&1; then exec google-chrome --app="${cleanOrigin}/"; elif command -v chromium >/dev/null 2>&1; then exec chromium --app="${cleanOrigin}/"; elif command -v chromium-browser >/dev/null 2>&1; then exec chromium-browser --app="${cleanOrigin}/"; else exec xdg-open "${cleanOrigin}/"; fi'`,
        'Terminal=false',
        'Categories=Network;Office;',
        'StartupNotify=true',
        '',
      ].join('\n');

      const installSh = [
        '#!/usr/bin/env bash',
        'set -e',
        'mkdir -p "$HOME/.local/share/applications"',
        'SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"',
        'cp "$SCRIPT_DIR/7sunday-meet.desktop" "$HOME/.local/share/applications/7sunday-meet.desktop"',
        'chmod +x "$HOME/.local/share/applications/7sunday-meet.desktop"',
        'echo "Installed 7Sunday Meet application launcher."',
        `if command -v google-chrome >/dev/null 2>&1; then nohup google-chrome --app="${cleanOrigin}/" >/dev/null 2>&1 &`,
        `elif command -v chromium >/dev/null 2>&1; then nohup chromium --app="${cleanOrigin}/" >/dev/null 2>&1 &`,
        `else nohup xdg-open "${cleanOrigin}/" >/dev/null 2>&1 & fi`,
        '',
      ].join('\n');

      const readme = [
        '7Sunday Meet — Linux Desktop App Package',
        `App Origin: ${cleanOrigin}/`,
        '',
        'Run: bash install-7sunday-meet.sh',
        'This installs 7sunday-meet.desktop into ~/.local/share/applications and launches the standalone app window.',
        '',
      ].join('\n');

      return {
        filename: '7Sunday-Meet-Linux-App.zip',
        contentType: 'application/zip',
        buffer: buildStoreZip([
          { name: '7sunday-meet.desktop', content: desktopEntry, mode: 0o755 },
          { name: 'install-7sunday-meet.sh', content: installSh, mode: 0o755 },
          { name: 'README.txt', content: readme },
        ]),
      };
    }

    if (target === 'ios') {
      const iconPath = path.resolve(process.cwd(), 'public', 'apple-touch-icon.png');
      const iconBase64 = fs.existsSync(iconPath) ? fs.readFileSync(iconPath).toString('base64') : '';
      const escapedOrigin = cleanOrigin
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const clipUuid = crypto.createHash('md5').update(`${cleanOrigin}:webclip`).digest('hex');
      const profileUuid = crypto.createHash('md5').update(`${cleanOrigin}:profile`).digest('hex');
      const formatUuid = (hex: string) =>
        `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`.toUpperCase();

      const mobileconfig = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>FullScreen</key>
      <true/>
      ${iconBase64 ? `<key>Icon</key>\n      <data>${iconBase64}</data>` : ''}
      <key>IsRemovable</key>
      <true/>
      <key>Label</key>
      <string>7Sunday Meet</string>
      <key>PayloadDescription</key>
      <string>Installs 7Sunday Meet Home Screen App</string>
      <key>PayloadDisplayName</key>
      <string>7Sunday Meet</string>
      <key>PayloadIdentifier</key>
      <string>com.sevensunday.ethiopia.webclip</string>
      <key>PayloadType</key>
      <string>com.apple.webClip.managed</string>
      <key>PayloadUUID</key>
      <string>${formatUuid(clipUuid)}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>Precomposed</key>
      <true/>
      <key>URL</key>
      <string>${escapedOrigin}/</string>
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>Seven Sunday Ethiopia official Home Screen app profile for iPhone and iPad.</string>
  <key>PayloadDisplayName</key>
  <string>7Sunday Meet App</string>
  <key>PayloadIdentifier</key>
  <string>com.sevensunday.ethiopia.profile</string>
  <key>PayloadOrganization</key>
  <string>Seven Sunday Manufacturing and Trading PLC</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>${formatUuid(profileUuid)}</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
`;

      return {
        filename: '7Sunday-Meet-iOS-App.mobileconfig',
        contentType: 'application/x-apple-aspen-config; charset=utf-8',
        buffer: Buffer.from(mobileconfig, 'utf8'),
      };
    }

    // Android standalone web launcher HTML (triggers direct install & launch when opened on Android/Chrome)
    const androidLauncherHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Install 7Sunday Meet Android App</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #082B59; color: #fff; margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; }
    .card { max-width: 420px; width: 100%; background: #fff; color: #15243A; border-radius: 16px; padding: 28px; box-shadow: 0 20px 50px rgba(0,0,0,.3); }
    h1 { margin: 0 0 8px; font-size: 20px; color: #082B59; }
    p { font-size: 14px; line-height: 1.5; color: #293858; }
    a.btn { display: block; text-align: center; background: #1178B9; color: #fff; text-decoration: none; font-weight: 700; padding: 14px 18px; border-radius: 10px; margin-top: 16px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>7Sunday Meet for Android</h1>
    <p>Open 7Sunday Meet in Google Chrome on Android and tap <strong>Install App</strong> (or Chrome Menu &rarr; <strong>Add to Home screen</strong>) to install the real standalone WebAPK app on your phone.</p>
    <a class="btn" href="${cleanOrigin}/?install=1">Open &amp; Install 7Sunday Meet</a>
  </div>
</body>
</html>
`;

    return {
      filename: '7Sunday-Meet-Android-Launcher.html',
      contentType: 'text/html; charset=utf-8',
      buffer: Buffer.from(androidLauncherHtml, 'utf8'),
    };
  }
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoreZip(entries: Array<{ name: string; content: string | Buffer; mode?: number }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = typeof entry.content === 'string' ? Buffer.from(entry.content, 'utf8') : entry.content;
    const crc = crc32(dataBuf);
    const externalAttr = entry.mode ? ((entry.mode & 0xffff) << 16) >>> 0 : 0;

    // Local file header (30 bytes + name)
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 flag
    local.writeUInt16LE(0, 8); // compression: store
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    localParts.push(local, nameBuf, dataBuf);

    // Central directory header (46 bytes + name)
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4); // version made by (Unix)
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0x0800, 8); // UTF-8 flag
    central.writeUInt16LE(0, 10); // store
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(externalAttr, 38);
    central.writeUInt32LE(offset, 42);

    centralParts.push(central, nameBuf);
    offset += local.length + nameBuf.length + dataBuf.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

