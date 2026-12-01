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
}
