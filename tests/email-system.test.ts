// @vitest-environment node
import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { createApp } from '../server';
import type { CustomEmailTransport } from '../server/emailService';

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

describe('Email Verification & Admin Email Management System Tests', () => {
  let tempDir: string;
  let app: ReturnType<typeof createApp>;
  let transportShouldFail = false;
  let sentCount = 0;
  const sentMessages: Array<{ to: string; subject: string; html: string; text: string }> = [];

  const mockTransport: CustomEmailTransport = async ({ provider, to, subject, html, text }) => {
    if (transportShouldFail) {
      return {
        accepted: false,
        provider: provider.provider,
        error: 'Simulated SMTP temporary failure',
      };
    }
    sentCount += 1;
    sentMessages.push({ to, subject, html, text });
    return {
      accepted: true,
      provider: provider.provider,
      providerMessageId: `msg_${sentCount}`,
    };
  };

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), '7sunday-email-'));
    app = createApp({
      uploadDir: tempDir,
      authVerifier: async (token: string) => {
        if (token === 'sa-token') return superAdminUser;
        if (token === 'cust-token') return customerUser;
        throw new Error('Invalid token');
      },
      emailTransport: mockTransport,
    });
  });

  afterAll(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('encrypts SMTP/API secrets at rest and masks them in GET /api/email/providers', async () => {
    const forbidden = await request(app)
      .put('/api/email/providers')
      .set('Authorization', 'Bearer cust-token')
      .send({ activeProvider: 'resend' });
    expect(forbidden.status).toBe(403);

    const saveRes = await request(app)
      .put('/api/email/providers')
      .set('Authorization', 'Bearer sa-token')
      .send({
        activeProvider: 'resend',
        providerConfig: {
          provider: 'resend',
          enabled: true,
          fromName: 'Seven Sunday Ethiopia',
          fromEmail: 'no-reply@sevensundayethiopia.com',
          replyToEmail: 'support@sevensundayethiopia.com',
          secret: 're_live_super_secret_token_987654',
        },
      });
    expect(saveRes.status).toBe(200);
    const resendCfg = saveRes.body.providers.find((p: { provider: string }) => p.provider === 'resend');
    expect(resendCfg.hasSecret).toBe(true);
    expect(resendCfg.maskedSecret).toBeDefined();
    expect(JSON.stringify(saveRes.body)).not.toContain('re_live_super_secret_token_987654');

    const getRes = await request(app)
      .get('/api/email/providers')
      .set('Authorization', 'Bearer sa-token');
    expect(getRes.status).toBe(200);
    expect(JSON.stringify(getRes.body)).not.toContain('re_live_super_secret_token_987654');

    // Verify encrypted store file on disk does not contain plaintext secret
    const storeRaw = fs.readFileSync(path.join(tempDir, '_data', 'email-store.json'), 'utf8');
    expect(storeRaw).not.toContain('re_live_super_secret_token_987654');
  });

  it('issues one-time SHA-256 verification tokens, enforces 60s cooldown, and rejects reuse', async () => {
    const first = await request(app)
      .post('/api/email/verification/send')
      .set('Authorization', 'Bearer cust-token')
      .send({ email: 'buyer@client.et', fullName: 'Abebe Buyer' });
    expect(first.status).toBe(200);
    expect(first.body.sent).toBe(true);
    expect(typeof first.body.devToken).toBe('string');

    // Rapid second request should trigger 60s cooldown (HTTP 429)
    const cooldownRes = await request(app)
      .post('/api/email/verification/send')
      .set('Authorization', 'Bearer cust-token')
      .send({ email: 'buyer@client.et', fullName: 'Abebe Buyer' });
    expect(cooldownRes.status).toBe(429);
    expect(cooldownRes.body.cooldownRemainingSeconds).toBeGreaterThan(0);

    // Verify token succeeds once
    const verifyRes = await request(app)
      .post('/api/email/verification/verify')
      .send({ token: first.body.devToken });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.verified).toBe(true);
    expect(verifyRes.body.email).toBe('buyer@client.et');

    // Reusing the same token must fail
    const reuseRes = await request(app)
      .post('/api/email/verification/verify')
      .send({ token: first.body.devToken });
    expect(reuseRes.status).toBe(400);
    expect(reuseRes.body.verified).toBe(false);
  });

  it('protects against account enumeration on password reset and allows one-time confirmation', async () => {
    const existing = await request(app)
      .post('/api/email/password-reset/request')
      .send({ email: 'buyer@client.et' });
    const unknown = await request(app)
      .post('/api/email/password-reset/request')
      .send({ email: 'nonexistent-person@nowhere.et' });

    expect(existing.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(existing.body.message).toBe(unknown.body.message);

    const confirm = await request(app)
      .post('/api/email/password-reset/confirm')
      .send({ token: existing.body.devToken });
    expect(confirm.status).toBe(200);
    expect(confirm.body.valid).toBe(true);

    const confirmReuse = await request(app)
      .post('/api/email/password-reset/confirm')
      .send({ token: existing.body.devToken });
    expect(confirmReuse.status).toBe(400);
  });

  it('validates required template placeholders on transactional emails', async () => {
    const missing = await request(app)
      .post('/api/email/send-transactional')
      .set('Authorization', 'Bearer cust-token')
      .send({
        templateKey: 'order_confirmation',
        to: 'buyer@client.et',
        variables: { order_total: '4500.00' }, // missing order_number
      });
    expect(missing.status).toBe(400);
    expect(missing.body.error).toContain('order_number');

    const ok = await request(app)
      .post('/api/email/send-transactional')
      .set('Authorization', 'Bearer cust-token')
      .send({
        templateKey: 'order_confirmation',
        to: 'buyer@client.et',
        variables: { order_number: 'ORD-7S-1009', payment_amount: '4500.00' },
      });
    expect(ok.status).toBe(200);
    expect(ok.body.log.status).toBe('accepted');
  });

  it('dispatches batch campaigns with deduplication and unsubscribe suppression, handles retries, webhooks, and analytics', async () => {
    // Unsubscribe one email
    const unsub = await request(app)
      .post('/api/email/unsubscribe')
      .send({ email: 'optout@client.et' });
    expect(unsub.status).toBe(200);

    // Create campaign
    const cmpRes = await request(app)
      .post('/api/email/campaigns')
      .set('Authorization', 'Bearer sa-token')
      .send({
        name: 'Q4 Industrial Catalog Launch',
        subject: 'New Equipment Arrivals at {{company_name}}',
        htmlBody: '<p>Hello {{user_name}}, check our new catalog.</p>',
        textBody: 'Hello {{user_name}}, check our new catalog.',
        group: 'all',
      });
    expect(cmpRes.status).toBe(200);
    const campaignId = cmpRes.body.campaign.id;

    // Dispatch with duplicates + unsubscribed address
    const dispatchRes = await request(app)
      .post(`/api/email/campaigns/${campaignId}/dispatch`)
      .set('Authorization', 'Bearer sa-token')
      .send({
        recipients: [
          { email: 'vip1@client.et', fullName: 'VIP One' },
          { email: 'VIP1@client.et', fullName: 'VIP Duplicate' },
          { email: 'optout@client.et', fullName: 'Opted Out' },
        ],
      });
    expect(dispatchRes.status).toBe(200);
    expect(dispatchRes.body.campaign.status).toBe('completed');
    // vip1 + buyer@client.et (subscribed earlier from verification) — optout suppressed & duplicate deduped
    expect(dispatchRes.body.campaign.sentCount).toBeGreaterThanOrEqual(2);
    expect(sentMessages.some((m) => m.to === 'optout@client.et')).toBe(false);

    // Simulate failed email + retry
    transportShouldFail = true;
    const failSend = await request(app)
      .post('/api/email/test-send')
      .set('Authorization', 'Bearer sa-token')
      .send({ to: 'retry-target@client.et', subject: 'Retry Test' });
    expect(failSend.status).toBe(200);
    expect(failSend.body.log.status).toBe('failed');

    transportShouldFail = false;
    const retryRes = await request(app)
      .post(`/api/email/logs/${failSend.body.log.id}/retry`)
      .set('Authorization', 'Bearer sa-token');
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.log.status).toBe('accepted');
    expect(retryRes.body.log.attempts).toBe(2);

    // Webhook updates status to delivered & opened
    const webhookRes = await request(app)
      .post('/api/email/webhooks/resend')
      .send([
        { event: 'delivered', messageId: retryRes.body.log.providerMessageId, email: 'retry-target@client.et' },
        { event: 'opened', messageId: retryRes.body.log.providerMessageId, email: 'retry-target@client.et' },
      ]);
    expect(webhookRes.status).toBe(200);
    expect(webhookRes.body.updated).toBe(2);

    // Analytics reflects verified users, opened count, and unsubscribed count
    const analyticsRes = await request(app)
      .get('/api/email/analytics?granularity=daily')
      .set('Authorization', 'Bearer sa-token');
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.totalSent).toBeGreaterThanOrEqual(4);
    expect(analyticsRes.body.opened).toBeGreaterThanOrEqual(1);
    expect(analyticsRes.body.unsubscribed).toBeGreaterThanOrEqual(1);
    expect(analyticsRes.body.verifiedUsers).toBeGreaterThanOrEqual(1);
  });
});
