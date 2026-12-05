// @vitest-environment node
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { createApp } from '../server';

const superAdminUser = {
  uid: 'sa-1',
  email: 'sevenjoel326@gmail.com',
  email_verified: true,
  name: 'Seven Joel (Super Admin)',
} as unknown as DecodedIdToken;

const customerUser = {
  uid: 'cust-1',
  email: 'buyer@client.et',
  email_verified: true,
  name: 'Abebe Buyer',
} as unknown as DecodedIdToken;

describe('Multi-Device Download Center, Releases & PWA Compliance Tests', () => {
  let tempDir: string;
  let app: ReturnType<typeof createApp>;

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), '7sunday-downloads-'));
    app = createApp({
      uploadDir: tempDir,
      authVerifier: async (token: string) => {
        if (token === 'sa-token') return superAdminUser;
        if (token === 'cust-token') return customerUser;
        throw new Error('Invalid token');
      },
    });
  });

  afterAll(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('enforces Super Admin RBAC and allowed installer extensions on POST /api/downloads/upload', async () => {
    const unauth = await request(app).post('/api/downloads/upload');
    expect(unauth.status).toBe(401);

    const custForbidden = await request(app)
      .post('/api/downloads/upload')
      .set('Authorization', 'Bearer cust-token')
      .field('platform', 'android')
      .field('title', '7Sunday Android')
      .field('version', '1.0.0')
      .attach('file', Buffer.from('PK\x03\x04dummy-apk'), '7sunday.apk');
    expect(custForbidden.status).toBe(403);

    const badExt = await request(app)
      .post('/api/downloads/upload')
      .set('Authorization', 'Bearer sa-token')
      .field('platform', 'linux')
      .field('title', 'Unsafe Script')
      .field('version', '1.0.0')
      .attach('file', Buffer.from('#!/bin/sh\nrm -rf /'), 'install.sh');
    expect(badExt.status).toBe(400);
    expect(badExt.body.error).toContain('Unsupported installer');
  });

  it('uploads binary installer, verifies server-computed SHA-256, serves file securely, and tracks downloads', async () => {
    const payload = Buffer.from('7Sunday-Ethiopia-Android-Binary-v2.1.0-Signed');
    const expectedSha = crypto.createHash('sha256').update(payload).digest('hex');

    const uploadRes = await request(app)
      .post('/api/downloads/upload')
      .set('Authorization', 'Bearer sa-token')
      .field('platform', 'android')
      .field('title', '7Sunday Ethiopia Android App')
      .field('version', '2.1.0')
      .field('releaseChannel', 'stable')
      .field('minOsVersion', 'Android 9.0+')
      .field('isLatest', 'true')
      .field('isRecommended', 'true')
      .field('published', 'true')
      .attach('file', payload, 'sevensunday-v2.1.0.apk');

    expect(uploadRes.status).toBe(200);
    const rel = uploadRes.body.release;
    expect(rel.platform).toBe('android');
    expect(rel.version).toBe('2.1.0');
    expect(rel.sha256).toBe(expectedSha);
    expect(rel.isUploadedFile).toBe(true);
    expect(rel.downloadUrl).toMatch(/^\/api\/downloads\/file\/rel_/);

    // Public listing includes published release
    const publicList = await request(app).get('/api/downloads/releases');
    expect(publicList.status).toBe(200);
    expect(publicList.body.releases.some((r: { id: string }) => r.id === rel.id)).toBe(true);

    // Downloading binary returns safe headers & exact bytes
    const fileRes = await request(app).get(rel.downloadUrl);
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers['x-content-type-options']).toBe('nosniff');
    expect(fileRes.headers['content-disposition']).toContain('attachment');
    expect(Buffer.compare(Buffer.from(fileRes.body), payload)).toBe(0);

    // Stats & downloadCount incremented
    const statsRes = await request(app)
      .get('/api/downloads/stats')
      .set('Authorization', 'Bearer sa-token');
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.totalDownloads).toBeGreaterThanOrEqual(1);
  });

  it('supports store release links, flag updates, deletion, and download tracking', async () => {
    const storeRes = await request(app)
      .post('/api/downloads/store-release')
      .set('Authorization', 'Bearer sa-token')
      .send({
        platform: 'ios',
        title: '7Sunday Ethiopia iOS App',
        version: '2.1.0',
        releaseChannel: 'stable',
        downloadUrl: 'https://apps.apple.com/app/sevensunday-ethiopia',
        isLatest: true,
        isRecommended: true,
        published: true,
      });
    expect(storeRes.status).toBe(200);
    const relId = storeRes.body.release.id;

    const patchRes = await request(app)
      .patch(`/api/downloads/releases/${relId}`)
      .set('Authorization', 'Bearer sa-token')
      .send({ published: false });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.release.published).toBe(false);

    // Public list omits unpublished release
    const publicList = await request(app).get('/api/downloads/releases');
    expect(publicList.body.releases.some((r: { id: string }) => r.id === relId)).toBe(false);

    // Track page view
    const trackRes = await request(app)
      .post('/api/downloads/track')
      .send({ platform: 'ios', isPageView: true });
    expect(trackRes.status).toBe(200);

    // Delete release
    const delRes = await request(app)
      .delete(`/api/downloads/releases/${relId}`)
      .set('Authorization', 'Bearer sa-token');
    expect(delRes.status).toBe(200);
  });

  it('generates official /download QR codes in JSON, SVG, and PNG formats', async () => {
    const jsonQr = await request(app).get('/api/downloads/qr');
    expect(jsonQr.status).toBe(200);
    expect(jsonQr.body.url).toMatch(/\/download$/);
    expect(jsonQr.body.pngDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(jsonQr.body.svg).toContain('<svg');

    const svgQr = await request(app).get('/api/downloads/qr?format=svg&download=1');
    expect(svgQr.status).toBe(200);
    expect(svgQr.headers['content-type']).toContain('image/svg+xml');
    expect(svgQr.headers['content-disposition']).toContain('7sunday-download-qr.svg');

    const pngQr = await request(app).get('/api/downloads/qr?format=png&download=1');
    expect(pngQr.status).toBe(200);
    expect(pngQr.headers['content-type']).toContain('image/png');
    expect(pngQr.headers['content-disposition']).toContain('7sunday-download-qr.png');
  });

  it('verifies required PWA icon assets and VitePWA manifest configuration', () => {
    const rootDir = process.cwd();
    const requiredAssets = [
      'public/pwa-192x192.png',
      'public/pwa-512x512.png',
      'public/pwa-maskable-512x512.png',
      'public/apple-touch-icon.png',
    ];
    for (const relPath of requiredAssets) {
      const fullPath = path.join(rootDir, relPath);
      expect(fs.existsSync(fullPath)).toBe(true);
      expect(fs.statSync(fullPath).size).toBeGreaterThan(100);
    }

    const viteConfig = fs.readFileSync(path.join(rootDir, 'vite.config.ts'), 'utf8');
    expect(viteConfig).toContain('VitePWA');
    expect(viteConfig).toContain('pwa-192x192.png');
    expect(viteConfig).toContain('pwa-512x512.png');

    const mainTsx = fs.readFileSync(path.join(rootDir, 'src/main.tsx'), 'utf8');
    expect(mainTsx).toContain("registerSW");
    expect(mainTsx).toContain("virtual:pwa-register");
  });

  it('serves real OS app packages (ZIP for Windows/macOS/Linux, mobileconfig for iOS, HTML launcher for Android)', async () => {
    const winRes = await request(app)
      .get('/api/downloads/app/windows?package=1')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(winRes.status).toBe(200);
    expect(winRes.headers['content-disposition']).toContain('7Sunday-Meet-Windows-App.zip');
    expect(winRes.headers['content-type']).toContain('application/zip');
    const winBuf = Buffer.isBuffer(winRes.body) ? winRes.body : Buffer.from(winRes.body);
    // Valid ZIP header (PK\x03\x04) and contains Windows launcher scripts
    expect(winBuf.subarray(0, 4).toString('binary')).toBe('PK\x03\x04');
    expect(winBuf.toString('utf8')).toContain('7Sunday-Meet.cmd');
    expect(winBuf.toString('utf8')).toContain('Install-Desktop-Shortcut.ps1');

    const macRes = await request(app).get('/api/downloads/app/macos?package=1');
    expect(macRes.status).toBe(200);
    expect(macRes.headers['content-disposition']).toContain('7Sunday-Meet-macOS-App.zip');

    const linuxRes = await request(app).get('/api/downloads/app/linux?package=1');
    expect(linuxRes.status).toBe(200);
    expect(linuxRes.headers['content-disposition']).toContain('7Sunday-Meet-Linux-App.zip');

    const iosRes = await request(app).get('/api/downloads/app/ios');
    expect(iosRes.status).toBe(200);
    expect(iosRes.headers['content-disposition']).toContain('7Sunday-Meet-iOS-App.mobileconfig');
    expect(iosRes.headers['content-type']).toContain('application/x-apple-aspen-config');
    expect(iosRes.text).toContain('com.apple.webClip.managed');
    expect(iosRes.text).toContain('7Sunday Meet');

    const androidDefaultRes = await request(app).get('/api/downloads/app/android');
    expect(androidDefaultRes.status).toBe(200);
    // Because an android APK was uploaded earlier in this suite, /api/downloads/app/android serves that real uploaded APK binary
    expect(androidDefaultRes.headers['content-disposition']).toContain('attachment');

    const androidPkgRes = await request(app).get('/api/downloads/app/android?package=1');
    expect(androidPkgRes.status).toBe(200);
    expect(androidPkgRes.headers['content-disposition']).toContain('7Sunday-Meet-Android-Launcher.html');

    const invalidRes = await request(app).get('/api/downloads/app/solaris');
    expect(invalidRes.status).toBe(400);
  });
});

