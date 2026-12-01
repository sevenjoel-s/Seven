import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import {
  EmailAnalyticsSummary,
  EmailAutomationRule,
  EmailAutomationTrigger,
  EmailCampaign,
  EmailDeliveryLog,
  EmailDeliveryStatus,
  EmailProviderConfigPublic,
  EmailProviderType,
  EmailSubscriber,
  EmailSystemSettings,
  EmailTemplate,
  EmailVerificationReportItem,
} from '../src/types/domain';

export interface ProviderSecretRecord {
  provider: EmailProviderType;
  label: string;
  enabled: boolean;
  fromName: string;
  fromEmail: string;
  replyToEmail: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpEncryption?: 'tls' | 'ssl' | 'starttls' | 'none';
  smtpUsername?: string;
  mailgunDomain?: string;
  sesRegion?: string;
  encryptedSecret?: string; // AES-256-GCM serialized iv:tag:ciphertext
  lastTestedAt?: string;
  lastTestStatus?: 'ok' | 'error';
  lastTestMessage?: string;
}

interface VerificationTokenRecord {
  id: string;
  tokenHash: string;
  purpose: 'email_verification' | 'password_reset';
  uid: string;
  email: string;
  pendingNewEmail?: string;
  expiresAt: string;
  usedAt?: string;
  createdAt: string;
}

interface QueuedEmailJob {
  id: string;
  logId: string;
  to: string;
  toName?: string;
  uid?: string;
  subject: string;
  html: string;
  text: string;
  templateKey?: string;
  campaignId?: string;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: number;
}

interface EmailStoreState {
  settings: EmailSystemSettings;
  providers: Record<EmailProviderType, ProviderSecretRecord>;
  templates: EmailTemplate[];
  campaigns: EmailCampaign[];
  subscribers: EmailSubscriber[];
  logs: EmailDeliveryLog[];
  verifications: EmailVerificationReportItem[];
  tokens: VerificationTokenRecord[];
  automationRules: EmailAutomationRule[];
  campaignSentKeys: Record<string, string[]>; // campaignId -> normalized emails sent
}

export interface EmailSendRequest {
  to: string;
  toName?: string;
  uid?: string;
  subject: string;
  html: string;
  text: string;
  templateKey?: string;
  campaignId?: string;
  isMarketing?: boolean;
  forceProvider?: EmailProviderType;
  maxAttempts?: number;
}

export interface EmailTransportOutcome {
  accepted: boolean;
  provider: EmailProviderType;
  providerMessageId?: string;
  error?: string;
}

export type CustomEmailTransport = (params: {
  provider: ProviderSecretRecord;
  secret: string;
  to: string;
  subject: string;
  html: string;
  text: string;
}) => Promise<EmailTransportOutcome>;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function maskSecret(secret: string): string {
  if (!secret) return '';
  if (secret.length <= 6) return '••••••';
  return `${secret.slice(0, 3)}••••••${secret.slice(-3)}`;
}

export function extractPlaceholders(content: string): string[] {
  const matches = content.match(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g) || [];
  return Array.from(
    new Set(matches.map((m) => m.replace(/\{\{|\}\}/g, '').trim()))
  );
}

export function applyTemplatePlaceholders(
  raw: string,
  variables: Record<string, string | number | undefined>
): string {
  return raw.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_full, key: string) => {
    const val = variables[key];
    return val !== undefined && val !== null ? String(val) : '';
  });
}

export function wrapBrandedEmailHtml(opts: {
  title: string;
  bodyHtml: string;
  companyName: string;
  websiteUrl: string;
  supportEmail: string;
  privacyUrl: string;
  termsUrl: string;
  unsubscribeUrl?: string;
  bannerUrl?: string;
}): string {
  const baseUrl = (opts.websiteUrl || 'https://sevensundayethiopia.com').replace(/\/+$/, '');
  const logoUrl = `${baseUrl}/assets/aistudio/seven_sunday_app_icon_crcle-removebg-preview_d14ccd7b.png`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(opts.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F5F8FC;font-family:'DM Sans',Arial,Helvetica,sans-serif;color:#15243A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F5F8FC;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="background-color:#082B59;padding:20px 24px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="vertical-align:middle;">
                    <img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(opts.companyName)}" width="40" height="40" style="border-radius:50%;background:#FFFFFF;padding:2px;vertical-align:middle;margin-right:10px;" />
                    <span style="font-size:16px;font-weight:700;color:#FFFFFF;vertical-align:middle;">${escapeHtml(opts.companyName)}</span>
                  </td>
                  <td align="right" style="vertical-align:middle;font-size:11px;color:#EAF4FF;letter-spacing:0.6px;text-transform:uppercase;">
                    7Sunday Ethiopia
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          ${
            opts.bannerUrl
              ? `<tr><td><img src="${escapeHtml(opts.bannerUrl)}" alt="" style="display:block;width:100%;max-height:220px;object-fit:cover;" /></td></tr>`
              : ''
          }
          <tr>
            <td style="padding:28px 24px;font-size:14px;line-height:1.65;color:#293858;">
              ${opts.bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="background-color:#EAF4FF;padding:18px 24px;font-size:12px;color:#293858;border-top:1px solid #D5E6FA;">
              <p style="margin:0 0 6px;">Need assistance? Contact <a href="mailto:${escapeHtml(opts.supportEmail)}" style="color:#1178B9;font-weight:600;text-decoration:none;">${escapeHtml(opts.supportEmail)}</a></p>
              <p style="margin:0;font-size:11px;color:#475569;">
                &copy; ${new Date().getFullYear()} ${escapeHtml(opts.companyName)} &middot;
                <a href="${escapeHtml(opts.privacyUrl)}" style="color:#1178B9;text-decoration:none;">Privacy Policy</a> &middot;
                <a href="${escapeHtml(opts.termsUrl)}" style="color:#1178B9;text-decoration:none;">Terms</a>
                ${
                  opts.unsubscribeUrl
                    ? ` &middot; <a href="${escapeHtml(opts.unsubscribeUrl)}" style="color:#1178B9;text-decoration:none;">Unsubscribe</a>`
                    : ''
                }
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildDefaultTemplates(now: string): EmailTemplate[] {
  const defs: Array<{
    key: string;
    name: string;
    category: EmailTemplate['category'];
    subject: string;
    requiredPlaceholders: string[];
    htmlBody: string;
    textBody: string;
  }> = [
    {
      key: 'email_verification',
      name: 'Email Verification',
      category: 'security',
      subject: 'Verify your email address — {{company_name}}',
      requiredPlaceholders: ['user_name', 'verification_link'],
      htmlBody: `<h2 style="margin:0 0 12px;color:#082B59;">Verify your email address</h2>
<p>Hello {{user_name}},</p>
<p>Welcome to <strong>{{company_name}}</strong>. Confirm your email address to activate your account and access all features.</p>
<p style="margin:22px 0;"><a href="{{verification_link}}" style="display:inline-block;background:#1178B9;color:#FFFFFF;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;">Verify Email Address</a></p>
<p style="font-size:12px;color:#64748B;">If the button does not open, copy this link into your browser:<br />{{verification_link}}</p>
<p style="font-size:12px;color:#64748B;">This verification link expires in 30 minutes and can only be used once.</p>`,
      textBody: 'Hello {{user_name}},\n\nConfirm your email address for {{company_name}} using this link:\n{{verification_link}}\n\nThis link expires in 30 minutes.',
    },
    {
      key: 'welcome',
      name: 'Welcome Email',
      category: 'transactional',
      subject: 'Welcome to {{company_name}} — Your account is ready',
      requiredPlaceholders: ['user_name', 'website_url'],
      htmlBody: `<h2 style="margin:0 0 12px;color:#082B59;">Welcome aboard, {{user_name}}!</h2>
<p>Your account at <strong>{{company_name}}</strong> is now active. Browse our product catalog, submit orders, track deliveries, and connect with our customer care team in real time.</p>
<p style="margin:22px 0;"><a href="{{website_url}}" style="display:inline-block;background:#1178B9;color:#FFFFFF;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;">Open Customer Portal</a></p>`,
      textBody: 'Welcome {{user_name}}! Your {{company_name}} account is active. Visit {{website_url}} to start.',
    },
    {
      key: 'password_reset',
      name: 'Password Reset',
      category: 'security',
      subject: 'Reset your password — {{company_name}}',
      requiredPlaceholders: ['user_name', 'reset_password_link'],
      htmlBody: `<h2 style="margin:0 0 12px;color:#082B59;">Password Reset Request</h2>
<p>Hello {{user_name}},</p>
<p>We received a request to reset the password for {{user_email}}. Click below to choose a new password:</p>
<p style="margin:22px 0;"><a href="{{reset_password_link}}" style="display:inline-block;background:#082B59;color:#FFFFFF;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;">Reset Password</a></p>
<p style="font-size:12px;color:#64748B;">If you did not request a password reset, you can safely ignore this email.</p>`,
      textBody: 'Hello {{user_name}},\n\nReset your password at {{company_name}} using this secure link:\n{{reset_password_link}}',
    },
    {
      key: 'account_activated',
      name: 'Account Activated',
      category: 'security',
      subject: 'Your {{company_name}} account has been activated',
      requiredPlaceholders: ['user_name', 'website_url'],
      htmlBody: `<h2 style="margin:0 0 12px;color:#082B59;">Account Activated</h2>
<p>Hello {{user_name}},</p>
<p>Your email and profile verification succeeded. Your {{company_name}} workspace is now unlocked.</p>
<p style="margin:22px 0;"><a href="{{website_url}}" style="display:inline-block;background:#1178B9;color:#FFFFFF;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;">Sign In Now</a></p>`,
      textBody: 'Hello {{user_name}}, your {{company_name}} account is active. Sign in at {{website_url}}.',
    },
    {
      key: 'payment_received',
      name: 'Payment Received',
      category: 'billing',
      subject: 'Payment Received: {{currency}} {{payment_amount}} — {{company_name}}',
      requiredPlaceholders: ['user_name', 'payment_amount', 'currency'],
      htmlBody: `<h2 style="margin:0 0 12px;color:#082B59;">Payment Confirmation</h2>
<p>Hello {{user_name}},</p>
<p>We have recorded your payment of <strong>{{currency}} {{payment_amount}}</strong> for order <strong>{{order_number}}</strong>.</p>
<p>Reference Invoice: <strong>{{invoice_number}}</strong></p>`,
      textBody: 'Hello {{user_name}}, we received your payment of {{currency}} {{payment_amount}} for order {{order_number}} (Invoice {{invoice_number}}).',
    },
    {
      key: 'order_confirmation',
      name: 'Order Confirmation',
      category: 'transactional',
      subject: 'Order Confirmed: {{order_number}} — {{company_name}}',
      requiredPlaceholders: ['user_name', 'order_number', 'payment_amount', 'currency'],
      htmlBody: `<h2 style="margin:0 0 12px;color:#082B59;">Order Received: {{order_number}}</h2>
<p>Hello {{user_name}},</p>
<p>Thank you for ordering with <strong>{{company_name}}</strong>. Your order <strong>{{order_number}}</strong> totaling <strong>{{currency}} {{payment_amount}}</strong> has been submitted.</p>
<p style="margin:22px 0;"><a href="{{website_url}}" style="display:inline-block;background:#1178B9;color:#FFFFFF;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;">Track Order</a></p>`,
      textBody: 'Hello {{user_name}}, your order {{order_number}} ({{currency}} {{payment_amount}}) is submitted. Track it at {{website_url}}.',
    },
    {
      key: 'invoice_email',
      name: 'Invoice Email',
      category: 'billing',
      subject: 'Official Invoice {{invoice_number}} — {{company_name}}',
      requiredPlaceholders: ['user_name', 'invoice_number', 'payment_amount', 'currency'],
      htmlBody: `<h2 style="margin:0 0 12px;color:#082B59;">Official Invoice {{invoice_number}}</h2>
<p>Hello {{user_name}},</p>
<p>Invoice <strong>{{invoice_number}}</strong> for order <strong>{{order_number}}</strong> in the amount of <strong>{{currency}} {{payment_amount}}</strong> has been generated.</p>
<p style="margin:22px 0;"><a href="{{website_url}}" style="display:inline-block;background:#082B59;color:#FFFFFF;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;">View &amp; Download Invoice</a></p>`,
      textBody: 'Official Invoice {{invoice_number}} for order {{order_number}} ({{currency}} {{payment_amount}}). View in portal: {{website_url}}',
    },
    {
      key: 'refund_notification',
      name: 'Refund Notification',
      category: 'billing',
      subject: 'Refund Processed for {{order_number}} — {{company_name}}',
      requiredPlaceholders: ['user_name', 'order_number', 'payment_amount', 'currency'],
      htmlBody: `<h2 style="margin:0 0 12px;color:#082B59;">Refund Notification</h2>
<p>Hello {{user_name}},</p>
<p>A refund of <strong>{{currency}} {{payment_amount}}</strong> has been logged for order <strong>{{order_number}}</strong> (Invoice {{invoice_number}}).</p>`,
      textBody: 'Hello {{user_name}}, a refund of {{currency}} {{payment_amount}} has been processed for order {{order_number}}.',
    },
    {
      key: 'subscription_renewal',
      name: 'Subscription Renewal',
      category: 'billing',
      subject: 'Service Plan Renewed — {{company_name}}',
      requiredPlaceholders: ['user_name', 'payment_amount', 'currency'],
      htmlBody: `<h2 style="margin:0 0 12px;color:#082B59;">Subscription Renewal Confirmed</h2>
<p>Hello {{user_name}},</p>
<p>Your recurring service plan with {{company_name}} has renewed for <strong>{{currency}} {{payment_amount}}</strong>.</p>`,
      textBody: 'Hello {{user_name}}, your {{company_name}} subscription has renewed for {{currency}} {{payment_amount}}.',
    },
    {
      key: 'subscription_expiration',
      name: 'Subscription Expiration',
      category: 'billing',
      subject: 'Action Required: Plan Expiring Soon — {{company_name}}',
      requiredPlaceholders: ['user_name', 'website_url'],
      htmlBody: `<h2 style="margin:0 0 12px;color:#082B59;">Service Plan Expiration Reminder</h2>
<p>Hello {{user_name}},</p>
<p>Your active service plan is scheduled to expire soon. Review your billing settings in the portal to avoid interruption.</p>
<p style="margin:22px 0;"><a href="{{website_url}}" style="display:inline-block;background:#1178B9;color:#FFFFFF;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;">Manage Account</a></p>`,
      textBody: 'Hello {{user_name}}, your service plan is expiring soon. Visit {{website_url}} to renew.',
    },
    {
      key: 'promotional_email',
      name: 'Promotional Email',
      category: 'marketing',
      subject: 'New Arrivals & Special Offer from {{company_name}}',
      requiredPlaceholders: ['user_name', 'website_url'],
      htmlBody: `<h2 style="margin:0 0 12px;color:#082B59;">Featured Catalog Release</h2>
<p>Hello {{user_name}},</p>
<p>Discover newly stocked equipment and manufacturing supplies now live in the Seven Sunday Ethiopia Customer Portal.</p>
<p style="margin:22px 0;"><a href="{{website_url}}" style="display:inline-block;background:#1178B9;color:#FFFFFF;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;">Browse Catalog</a></p>`,
      textBody: 'Hello {{user_name}}, check out new releases at {{company_name}}: {{website_url}}',
    },
    {
      key: 'newsletter',
      name: 'Newsletter',
      category: 'marketing',
      subject: '{{company_name}} Monthly Dispatch',
      requiredPlaceholders: ['user_name', 'website_url'],
      htmlBody: `<h2 style="margin:0 0 12px;color:#082B59;">Monthly Supply &amp; Operations Update</h2>
<p>Hello {{user_name}},</p>
<p>Here is the latest summary of product launches, logistics enhancements, and customer support updates from {{company_name}}.</p>
<p style="margin:22px 0;"><a href="{{website_url}}" style="display:inline-block;background:#1178B9;color:#FFFFFF;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;">Read Full Update</a></p>`,
      textBody: 'Hello {{user_name}}, read the latest monthly update from {{company_name}} at {{website_url}}.',
    },
    {
      key: 'security_alert',
      name: 'Security Alert',
      category: 'security',
      subject: 'Security Alert for {{user_email}} — {{company_name}}',
      requiredPlaceholders: ['user_name', 'user_email'],
      htmlBody: `<h2 style="margin:0 0 12px;color:#B91C1C;">Security Notification</h2>
<p>Hello {{user_name}},</p>
<p>A sensitive security action (such as an email change, password update, or new device sign-in) occurred for <strong>{{user_email}}</strong>.</p>
<p>If this was not you, contact {{support_email}} immediately.</p>`,
      textBody: 'Security alert for {{user_email}} at {{company_name}}. Contact {{support_email}} immediately if this was not you.',
    },
    {
      key: 'admin_notification',
      name: 'Admin Notification',
      category: 'system',
      subject: 'Administrator Alert — {{company_name}}',
      requiredPlaceholders: ['user_name', 'website_url'],
      htmlBody: `<h2 style="margin:0 0 12px;color:#082B59;">Operational Alert</h2>
<p>Hello {{user_name}},</p>
<p>A new administrative event requires review in the Seven Sunday Connect Administration console.</p>
<p style="margin:22px 0;"><a href="{{website_url}}" style="display:inline-block;background:#082B59;color:#FFFFFF;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;">Open Admin Console</a></p>`,
      textBody: 'Admin alert for {{user_name}}. Open {{website_url}} to review.',
    },
  ];

  return defs.map((d) => ({
    id: `tpl_${d.key}`,
    key: d.key,
    name: d.name,
    category: d.category,
    subject: d.subject,
    htmlBody: d.htmlBody,
    textBody: d.textBody,
    requiredPlaceholders: d.requiredPlaceholders,
    isSystem: true,
    active: true,
    createdAt: now,
    updatedAt: now,
  }));
}

function buildDefaultAutomationRules(now: string): EmailAutomationRule[] {
  const specs: Array<{
    trigger: EmailAutomationTrigger;
    name: string;
    description: string;
    templateKey: string;
  }> = [
    { trigger: 'signup_verification', name: 'Signup Email Verification', description: 'Send one-time 30-min verification link immediately on registration.', templateKey: 'email_verification' },
    { trigger: 'welcome', name: 'Welcome Email After Verification', description: 'Send welcome guide once user confirms email ownership.', templateKey: 'welcome' },
    { trigger: 'password_reset', name: 'Password Reset Dispatch', description: 'Send cryptographically signed one-time reset token.', templateKey: 'password_reset' },
    { trigger: 'account_activated', name: 'Account Activated Notice', description: 'Notify user when employee/customer account becomes active.', templateKey: 'account_activated' },
    { trigger: 'order_confirmation', name: 'Order Confirmation Email', description: 'Send order summary & tracking link when customer submits an order.', templateKey: 'order_confirmation' },
    { trigger: 'invoice_email', name: 'Official Invoice Dispatch', description: 'Send invoice reference when order or payment is confirmed.', templateKey: 'invoice_email' },
    { trigger: 'refund_notification', name: 'Refund Ledger Notification', description: 'Notify customer automatically when a refund is issued.', templateKey: 'refund_notification' },
    { trigger: 'security_alert', name: 'Security & Email Change Alert', description: 'Warn user on email change, password update, or security event.', templateKey: 'security_alert' },
    { trigger: 'new_product_broadcast', name: 'New Product Announcement', description: 'Notify opted-in users when admin publishes a new product.', templateKey: 'promotional_email' },
  ];

  return specs.map((s) => ({
    id: `auto_${s.trigger}`,
    trigger: s.trigger,
    name: s.name,
    description: s.description,
    templateKey: s.templateKey,
    enabled: true,
    maxRetries: 3,
    retryDelaySeconds: 30,
    updatedAt: now,
  }));
}

export class EmailService {
  private readonly storePath: string;
  private readonly encryptionKey: Buffer;
  private readonly customTransport?: CustomEmailTransport;
  private state: EmailStoreState;
  private queue: QueuedEmailJob[] = [];
  private queueTimer: NodeJS.Timeout | null = null;
  private processingQueue = false;
  private readonly rateBuckets = new Map<string, { count: number; resetAt: number }>();

  constructor(opts: { dataDir: string; customTransport?: CustomEmailTransport }) {
    fs.mkdirSync(opts.dataDir, { recursive: true });
    this.storePath = path.join(opts.dataDir, 'email-store.json');
    this.customTransport = opts.customTransport;
    this.encryptionKey = this.loadOrCreateEncryptionKey(opts.dataDir);
    this.state = this.loadOrInitState();
  }

  private loadOrCreateEncryptionKey(dataDir: string): Buffer {
    if (process.env.EMAIL_ENCRYPTION_KEY && process.env.EMAIL_ENCRYPTION_KEY.length >= 16) {
      return crypto.createHash('sha256').update(process.env.EMAIL_ENCRYPTION_KEY).digest();
    }
    const keyFile = path.join(dataDir, '.email-secret.key');
    if (fs.existsSync(keyFile)) {
      const hex = fs.readFileSync(keyFile, 'utf8').trim();
      if (hex.length === 64) {
        return Buffer.from(hex, 'hex');
      }
    }
    const key = crypto.randomBytes(32);
    try {
      fs.writeFileSync(keyFile, key.toString('hex'), { mode: 0o600 });
    } catch {
      // ignore read-only fs errors in restricted envs
    }
    return key;
  }

  private encryptSecret(plain: string): string {
    if (!plain) return '';
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
  }

  private decryptSecret(serialized?: string): string {
    if (!serialized) return '';
    const parts = serialized.split(':');
    if (parts.length !== 3) return '';
    try {
      const iv = Buffer.from(parts[0], 'hex');
      const tag = Buffer.from(parts[1], 'hex');
      const enc = Buffer.from(parts[2], 'hex');
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.encryptionKey, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
    } catch {
      return '';
    }
  }

  private loadOrInitState(): EmailStoreState {
    const now = new Date().toISOString();
    const appUrl = (process.env.APP_URL || 'https://sevensundayethiopia.com').replace(/\/+$/, '');
    const defaultFromEmail = process.env.EMAIL_FROM || 'noreply@sevensundayethiopia.com';
    const supportEmail = process.env.APP_SUPPORT_EMAIL || 'support@sevensundayethiopia.com';

    const defaultProviders: Record<EmailProviderType, ProviderSecretRecord> = {
      gmail_smtp: {
        provider: 'gmail_smtp',
        label: 'Gmail / Google Workspace SMTP',
        enabled: Boolean(process.env.GMAIL_SMTP_USER && process.env.GMAIL_SMTP_PASS),
        fromName: 'Seven Sunday Ethiopia',
        fromEmail: process.env.GMAIL_SMTP_USER || defaultFromEmail,
        replyToEmail: supportEmail,
        smtpHost: 'smtp.gmail.com',
        smtpPort: 465,
        smtpEncryption: 'ssl',
        smtpUsername: process.env.GMAIL_SMTP_USER || '',
        encryptedSecret: process.env.GMAIL_SMTP_PASS ? this.encryptSecret(process.env.GMAIL_SMTP_PASS) : '',
      },
      resend: {
        provider: 'resend',
        label: 'Resend API',
        enabled: Boolean(process.env.RESEND_API_KEY),
        fromName: 'Seven Sunday Ethiopia',
        fromEmail: defaultFromEmail,
        replyToEmail: supportEmail,
        encryptedSecret: process.env.RESEND_API_KEY ? this.encryptSecret(process.env.RESEND_API_KEY) : '',
      },
      brevo: {
        provider: 'brevo',
        label: 'Brevo (Sendinblue)',
        enabled: Boolean(process.env.BREVO_API_KEY),
        fromName: 'Seven Sunday Ethiopia',
        fromEmail: defaultFromEmail,
        replyToEmail: supportEmail,
        encryptedSecret: process.env.BREVO_API_KEY ? this.encryptSecret(process.env.BREVO_API_KEY) : '',
      },
      sendgrid: {
        provider: 'sendgrid',
        label: 'SendGrid API',
        enabled: Boolean(process.env.SENDGRID_API_KEY),
        fromName: 'Seven Sunday Ethiopia',
        fromEmail: defaultFromEmail,
        replyToEmail: supportEmail,
        encryptedSecret: process.env.SENDGRID_API_KEY ? this.encryptSecret(process.env.SENDGRID_API_KEY) : '',
      },
      mailgun: {
        provider: 'mailgun',
        label: 'Mailgun API',
        enabled: Boolean(process.env.MAILGUN_API_KEY && process.env.MAILGUN_DOMAIN),
        fromName: 'Seven Sunday Ethiopia',
        fromEmail: defaultFromEmail,
        replyToEmail: supportEmail,
        mailgunDomain: process.env.MAILGUN_DOMAIN || '',
        encryptedSecret: process.env.MAILGUN_API_KEY ? this.encryptSecret(process.env.MAILGUN_API_KEY) : '',
      },
      amazon_ses: {
        provider: 'amazon_ses',
        label: 'Amazon SES SMTP',
        enabled: Boolean(process.env.AWS_SES_HOST && process.env.AWS_SES_SMTP_USER && process.env.AWS_SES_SMTP_PASS),
        fromName: 'Seven Sunday Ethiopia',
        fromEmail: defaultFromEmail,
        replyToEmail: supportEmail,
        smtpHost: process.env.AWS_SES_HOST || 'email-smtp.us-east-1.amazonaws.com',
        smtpPort: 587,
        smtpEncryption: 'starttls',
        smtpUsername: process.env.AWS_SES_SMTP_USER || '',
        sesRegion: 'us-east-1',
        encryptedSecret: process.env.AWS_SES_SMTP_PASS ? this.encryptSecret(process.env.AWS_SES_SMTP_PASS) : '',
      },
      custom_smtp: {
        provider: 'custom_smtp',
        label: 'Custom SMTP Server',
        enabled: false,
        fromName: 'Seven Sunday Ethiopia',
        fromEmail: defaultFromEmail,
        replyToEmail: supportEmail,
        smtpHost: '',
        smtpPort: 587,
        smtpEncryption: 'starttls',
        smtpUsername: '',
        encryptedSecret: '',
      },
    };

    const inferredActive: EmailProviderType =
      defaultProviders.resend.enabled
        ? 'resend'
        : defaultProviders.gmail_smtp.enabled
        ? 'gmail_smtp'
        : defaultProviders.brevo.enabled
        ? 'brevo'
        : defaultProviders.sendgrid.enabled
        ? 'sendgrid'
        : 'gmail_smtp';

    const initial: EmailStoreState = {
      settings: {
        activeProvider: inferredActive,
        tokenTtlMinutes: 30,
        resendCooldownSeconds: 60,
        maxBatchRetries: 3,
        companyName: 'Seven Sunday Manufacturing and Trading PLC',
        supportEmail,
        websiteUrl: appUrl,
        privacyUrl: `${appUrl}/?page=privacy`,
        termsUrl: `${appUrl}/?page=terms`,
        updatedAt: now,
      },
      providers: defaultProviders,
      templates: buildDefaultTemplates(now),
      campaigns: [],
      subscribers: [],
      logs: [],
      verifications: [],
      tokens: [],
      automationRules: buildDefaultAutomationRules(now),
      campaignSentKeys: {},
    };

    if (fs.existsSync(this.storePath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(this.storePath, 'utf8')) as Partial<EmailStoreState>;
        return {
          ...initial,
          ...raw,
          settings: { ...initial.settings, ...(raw.settings || {}) },
          providers: { ...initial.providers, ...(raw.providers || {}) },
          templates: raw.templates && raw.templates.length > 0 ? raw.templates : initial.templates,
          automationRules:
            raw.automationRules && raw.automationRules.length > 0 ? raw.automationRules : initial.automationRules,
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

  public startQueueWorker(intervalMs = 15_000) {
    if (this.queueTimer) return;
    this.queueTimer = setInterval(() => {
      void this.processDueJobs();
      void this.processScheduledCampaigns();
    }, intervalMs);
    if (typeof this.queueTimer.unref === 'function') {
      this.queueTimer.unref();
    }
  }

  public stopQueueWorker() {
    if (this.queueTimer) {
      clearInterval(this.queueTimer);
      this.queueTimer = null;
    }
  }

  public checkRateLimit(bucketKey: string, maxRequests: number, windowMs: number): boolean {
    const now = Date.now();
    const cur = this.rateBuckets.get(bucketKey);
    if (!cur || now > cur.resetAt) {
      this.rateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (cur.count >= maxRequests) return false;
    cur.count += 1;
    return true;
  }

  private getEffectiveSecret(rec: ProviderSecretRecord): string {
    const stored = this.decryptSecret(rec.encryptedSecret);
    if (stored) return stored;
    switch (rec.provider) {
      case 'gmail_smtp':
        return process.env.GMAIL_SMTP_PASS || '';
      case 'resend':
        return process.env.RESEND_API_KEY || '';
      case 'brevo':
        return process.env.BREVO_API_KEY || '';
      case 'sendgrid':
        return process.env.SENDGRID_API_KEY || '';
      case 'mailgun':
        return process.env.MAILGUN_API_KEY || '';
      case 'amazon_ses':
        return process.env.AWS_SES_SMTP_PASS || '';
      default:
        return '';
    }
  }

  public getPublicProviders(): {
    settings: EmailSystemSettings;
    providers: EmailProviderConfigPublic[];
  } {
    const providers = (Object.values(this.state.providers) as ProviderSecretRecord[]).map((p) => {
      const secret = this.getEffectiveSecret(p);
      return {
        provider: p.provider,
        label: p.label,
        enabled: p.enabled,
        fromName: p.fromName,
        fromEmail: p.fromEmail,
        replyToEmail: p.replyToEmail,
        ...(p.smtpHost ? { smtpHost: p.smtpHost } : {}),
        ...(p.smtpPort ? { smtpPort: p.smtpPort } : {}),
        ...(p.smtpEncryption ? { smtpEncryption: p.smtpEncryption } : {}),
        ...(p.smtpUsername ? { smtpUsername: p.smtpUsername } : {}),
        ...(p.mailgunDomain ? { mailgunDomain: p.mailgunDomain } : {}),
        ...(p.sesRegion ? { sesRegion: p.sesRegion } : {}),
        hasSecret: Boolean(secret),
        ...(secret ? { maskedSecret: maskSecret(secret) } : {}),
        ...(p.lastTestedAt ? { lastTestedAt: p.lastTestedAt } : {}),
        ...(p.lastTestStatus ? { lastTestStatus: p.lastTestStatus } : {}),
        ...(p.lastTestMessage ? { lastTestMessage: p.lastTestMessage } : {}),
      };
    });
    return { settings: this.state.settings, providers };
  }

  public updateSettingsAndProvider(payload: {
    activeProvider?: EmailProviderType;
    tokenTtlMinutes?: number;
    resendCooldownSeconds?: number;
    maxBatchRetries?: number;
    companyName?: string;
    supportEmail?: string;
    websiteUrl?: string;
    providerConfig?: {
      provider: EmailProviderType;
      enabled?: boolean;
      fromName?: string;
      fromEmail?: string;
      replyToEmail?: string;
      smtpHost?: string;
      smtpPort?: number;
      smtpEncryption?: 'tls' | 'ssl' | 'starttls' | 'none';
      smtpUsername?: string;
      mailgunDomain?: string;
      sesRegion?: string;
      secret?: string; // only updated if non-empty
    };
  }) {
    const now = new Date().toISOString();
    if (payload.activeProvider && this.state.providers[payload.activeProvider]) {
      this.state.settings.activeProvider = payload.activeProvider;
    }
    if (typeof payload.tokenTtlMinutes === 'number' && payload.tokenTtlMinutes >= 5 && payload.tokenTtlMinutes <= 1440) {
      this.state.settings.tokenTtlMinutes = Math.round(payload.tokenTtlMinutes);
    }
    if (typeof payload.resendCooldownSeconds === 'number' && payload.resendCooldownSeconds >= 10 && payload.resendCooldownSeconds <= 600) {
      this.state.settings.resendCooldownSeconds = Math.round(payload.resendCooldownSeconds);
    }
    if (typeof payload.maxBatchRetries === 'number' && payload.maxBatchRetries >= 0 && payload.maxBatchRetries <= 10) {
      this.state.settings.maxBatchRetries = Math.round(payload.maxBatchRetries);
    }
    if (typeof payload.companyName === 'string' && payload.companyName.trim()) {
      this.state.settings.companyName = payload.companyName.trim().slice(0, 140);
    }
    if (typeof payload.supportEmail === 'string' && EMAIL_REGEX.test(payload.supportEmail.trim())) {
      this.state.settings.supportEmail = payload.supportEmail.trim();
    }
    if (typeof payload.websiteUrl === 'string' && /^https?:\/\//i.test(payload.websiteUrl.trim())) {
      const clean = payload.websiteUrl.trim().replace(/\/+$/, '');
      this.state.settings.websiteUrl = clean;
      this.state.settings.privacyUrl = `${clean}/?page=privacy`;
      this.state.settings.termsUrl = `${clean}/?page=terms`;
    }

    if (payload.providerConfig && this.state.providers[payload.providerConfig.provider]) {
      const pc = payload.providerConfig;
      const cur = this.state.providers[pc.provider];
      if (typeof pc.enabled === 'boolean') cur.enabled = pc.enabled;
      if (typeof pc.fromName === 'string' && pc.fromName.trim()) cur.fromName = pc.fromName.trim().slice(0, 120);
      if (typeof pc.fromEmail === 'string' && EMAIL_REGEX.test(pc.fromEmail.trim())) cur.fromEmail = pc.fromEmail.trim();
      if (typeof pc.replyToEmail === 'string' && EMAIL_REGEX.test(pc.replyToEmail.trim())) cur.replyToEmail = pc.replyToEmail.trim();
      if (typeof pc.smtpHost === 'string') cur.smtpHost = pc.smtpHost.trim().slice(0, 200);
      if (typeof pc.smtpPort === 'number' && pc.smtpPort > 0 && pc.smtpPort <= 65535) cur.smtpPort = Math.round(pc.smtpPort);
      if (pc.smtpEncryption) cur.smtpEncryption = pc.smtpEncryption;
      if (typeof pc.smtpUsername === 'string') cur.smtpUsername = pc.smtpUsername.trim().slice(0, 200);
      if (typeof pc.mailgunDomain === 'string') cur.mailgunDomain = pc.mailgunDomain.trim().slice(0, 200);
      if (typeof pc.sesRegion === 'string') cur.sesRegion = pc.sesRegion.trim().slice(0, 64);
      if (typeof pc.secret === 'string' && pc.secret.trim()) {
        cur.encryptedSecret = this.encryptSecret(pc.secret.trim());
      }
    }

    this.state.settings.updatedAt = now;
    this.saveState();
    return this.getPublicProviders();
  }

  public isActiveProviderConfigured(providerOverride?: EmailProviderType): {
    configured: boolean;
    provider: ProviderSecretRecord;
    reason?: string;
  } {
    const key = providerOverride || this.state.settings.activeProvider;
    const rec = this.state.providers[key];
    if (!rec || !rec.enabled) {
      return {
        configured: false,
        provider: rec,
        reason: `Email provider "${key}" is not enabled. Enable & configure credentials in Admin -> Email Management.`,
      };
    }
    const secret = this.getEffectiveSecret(rec);
    if (rec.provider === 'gmail_smtp' || rec.provider === 'custom_smtp' || rec.provider === 'amazon_ses') {
      if (!rec.smtpHost || !rec.smtpUsername || !secret) {
        return {
          configured: false,
          provider: rec,
          reason: `SMTP host, username, and password/app-password are required for ${rec.label}.`,
        };
      }
      return { configured: true, provider: rec };
    }
    if (rec.provider === 'mailgun' && !rec.mailgunDomain) {
      return { configured: false, provider: rec, reason: 'Mailgun sending domain is required.' };
    }
    if (!secret) {
      return { configured: false, provider: rec, reason: `API key is missing for ${rec.label}.` };
    }
    return { configured: true, provider: rec };
  }

  public async testProviderConnection(providerKey?: EmailProviderType): Promise<{
    ok: boolean;
    provider: EmailProviderType;
    message: string;
  }> {
    const check = this.isActiveProviderConfigured(providerKey);
    const now = new Date().toISOString();
    const rec = check.provider;
    if (!check.configured) {
      rec.lastTestedAt = now;
      rec.lastTestStatus = 'error';
      rec.lastTestMessage = check.reason;
      this.saveState();
      return { ok: false, provider: rec.provider, message: check.reason || 'Provider not configured.' };
    }

    const secret = this.getEffectiveSecret(rec);
    if (this.customTransport) {
      rec.lastTestedAt = now;
      rec.lastTestStatus = 'ok';
      rec.lastTestMessage = `${rec.label} transport verified.`;
      this.saveState();
      return { ok: true, provider: rec.provider, message: rec.lastTestMessage };
    }

    try {
      if (rec.provider === 'gmail_smtp' || rec.provider === 'custom_smtp' || rec.provider === 'amazon_ses') {
        const transporter = nodemailer.createTransport({
          host: rec.smtpHost,
          port: rec.smtpPort || 587,
          secure: rec.smtpEncryption === 'ssl' || rec.smtpPort === 465,
          auth: { user: rec.smtpUsername, pass: secret },
          tls: rec.smtpEncryption === 'none' ? { rejectUnauthorized: false } : undefined,
        });
        await transporter.verify();
      } else if (rec.provider === 'brevo') {
        const resp = await fetch('https://api.brevo.com/v3/account', {
          headers: { 'api-key': secret },
        });
        if (!resp.ok) throw new Error(`Brevo API returned HTTP ${resp.status}`);
      } else if (rec.provider === 'sendgrid') {
        const resp = await fetch('https://api.sendgrid.com/v3/user/profile', {
          headers: { Authorization: `Bearer ${secret}` },
        });
        if (!resp.ok) throw new Error(`SendGrid API returned HTTP ${resp.status}`);
      } else if (rec.provider === 'resend') {
        const resp = await fetch('https://api.resend.com/domains', {
          headers: { Authorization: `Bearer ${secret}` },
        });
        if (!resp.ok) throw new Error(`Resend API returned HTTP ${resp.status}`);
      } else if (rec.provider === 'mailgun') {
        const auth = Buffer.from(`api:${secret}`).toString('base64');
        const resp = await fetch(`https://api.mailgun.net/v3/domains/${encodeURIComponent(rec.mailgunDomain || '')}`, {
          headers: { Authorization: `Basic ${auth}` },
        });
        if (!resp.ok) throw new Error(`Mailgun API returned HTTP ${resp.status}`);
      }

      rec.lastTestedAt = now;
      rec.lastTestStatus = 'ok';
      rec.lastTestMessage = `${rec.label} connection succeeded.`;
      this.saveState();
      return { ok: true, provider: rec.provider, message: rec.lastTestMessage };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection verification failed.';
      rec.lastTestedAt = now;
      rec.lastTestStatus = 'error';
      rec.lastTestMessage = msg;
      this.saveState();
      return { ok: false, provider: rec.provider, message: msg };
    }
  }

  private async dispatchViaProvider(params: {
    provider: ProviderSecretRecord;
    to: string;
    subject: string;
    html: string;
    text: string;
  }): Promise<EmailTransportOutcome> {
    const secret = this.getEffectiveSecret(params.provider);
    if (this.customTransport) {
      return this.customTransport({
        provider: params.provider,
        secret,
        to: params.to,
        subject: params.subject,
        html: params.html,
        text: params.text,
      });
    }

    const fromFormatted = `${params.provider.fromName || 'Seven Sunday Ethiopia'} <${params.provider.fromEmail}>`;

    try {
      if (
        params.provider.provider === 'gmail_smtp' ||
        params.provider.provider === 'custom_smtp' ||
        params.provider.provider === 'amazon_ses'
      ) {
        const transporter = nodemailer.createTransport({
          host: params.provider.smtpHost,
          port: params.provider.smtpPort || 587,
          secure: params.provider.smtpEncryption === 'ssl' || params.provider.smtpPort === 465,
          auth: { user: params.provider.smtpUsername, pass: secret },
        });
        const info = await transporter.sendMail({
          from: fromFormatted,
          to: params.to,
          replyTo: params.provider.replyToEmail,
          subject: params.subject,
          text: params.text,
          html: params.html,
        });
        return {
          accepted: true,
          provider: params.provider.provider,
          providerMessageId: info.messageId,
        };
      }

      if (params.provider.provider === 'resend') {
        const resp = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${secret}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromFormatted,
            to: [params.to],
            reply_to: params.provider.replyToEmail,
            subject: params.subject,
            text: params.text,
            html: params.html,
          }),
        });
        const bodyText = await resp.text();
        if (!resp.ok) {
          return { accepted: false, provider: 'resend', error: `Resend HTTP ${resp.status}: ${bodyText.slice(0, 180)}` };
        }
        const parsed = JSON.parse(bodyText || '{}') as { id?: string };
        return { accepted: true, provider: 'resend', providerMessageId: parsed.id };
      }

      if (params.provider.provider === 'brevo') {
        const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'api-key': secret,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            sender: { name: params.provider.fromName, email: params.provider.fromEmail },
            to: [{ email: params.to }],
            replyTo: { email: params.provider.replyToEmail },
            subject: params.subject,
            textContent: params.text,
            htmlContent: params.html,
          }),
        });
        const bodyText = await resp.text();
        if (!resp.ok) {
          return { accepted: false, provider: 'brevo', error: `Brevo HTTP ${resp.status}: ${bodyText.slice(0, 180)}` };
        }
        const parsed = JSON.parse(bodyText || '{}') as { messageId?: string };
        return { accepted: true, provider: 'brevo', providerMessageId: parsed.messageId };
      }

      if (params.provider.provider === 'sendgrid') {
        const resp = await fetch('https://api.sendgrid.com/v3/mail/send', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${secret}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            personalizations: [{ to: [{ email: params.to }] }],
            from: { email: params.provider.fromEmail, name: params.provider.fromName },
            reply_to: { email: params.provider.replyToEmail },
            subject: params.subject,
            content: [
              { type: 'text/plain', value: params.text },
              { type: 'text/html', value: params.html },
            ],
          }),
        });
        if (!resp.ok) {
          const bodyText = await resp.text();
          return { accepted: false, provider: 'sendgrid', error: `SendGrid HTTP ${resp.status}: ${bodyText.slice(0, 180)}` };
        }
        return {
          accepted: true,
          provider: 'sendgrid',
          providerMessageId: resp.headers.get('x-message-id') || undefined,
        };
      }

      if (params.provider.provider === 'mailgun') {
        const auth = Buffer.from(`api:${secret}`).toString('base64');
        const form = new URLSearchParams({
          from: fromFormatted,
          to: params.to,
          'h:Reply-To': params.provider.replyToEmail,
          subject: params.subject,
          text: params.text,
          html: params.html,
        });
        const resp = await fetch(`https://api.mailgun.net/v3/${encodeURIComponent(params.provider.mailgunDomain || '')}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
        });
        const bodyText = await resp.text();
        if (!resp.ok) {
          return { accepted: false, provider: 'mailgun', error: `Mailgun HTTP ${resp.status}: ${bodyText.slice(0, 180)}` };
        }
        const parsed = JSON.parse(bodyText || '{}') as { id?: string };
        return { accepted: true, provider: 'mailgun', providerMessageId: parsed.id };
      }

      return { accepted: false, provider: params.provider.provider, error: 'Unsupported provider.' };
    } catch (err) {
      return {
        accepted: false,
        provider: params.provider.provider,
        error: err instanceof Error ? err.message : 'Provider transport error.',
      };
    }
  }

  public isUnsubscribed(email: string): boolean {
    const norm = email.trim().toLowerCase();
    const sub = this.state.subscribers.find((s) => s.email.toLowerCase() === norm);
    return Boolean(sub && !sub.optedIn);
  }

  public async sendEmail(req: EmailSendRequest): Promise<EmailDeliveryLog> {
    const now = new Date().toISOString();
    const recipient = req.to.trim().toLowerCase();
    const check = this.isActiveProviderConfigured(req.forceProvider);

    const log: EmailDeliveryLog = {
      id: `elog_${crypto.randomUUID()}`,
      recipient,
      ...(req.toName ? { recipientName: req.toName } : {}),
      ...(req.uid ? { uid: req.uid } : {}),
      ...(req.templateKey ? { templateKey: req.templateKey } : {}),
      ...(req.campaignId ? { campaignId: req.campaignId } : {}),
      subject: req.subject.slice(0, 200),
      provider: check.provider.provider,
      status: 'queued',
      attempts: 1,
      maxAttempts: req.maxAttempts ?? this.state.settings.maxBatchRetries,
      lastAttemptAt: now,
      createdAt: now,
      updatedAt: now,
    };

    if (!EMAIL_REGEX.test(recipient)) {
      log.status = 'failed';
      log.errorMessage = 'Invalid recipient email address format.';
      this.appendLog(log);
      return log;
    }

    if (req.isMarketing && this.isUnsubscribed(recipient)) {
      log.status = 'failed';
      log.errorMessage = 'Recipient unsubscribed from marketing emails (suppressed).';
      this.appendLog(log);
      return log;
    }

    if (!check.configured) {
      log.status = 'failed';
      log.errorMessage = check.reason || 'Active email provider is not configured.';
      this.appendLog(log);
      return log;
    }

    const outcome = await this.dispatchViaProvider({
      provider: check.provider,
      to: recipient,
      subject: req.subject,
      html: req.html,
      text: req.text,
    });

    if (outcome.accepted) {
      log.status = 'accepted';
      if (outcome.providerMessageId) log.providerMessageId = outcome.providerMessageId;
    } else {
      log.status = 'failed';
      log.errorMessage = outcome.error || 'Provider rejected email.';
      if (log.attempts < log.maxAttempts) {
        this.queue.push({
          id: `job_${crypto.randomUUID()}`,
          logId: log.id,
          to: recipient,
          toName: req.toName,
          uid: req.uid,
          subject: req.subject,
          html: req.html,
          text: req.text,
          templateKey: req.templateKey,
          campaignId: req.campaignId,
          attempts: 1,
          maxAttempts: log.maxAttempts,
          nextAttemptAt: Date.now() + 30_000,
        });
      }
    }

    this.appendLog(log);
    return log;
  }

  private appendLog(log: EmailDeliveryLog) {
    this.state.logs.unshift(log);
    if (this.state.logs.length > 1000) {
      this.state.logs = this.state.logs.slice(0, 1000);
    }
    this.saveState();
  }

  public async retryLog(logId: string): Promise<EmailDeliveryLog> {
    const log = this.state.logs.find((l) => l.id === logId);
    if (!log) {
      throw new Error('Delivery log entry not found.');
    }
    const tpl = log.templateKey ? this.state.templates.find((t) => t.key === log.templateKey) : undefined;
    const html = tpl
      ? this.renderTemplate(tpl, {
          user_name: log.recipientName || log.recipient,
          user_email: log.recipient,
        }).html
      : wrapBrandedEmailHtml({
          title: log.subject,
          bodyHtml: `<p>${escapeHtml(log.subject)}</p>`,
          companyName: this.state.settings.companyName,
          websiteUrl: this.state.settings.websiteUrl,
          supportEmail: this.state.settings.supportEmail,
          privacyUrl: this.state.settings.privacyUrl,
          termsUrl: this.state.settings.termsUrl,
        });

    const check = this.isActiveProviderConfigured();
    const now = new Date().toISOString();
    log.attempts += 1;
    log.lastAttemptAt = now;
    log.updatedAt = now;
    if (!check.configured) {
      log.status = 'failed';
      log.errorMessage = check.reason;
      this.saveState();
      return log;
    }
    const outcome = await this.dispatchViaProvider({
      provider: check.provider,
      to: log.recipient,
      subject: log.subject,
      html,
      text: log.subject,
    });
    if (outcome.accepted) {
      log.status = 'accepted';
      log.errorMessage = undefined;
      if (outcome.providerMessageId) log.providerMessageId = outcome.providerMessageId;
    } else {
      log.status = 'failed';
      log.errorMessage = outcome.error;
    }
    this.saveState();
    return log;
  }

  public async processDueJobs() {
    if (this.processingQueue || this.queue.length === 0) return;
    this.processingQueue = true;
    try {
      const nowMs = Date.now();
      const due = this.queue.filter((j) => j.nextAttemptAt <= nowMs);
      this.queue = this.queue.filter((j) => j.nextAttemptAt > nowMs);
      for (const job of due.slice(0, 20)) {
        const check = this.isActiveProviderConfigured();
        const log = this.state.logs.find((l) => l.id === job.logId);
        if (!check.configured || !log) continue;
        const outcome = await this.dispatchViaProvider({
          provider: check.provider,
          to: job.to,
          subject: job.subject,
          html: job.html,
          text: job.text,
        });
        const now = new Date().toISOString();
        log.attempts = job.attempts + 1;
        log.lastAttemptAt = now;
        log.updatedAt = now;
        if (outcome.accepted) {
          log.status = 'accepted';
          log.errorMessage = undefined;
          if (outcome.providerMessageId) log.providerMessageId = outcome.providerMessageId;
        } else {
          log.status = 'failed';
          log.errorMessage = outcome.error;
          if (log.attempts < job.maxAttempts) {
            this.queue.push({
              ...job,
              attempts: log.attempts,
              nextAttemptAt: Date.now() + 60_000 * log.attempts,
            });
          }
        }
      }
      this.saveState();
    } finally {
      this.processingQueue = false;
    }
  }

  public renderTemplate(
    template: Pick<EmailTemplate, 'subject' | 'htmlBody' | 'textBody' | 'requiredPlaceholders'>,
    vars: Record<string, string | number | undefined>,
    opts?: { bannerUrl?: string; unsubscribeUrl?: string }
  ): { subject: string; html: string; text: string; missingPlaceholders: string[] } {
    const mergedVars: Record<string, string | number | undefined> = {
      company_name: this.state.settings.companyName,
      website_url: this.state.settings.websiteUrl,
      support_email: this.state.settings.supportEmail,
      currency: 'ETB',
      ...vars,
    };

    const missingPlaceholders = (template.requiredPlaceholders || []).filter((k) => {
      const val = mergedVars[k];
      return val === undefined || val === null || String(val).trim() === '';
    });

    const subject = applyTemplatePlaceholders(template.subject, mergedVars);
    const innerHtml = applyTemplatePlaceholders(template.htmlBody, mergedVars);
    const text = applyTemplatePlaceholders(template.textBody, mergedVars);
    const html = wrapBrandedEmailHtml({
      title: subject,
      bodyHtml: innerHtml,
      companyName: this.state.settings.companyName,
      websiteUrl: this.state.settings.websiteUrl,
      supportEmail: this.state.settings.supportEmail,
      privacyUrl: this.state.settings.privacyUrl,
      termsUrl: this.state.settings.termsUrl,
      bannerUrl: opts?.bannerUrl,
      unsubscribeUrl: opts?.unsubscribeUrl,
    });

    return { subject, html, text, missingPlaceholders };
  }

  // ==================== VERIFICATION & PASSWORD RESET TOKENS ====================

  public async issueVerificationEmail(params: {
    uid: string;
    email: string;
    fullName: string;
    pendingNewEmail?: string;
    originUrl?: string;
  }): Promise<{
    sent: boolean;
    cooldownRemainingSeconds?: number;
    expiresAt?: string;
    error?: string;
    log?: EmailDeliveryLog;
    devToken?: string;
  }> {
    const targetEmail = (params.pendingNewEmail || params.email).trim().toLowerCase();
    if (!EMAIL_REGEX.test(targetEmail)) {
      return { sent: false, error: 'Invalid email address.' };
    }

    const nowMs = Date.now();
    const cooldownMs = this.state.settings.resendCooldownSeconds * 1000;
    const existingReport = this.state.verifications.find(
      (v) => v.uid === params.uid && v.email.toLowerCase() === targetEmail && v.status === 'pending'
    );
    if (existingReport) {
      const lastSentMs = Date.parse(existingReport.lastSentAt);
      if (!Number.isNaN(lastSentMs) && nowMs - lastSentMs < cooldownMs) {
        const remaining = Math.ceil((cooldownMs - (nowMs - lastSentMs)) / 1000);
        return {
          sent: false,
          cooldownRemainingSeconds: remaining,
          error: `Please wait ${remaining}s before requesting another verification email.`,
        };
      }
    }

    // Supersede any old pending verification tokens for this uid
    const nowIso = new Date(nowMs).toISOString();
    this.state.tokens.forEach((t) => {
      if (t.uid === params.uid && t.purpose === 'email_verification' && !t.usedAt) {
        t.usedAt = nowIso;
      }
    });
    this.state.verifications.forEach((v) => {
      if (v.uid === params.uid && v.status === 'pending') {
        v.status = 'superseded';
      }
    });

    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = sha256(rawToken);
    const ttlMs = this.state.settings.tokenTtlMinutes * 60_000;
    const expiresAt = new Date(nowMs + ttlMs).toISOString();

    this.state.tokens.unshift({
      id: `tok_${crypto.randomUUID()}`,
      tokenHash,
      purpose: 'email_verification',
      uid: params.uid,
      email: params.email.trim().toLowerCase(),
      ...(params.pendingNewEmail ? { pendingNewEmail: targetEmail } : {}),
      expiresAt,
      createdAt: nowIso,
    });
    if (this.state.tokens.length > 1000) this.state.tokens = this.state.tokens.slice(0, 1000);

    const report: EmailVerificationReportItem = {
      id: `ver_${crypto.randomUUID()}`,
      uid: params.uid,
      email: targetEmail,
      ...(params.pendingNewEmail ? { pendingNewEmail: targetEmail } : {}),
      status: 'pending',
      expiresAt,
      resendCount: (existingReport?.resendCount || 0) + 1,
      lastSentAt: nowIso,
      createdAt: nowIso,
    };
    this.state.verifications.unshift(report);
    if (this.state.verifications.length > 1000) {
      this.state.verifications = this.state.verifications.slice(0, 1000);
    }

    // Ensure subscriber record exists (respecting optedIn if already set)
    this.upsertSubscriber({
      uid: params.uid,
      email: targetEmail,
      fullName: params.fullName,
      group: 'customer',
      source: 'registration',
    });

    const baseUrl = (params.originUrl || this.state.settings.websiteUrl).replace(/\/+$/, '');
    const verificationLink = `${baseUrl}/?verifyEmailToken=${encodeURIComponent(rawToken)}`;
    const tpl = this.getTemplateByKey('email_verification');
    const rendered = this.renderTemplate(tpl, {
      user_name: params.fullName,
      user_email: targetEmail,
      verification_link: verificationLink,
    });

    const log = await this.sendEmail({
      to: targetEmail,
      toName: params.fullName,
      uid: params.uid,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      templateKey: 'email_verification',
    });

    this.touchAutomation('signup_verification');
    this.saveState();

    return {
      sent: log.status === 'accepted',
      expiresAt,
      log,
      ...(log.status !== 'accepted' ? { error: log.errorMessage } : {}),
      ...(process.env.NODE_ENV === 'test' || process.env.VITEST ? { devToken: rawToken } : {}),
    };
  }

  public async verifyEmailToken(rawToken: string): Promise<{
    verified: boolean;
    uid?: string;
    email?: string;
    error?: string;
  }> {
    if (!rawToken || rawToken.length < 16) {
      return { verified: false, error: 'Invalid verification token.' };
    }
    const hash = sha256(rawToken.trim());
    const token = this.state.tokens.find((t) => t.tokenHash === hash && t.purpose === 'email_verification');
    if (!token) {
      return { verified: false, error: 'Verification token is invalid or unrecognized.' };
    }
    if (token.usedAt) {
      return { verified: false, error: 'This verification link has already been used.' };
    }
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    if (nowMs > Date.parse(token.expiresAt)) {
      const rep = this.state.verifications.find((v) => v.uid === token.uid && v.status === 'pending');
      if (rep) rep.status = 'expired';
      this.saveState();
      return { verified: false, error: 'Verification link expired. Please request a new verification email.' };
    }

    token.usedAt = nowIso;
    const verifiedEmail = token.pendingNewEmail || token.email;
    const rep = this.state.verifications.find(
      (v) => v.uid === token.uid && v.email.toLowerCase() === verifiedEmail.toLowerCase() && v.status === 'pending'
    );
    if (rep) {
      rep.status = 'verified';
      rep.verifiedAt = nowIso;
    }
    this.saveState();

    // Send Welcome email if automation enabled & provider configured (best-effort)
    const welcomeRule = this.state.automationRules.find((r) => r.trigger === 'welcome');
    if (welcomeRule?.enabled && this.isActiveProviderConfigured().configured) {
      const tpl = this.getTemplateByKey('welcome');
      const rendered = this.renderTemplate(tpl, {
        user_name: verifiedEmail.split('@')[0],
        user_email: verifiedEmail,
      });
      await this.sendEmail({
        to: verifiedEmail,
        uid: token.uid,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        templateKey: 'welcome',
      });
      this.touchAutomation('welcome');
    }

    return { verified: true, uid: token.uid, email: verifiedEmail };
  }

  public async issuePasswordResetEmail(params: {
    email: string;
    fullName?: string;
    uid?: string;
    originUrl?: string;
  }): Promise<{ ok: boolean; message: string; devToken?: string }> {
    const cleanEmail = params.email.trim().toLowerCase();
    // Account enumeration protection: always return identical generic message
    const genericMsg = 'If an account exists for that email address, a password reset link has been sent.';
    if (!EMAIL_REGEX.test(cleanEmail)) {
      return { ok: true, message: genericMsg };
    }

    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = sha256(rawToken);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + this.state.settings.tokenTtlMinutes * 60_000).toISOString();

    this.state.tokens.unshift({
      id: `tok_${crypto.randomUUID()}`,
      tokenHash,
      purpose: 'password_reset',
      uid: params.uid || cleanEmail,
      email: cleanEmail,
      expiresAt,
      createdAt: nowIso,
    });

    const baseUrl = (params.originUrl || this.state.settings.websiteUrl).replace(/\/+$/, '');
    const resetLink = `${baseUrl}/?resetToken=${encodeURIComponent(rawToken)}`;
    const tpl = this.getTemplateByKey('password_reset');
    const rendered = this.renderTemplate(tpl, {
      user_name: params.fullName || cleanEmail.split('@')[0],
      user_email: cleanEmail,
      reset_password_link: resetLink,
    });

    if (this.isActiveProviderConfigured().configured) {
      await this.sendEmail({
        to: cleanEmail,
        toName: params.fullName,
        uid: params.uid,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        templateKey: 'password_reset',
      });
      this.touchAutomation('password_reset');
    }

    this.saveState();
    return {
      ok: true,
      message: genericMsg,
      ...(process.env.NODE_ENV === 'test' || process.env.VITEST ? { devToken: rawToken } : {}),
    };
  }

  public consumePasswordResetToken(rawToken: string): { valid: boolean; email?: string; error?: string } {
    const hash = sha256(rawToken.trim());
    const token = this.state.tokens.find((t) => t.tokenHash === hash && t.purpose === 'password_reset');
    if (!token) return { valid: false, error: 'Reset token is invalid.' };
    if (token.usedAt) return { valid: false, error: 'Reset token has already been used.' };
    if (Date.now() > Date.parse(token.expiresAt)) return { valid: false, error: 'Reset token expired.' };
    token.usedAt = new Date().toISOString();
    this.saveState();
    return { valid: true, email: token.email };
  }

  // ==================== TEMPLATES, SUBSCRIBERS, CAMPAIGNS ====================

  public getTemplates(): EmailTemplate[] {
    return this.state.templates;
  }

  public getTemplateByKey(key: string): EmailTemplate {
    return (
      this.state.templates.find((t) => t.key === key) ||
      this.state.templates[0]
    );
  }

  public saveTemplate(input: Partial<EmailTemplate> & { name: string; subject: string; htmlBody: string; textBody: string }, actorUid: string): EmailTemplate {
    const now = new Date().toISOString();
    const existingIdx = input.id ? this.state.templates.findIndex((t) => t.id === input.id) : -1;
    if (existingIdx >= 0) {
      const cur = this.state.templates[existingIdx];
      const updated: EmailTemplate = {
        ...cur,
        name: input.name.trim().slice(0, 120),
        category: input.category || cur.category,
        subject: input.subject.trim().slice(0, 200),
        htmlBody: input.htmlBody,
        textBody: input.textBody,
        requiredPlaceholders: input.requiredPlaceholders || cur.requiredPlaceholders,
        active: typeof input.active === 'boolean' ? input.active : cur.active,
        updatedBy: actorUid,
        updatedAt: now,
      };
      this.state.templates[existingIdx] = updated;
      this.saveState();
      return updated;
    }

    const baseKey = (input.key || input.name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/(^_|_$)/g, '') || `tpl_${Date.now()}`;
    const created: EmailTemplate = {
      id: `tpl_${crypto.randomUUID()}`,
      key: `${baseKey}_${Date.now().toString().slice(-4)}`,
      name: input.name.trim().slice(0, 120),
      category: input.category || 'marketing',
      subject: input.subject.trim().slice(0, 200),
      htmlBody: input.htmlBody,
      textBody: input.textBody,
      requiredPlaceholders: input.requiredPlaceholders || extractPlaceholders(`${input.subject} ${input.htmlBody}`),
      isSystem: false,
      active: true,
      updatedBy: actorUid,
      createdAt: now,
      updatedAt: now,
    };
    this.state.templates.unshift(created);
    this.saveState();
    return created;
  }

  public duplicateTemplate(templateId: string, actorUid: string): EmailTemplate {
    const src = this.state.templates.find((t) => t.id === templateId);
    if (!src) throw new Error('Template not found.');
    return this.saveTemplate(
      {
        name: `${src.name} (Copy)`,
        category: src.category,
        subject: src.subject,
        htmlBody: src.htmlBody,
        textBody: src.textBody,
        requiredPlaceholders: src.requiredPlaceholders,
      },
      actorUid
    );
  }

  public deleteTemplate(templateId: string) {
    const target = this.state.templates.find((t) => t.id === templateId);
    if (!target) throw new Error('Template not found.');
    if (target.isSystem) throw new Error('System templates cannot be deleted (you can edit or duplicate them).');
    this.state.templates = this.state.templates.filter((t) => t.id !== templateId);
    this.saveState();
  }

  public getSubscribers(): EmailSubscriber[] {
    return this.state.subscribers;
  }

  public upsertSubscriber(params: {
    uid?: string;
    email: string;
    fullName: string;
    group: EmailSubscriber['group'];
    optedIn?: boolean;
    source: EmailSubscriber['source'];
  }): EmailSubscriber {
    const norm = params.email.trim().toLowerCase();
    const now = new Date().toISOString();
    const existing = this.state.subscribers.find((s) => s.email.toLowerCase() === norm);
    if (existing) {
      if (params.uid && !existing.uid) existing.uid = params.uid;
      if (params.fullName) existing.fullName = params.fullName.trim().slice(0, 120);
      if (typeof params.optedIn === 'boolean') {
        existing.optedIn = params.optedIn;
        existing.unsubscribedAt = params.optedIn ? undefined : now;
      }
      existing.updatedAt = now;
      this.saveState();
      return existing;
    }

    const sub: EmailSubscriber = {
      id: `sub_${crypto.randomUUID()}`,
      ...(params.uid ? { uid: params.uid } : {}),
      email: norm,
      fullName: (params.fullName || norm.split('@')[0]).trim().slice(0, 120),
      group: params.group,
      optedIn: typeof params.optedIn === 'boolean' ? params.optedIn : true,
      ...(params.optedIn === false ? { unsubscribedAt: now } : {}),
      source: params.source,
      createdAt: now,
      updatedAt: now,
    };
    this.state.subscribers.unshift(sub);
    this.saveState();
    return sub;
  }

  public importSubscribersBulk(
    rows: Array<{ email: string; fullName?: string; group?: EmailSubscriber['group'] }>
  ): { imported: number; skipped: number } {
    let imported = 0;
    let skipped = 0;
    for (const r of rows.slice(0, 2000)) {
      const email = (r.email || '').trim().toLowerCase();
      if (!EMAIL_REGEX.test(email)) {
        skipped += 1;
        continue;
      }
      this.upsertSubscriber({
        email,
        fullName: r.fullName || email.split('@')[0],
        group: r.group || 'imported',
        source: 'csv_import',
      });
      imported += 1;
    }
    return { imported, skipped };
  }

  public unsubscribeByEmail(email: string): { ok: boolean; email: string } {
    const clean = email.trim().toLowerCase();
    const now = new Date().toISOString();
    this.upsertSubscriber({
      email: clean,
      fullName: clean.split('@')[0],
      group: 'external',
      optedIn: false,
      source: 'profile',
    });
    // Record unsubscribe metric on most recent campaign if applicable
    const lastCampaign = this.state.campaigns[0];
    if (lastCampaign) {
      lastCampaign.unsubscribedCount = (lastCampaign.unsubscribedCount || 0) + 1;
      lastCampaign.updatedAt = now;
      this.saveState();
    }
    return { ok: true, email: clean };
  }

  public getCampaigns(): EmailCampaign[] {
    return this.state.campaigns;
  }

  public createOrUpdateCampaign(
    input: Partial<EmailCampaign> & { name: string; subject: string; htmlBody: string; textBody: string },
    actorUid: string
  ): EmailCampaign {
    const now = new Date().toISOString();
    if (input.id) {
      const idx = this.state.campaigns.findIndex((c) => c.id === input.id);
      if (idx >= 0) {
        const cur = this.state.campaigns[idx];
        const next: EmailCampaign = {
          ...cur,
          name: input.name.trim().slice(0, 140),
          templateId: input.templateId || cur.templateId,
          subject: input.subject.trim().slice(0, 200),
          htmlBody: input.htmlBody,
          textBody: input.textBody,
          bannerUrl: input.bannerUrl,
          group: input.group || cur.group,
          customEmails: input.customEmails || cur.customEmails,
          scheduledFor: input.scheduledFor,
          status: input.scheduledFor ? 'scheduled' : cur.status,
          updatedAt: now,
        };
        this.state.campaigns[idx] = next;
        this.saveState();
        return next;
      }
    }

    const created: EmailCampaign = {
      id: `cmp_${crypto.randomUUID()}`,
      name: input.name.trim().slice(0, 140),
      ...(input.templateId ? { templateId: input.templateId } : {}),
      subject: input.subject.trim().slice(0, 200),
      htmlBody: input.htmlBody,
      textBody: input.textBody,
      ...(input.bannerUrl ? { bannerUrl: input.bannerUrl } : {}),
      group: input.group || 'all',
      ...(input.customEmails ? { customEmails: input.customEmails } : {}),
      ...(input.scheduledFor ? { scheduledFor: input.scheduledFor } : {}),
      status: input.scheduledFor ? 'scheduled' : 'draft',
      totalRecipients: 0,
      sentCount: 0,
      deliveredCount: 0,
      openedCount: 0,
      bouncedCount: 0,
      failedCount: 0,
      unsubscribedCount: 0,
      createdBy: actorUid,
      createdAt: now,
      updatedAt: now,
    };
    this.state.campaigns.unshift(created);
    this.saveState();
    return created;
  }

  public setCampaignStatus(campaignId: string, status: EmailCampaign['status']): EmailCampaign {
    const cmp = this.state.campaigns.find((c) => c.id === campaignId);
    if (!cmp) throw new Error('Campaign not found.');
    cmp.status = status;
    cmp.updatedAt = new Date().toISOString();
    this.saveState();
    return cmp;
  }

  public async dispatchCampaign(
    campaignId: string,
    externalRecipients: Array<{ email: string; fullName?: string; uid?: string; group?: string; verified?: boolean }> = []
  ): Promise<EmailCampaign> {
    const cmp = this.state.campaigns.find((c) => c.id === campaignId);
    if (!cmp) throw new Error('Campaign not found.');
    if (cmp.status === 'paused') return cmp;

    const candidateMap = new Map<string, { email: string; fullName: string; uid?: string }>();

    // Merge subscribers matching group
    for (const s of this.state.subscribers) {
      if (!s.optedIn) continue;
      if (cmp.group === 'customers' && s.group !== 'customer') continue;
      if (cmp.group === 'employees' && s.group !== 'employee') continue;
      candidateMap.set(s.email.toLowerCase(), { email: s.email.toLowerCase(), fullName: s.fullName, uid: s.uid });
    }

    // Merge directory / user recipients passed from client or custom list
    for (const r of externalRecipients) {
      const em = (r.email || '').trim().toLowerCase();
      if (!EMAIL_REGEX.test(em) || this.isUnsubscribed(em)) continue;
      if (cmp.group === 'customers' && r.group && r.group !== 'customer') continue;
      if (cmp.group === 'employees' && r.group && r.group !== 'employee') continue;
      if (cmp.group === 'verified' && r.verified === false) continue;
      if (!candidateMap.has(em)) {
        candidateMap.set(em, { email: em, fullName: r.fullName || em.split('@')[0], uid: r.uid });
      }
    }

    if (cmp.group === 'custom' && Array.isArray(cmp.customEmails)) {
      candidateMap.clear();
      for (const raw of cmp.customEmails) {
        const em = raw.trim().toLowerCase();
        if (EMAIL_REGEX.test(em) && !this.isUnsubscribed(em)) {
          candidateMap.set(em, { email: em, fullName: em.split('@')[0] });
        }
      }
    }

    const alreadySent = new Set(this.state.campaignSentKeys[cmp.id] || []);
    const targets = Array.from(candidateMap.values()).filter((t) => !alreadySent.has(t.email));

    cmp.status = 'sending';
    cmp.totalRecipients = Math.max(cmp.totalRecipients, alreadySent.size + targets.length);
    cmp.updatedAt = new Date().toISOString();
    this.saveState();

    // Process in controlled batches of 25
    const batchSize = 25;
    for (let i = 0; i < targets.length; i += batchSize) {
      // Re-check pause status between batches
      if ((cmp.status as string) === 'paused') break;
      const chunk = targets.slice(i, i + batchSize);
      const outcomes = await Promise.all(
        chunk.map(async (target) => {
          const unsubUrl = `${this.state.settings.websiteUrl}/?unsubscribe=${encodeURIComponent(target.email)}`;
          const rendered = this.renderTemplate(
            {
              subject: cmp.subject,
              htmlBody: cmp.htmlBody,
              textBody: cmp.textBody,
              requiredPlaceholders: [],
            },
            {
              user_name: target.fullName,
              user_email: target.email,
              unsubscribe_link: unsubUrl,
            },
            { bannerUrl: cmp.bannerUrl, unsubscribeUrl: unsubUrl }
          );
          const log = await this.sendEmail({
            to: target.email,
            toName: target.fullName,
            uid: target.uid,
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            campaignId: cmp.id,
            isMarketing: true,
          });
          return { target, log };
        })
      );

      for (const { target, log } of outcomes) {
        if (log.status === 'accepted') {
          cmp.sentCount += 1;
          alreadySent.add(target.email);
        } else {
          cmp.failedCount += 1;
        }
      }
      this.state.campaignSentKeys[cmp.id] = Array.from(alreadySent);
      cmp.updatedAt = new Date().toISOString();
      this.saveState();
    }

    if ((cmp.status as string) !== 'paused') {
      cmp.status = cmp.sentCount > 0 || targets.length === 0 ? 'completed' : 'failed';
      cmp.updatedAt = new Date().toISOString();
      this.saveState();
    }
    return cmp;
  }

  private async processScheduledCampaigns() {
    const nowMs = Date.now();
    const due = this.state.campaigns.filter(
      (c) => c.status === 'scheduled' && c.scheduledFor && Date.parse(c.scheduledFor) <= nowMs
    );
    for (const c of due) {
      await this.dispatchCampaign(c.id).catch(() => {});
    }
  }

  // ==================== WEBHOOKS, LOGS, AUTOMATION & ANALYTICS ====================

  public handleWebhookEvents(
    provider: EmailProviderType,
    events: Array<{
      messageId?: string;
      email?: string;
      event: EmailDeliveryStatus;
    }>
  ): { updated: number } {
    let updated = 0;
    const now = new Date().toISOString();
    for (const ev of events) {
      const match = this.state.logs.find(
        (l) =>
          (ev.messageId && l.providerMessageId === ev.messageId) ||
          (ev.email && l.recipient.toLowerCase() === ev.email.trim().toLowerCase() && l.provider === provider)
      );
      if (!match) continue;
      match.status = ev.event;
      match.updatedAt = now;
      if (ev.event === 'delivered') match.deliveredAt = now;
      if (ev.event === 'opened') match.openedAt = now;
      if (ev.event === 'bounced') match.bouncedAt = now;

      if (match.campaignId) {
        const cmp = this.state.campaigns.find((c) => c.id === match.campaignId);
        if (cmp) {
          if (ev.event === 'delivered') cmp.deliveredCount += 1;
          if (ev.event === 'opened') cmp.openedCount += 1;
          if (ev.event === 'bounced') cmp.bouncedCount += 1;
          cmp.updatedAt = now;
        }
      }
      updated += 1;
    }
    if (updated > 0) this.saveState();
    return { updated };
  }

  public getLogs(statusFilter?: string): EmailDeliveryLog[] {
    if (!statusFilter || statusFilter === 'all') return this.state.logs;
    return this.state.logs.filter((l) => l.status === statusFilter);
  }

  public getVerificationReports(): EmailVerificationReportItem[] {
    return this.state.verifications;
  }

  public getAutomationRules(): EmailAutomationRule[] {
    return this.state.automationRules;
  }

  public updateAutomationRule(
    ruleId: string,
    patch: Partial<Pick<EmailAutomationRule, 'enabled' | 'templateKey' | 'maxRetries' | 'retryDelaySeconds'>>
  ): EmailAutomationRule {
    const rule = this.state.automationRules.find((r) => r.id === ruleId);
    if (!rule) throw new Error('Automation rule not found.');
    if (typeof patch.enabled === 'boolean') rule.enabled = patch.enabled;
    if (typeof patch.templateKey === 'string' && patch.templateKey) rule.templateKey = patch.templateKey;
    if (typeof patch.maxRetries === 'number' && patch.maxRetries >= 0 && patch.maxRetries <= 10) {
      rule.maxRetries = Math.round(patch.maxRetries);
    }
    if (typeof patch.retryDelaySeconds === 'number' && patch.retryDelaySeconds >= 5 && patch.retryDelaySeconds <= 3600) {
      rule.retryDelaySeconds = Math.round(patch.retryDelaySeconds);
    }
    rule.updatedAt = new Date().toISOString();
    this.saveState();
    return rule;
  }

  public touchAutomation(trigger: EmailAutomationTrigger) {
    const rule = this.state.automationRules.find((r) => r.trigger === trigger);
    if (rule) {
      rule.lastTriggeredAt = new Date().toISOString();
    }
  }

  public getAnalytics(granularity: 'daily' | 'weekly' | 'monthly' = 'daily'): EmailAnalyticsSummary {
    const logs = this.state.logs;
    const totalSent = logs.length;
    const accepted = logs.filter((l) => l.status === 'accepted').length;
    const delivered = logs.filter((l) => l.status === 'delivered' || l.status === 'opened' || l.status === 'clicked').length;
    const opened = logs.filter((l) => l.status === 'opened' || l.status === 'clicked').length;
    const bounced = logs.filter((l) => l.status === 'bounced').length;
    const failed = logs.filter((l) => l.status === 'failed').length;
    const unsubscribed = this.state.subscribers.filter((s) => !s.optedIn).length;
    const verifiedUsers = this.state.verifications.filter((v) => v.status === 'verified').length;
    const pendingVerifications = this.state.verifications.filter((v) => v.status === 'pending').length;

    const pct = (num: number, den: number) => (den > 0 ? Number(((num / den) * 100).toFixed(1)) : 0);

    const bucketMap = new Map<string, { sent: number; delivered: number; opened: number; failed: number }>();
    for (const l of logs) {
      const d = new Date(l.createdAt);
      let key = l.createdAt.slice(0, 10);
      if (granularity === 'monthly') {
        key = l.createdAt.slice(0, 7);
      } else if (granularity === 'weekly') {
        const day = d.getUTCDay();
        const diff = d.getUTCDate() - day;
        const wk = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), diff));
        key = wk.toISOString().slice(0, 10);
      }
      const cur = bucketMap.get(key) || { sent: 0, delivered: 0, opened: 0, failed: 0 };
      cur.sent += 1;
      if (l.status === 'delivered' || l.status === 'opened' || l.status === 'clicked' || l.status === 'accepted') {
        cur.delivered += 1;
      }
      if (l.status === 'opened' || l.status === 'clicked') cur.opened += 1;
      if (l.status === 'failed' || l.status === 'bounced') cur.failed += 1;
      bucketMap.set(key, cur);
    }

    const series = Array.from(bucketMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14)
      .map(([bucket, stats]) => ({ bucket, ...stats }));

    return {
      totalSent,
      accepted,
      delivered,
      opened,
      bounced,
      failed,
      unsubscribed,
      verifiedUsers,
      pendingVerifications,
      deliveryRate: pct(delivered + accepted, totalSent),
      openRate: pct(opened, Math.max(delivered, accepted)),
      bounceRate: pct(bounced, totalSent),
      unsubscribeRate: pct(unsubscribed, this.state.subscribers.length),
      verificationRate: pct(verifiedUsers, verifiedUsers + pendingVerifications),
      series,
    };
  }
}
