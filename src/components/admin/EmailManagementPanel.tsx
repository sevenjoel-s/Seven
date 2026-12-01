import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Copy,
  FileText,
  Layers,
  Mail,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  TestTube2,
  Trash2,
  Upload,
  Users,
  Zap,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '../../context/AuthContext';
import {
  EmailAnalyticsSummary,
  EmailAutomationRule,
  EmailCampaign,
  EmailDeliveryLog,
  EmailProviderConfigPublic,
  EmailProviderType,
  EmailSubscriber,
  EmailSubscriberGroup,
  EmailSystemSettings,
  EmailTemplate,
  EmailTemplateCategory,
  EmailVerificationReportItem,
  UserAccount,
} from '../../types/domain';

type EmailSubTab =
  | 'overview'
  | 'providers'
  | 'smtp_security'
  | 'templates'
  | 'campaigns'
  | 'subscribers'
  | 'logs'
  | 'failed'
  | 'verifications'
  | 'analytics'
  | 'automation'
  | 'test';

interface EmailManagementPanelProps {
  users: UserAccount[];
}

export const EmailManagementPanel: React.FC<EmailManagementPanelProps> = ({ users }) => {
  const { profile, getToken } = useAuth();
  const isSuperAdmin = profile?.role === 'super_admin';
  const canEdit = profile?.role === 'super_admin' || profile?.role === 'company_admin' || profile?.role === 'email_admin';

  const [subTab, setSubTab] = useState<EmailSubTab>('overview');
  const [settings, setSettings] = useState<EmailSystemSettings | null>(null);
  const [providers, setProviders] = useState<EmailProviderConfigPublic[]>([]);
  const [selectedProviderKey, setSelectedProviderKey] = useState<EmailProviderType>('gmail_smtp');
  const [providerDraft, setProviderDraft] = useState<Partial<EmailProviderConfigPublic> & { secret?: string }>({});

  // SMTP / Security drafts
  const [ttlDraft, setTtlDraft] = useState(30);
  const [cooldownDraft, setCooldownDraft] = useState(60);
  const [maxRetriesDraft, setMaxRetriesDraft] = useState(3);
  const [companyNameDraft, setCompanyNameDraft] = useState('Seven Sunday Manufacturing and Trading PLC');
  const [supportEmailDraft, setSupportEmailDraft] = useState('support@sevensundayethiopia.com');
  const [websiteUrlDraft, setWebsiteUrlDraft] = useState('');

  // Templates
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [editingTpl, setEditingTpl] = useState<EmailTemplate | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplKey, setTplKey] = useState('');
  const [tplCategory, setTplCategory] = useState<EmailTemplateCategory>('transactional');
  const [tplSubject, setTplSubject] = useState('');
  const [tplHtml, setTplHtml] = useState('');
  const [tplText, setTplText] = useState('');
  const [tplPlaceholders, setTplPlaceholders] = useState('');
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);

  // Campaigns
  const [campaigns, setCampaigns] = useState<EmailCampaign[]>([]);
  const [cmpName, setCmpName] = useState('');
  const [cmpTemplateId, setCmpTemplateId] = useState('');
  const [cmpSubject, setCmpSubject] = useState('');
  const [cmpHtml, setCmpHtml] = useState('<p>Hello {{user_name}},</p><p>Discover new industrial products from Seven Sunday Ethiopia.</p>');
  const [cmpBanner, setCmpBanner] = useState('');
  const [cmpGroup, setCmpGroup] = useState<EmailSubscriberGroup>('customers');
  const [cmpCustomCsv, setCmpCustomCsv] = useState('');
  const [cmpSchedule, setCmpSchedule] = useState('');
  const [cmpPreviewMode, setCmpPreviewMode] = useState<'desktop' | 'mobile' | null>(null);

  // Subscribers
  const [subscribers, setSubscribers] = useState<EmailSubscriber[]>([]);
  const [subEmail, setSubEmail] = useState('');
  const [subName, setSubName] = useState('');
  const [subGroup, setSubGroup] = useState<'customer' | 'employee' | 'external' | 'imported'>('customer');
  const [csvImportText, setCsvImportText] = useState('');

  // Logs / Verifications / Analytics / Automation
  const [logs, setLogs] = useState<EmailDeliveryLog[]>([]);
  const [logStatusFilter, setLogStatusFilter] = useState('all');
  const [verifications, setVerifications] = useState<EmailVerificationReportItem[]>([]);
  const [analytics, setAnalytics] = useState<EmailAnalyticsSummary | null>(null);
  const [granularity, setGranularity] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [automationRules, setAutomationRules] = useState<EmailAutomationRule[]>([]);

  // Test Center
  const [testRecipient, setTestRecipient] = useState(profile?.email || '');
  const [testTemplateKey, setTestTemplateKey] = useState('welcome');
  const [testSubject, setTestSubject] = useState('7Sunday Ethiopia Test Dispatch');
  const [testBody, setTestBody] = useState('<p>Live SMTP/API verification message from 7Sunday Ethiopia.</p>');
  const [lastTestLog, setLastTestLog] = useState<EmailDeliveryLog | null>(null);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const apiFetch = async (url: string, init?: RequestInit) => {
    const token = await getToken();
    const resp = await fetch(url, {
      ...init,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers || {}),
      },
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || data.message || `Request failed (${resp.status})`);
    return data;
  };

  const syncProviderDraft = (provs: EmailProviderConfigPublic[], key: EmailProviderType) => {
    const found = provs.find((p) => p.provider === key);
    if (found) {
      setProviderDraft({ ...found, secret: '' });
    }
  };

  const loadAll = async (gran = granularity) => {
    try {
      const [provRes, tplRes, cmpRes, subRes, logRes, verRes, anaRes, autoRes] = await Promise.all([
        apiFetch('/api/email/providers').catch(() => null),
        apiFetch('/api/email/templates').catch(() => null),
        apiFetch('/api/email/campaigns').catch(() => null),
        apiFetch('/api/email/subscribers').catch(() => null),
        apiFetch('/api/email/logs').catch(() => null),
        apiFetch('/api/email/verifications').catch(() => null),
        apiFetch(`/api/email/analytics?granularity=${gran}`).catch(() => null),
        apiFetch('/api/email/automation').catch(() => null),
      ]);

      if (provRes) {
        setSettings(provRes.settings);
        setProviders(provRes.providers || []);
        setSelectedProviderKey(provRes.settings.activeProvider);
        syncProviderDraft(provRes.providers || [], provRes.settings.activeProvider);
        setTtlDraft(provRes.settings.tokenTtlMinutes);
        setCooldownDraft(provRes.settings.resendCooldownSeconds);
        setMaxRetriesDraft(provRes.settings.maxBatchRetries);
        setCompanyNameDraft(provRes.settings.companyName);
        setSupportEmailDraft(provRes.settings.supportEmail);
        setWebsiteUrlDraft(provRes.settings.websiteUrl);
      }
      if (tplRes) setTemplates(tplRes.templates || []);
      if (cmpRes) setCampaigns(cmpRes.campaigns || []);
      if (subRes) setSubscribers(subRes.subscribers || []);
      if (logRes) setLogs(logRes.logs || []);
      if (verRes) setVerifications(verRes.verifications || []);
      if (anaRes) setAnalytics(anaRes);
      if (autoRes) setAutomationRules(autoRes.rules || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load email management state.');
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  useEffect(() => {
    apiFetch(`/api/email/analytics?granularity=${granularity}`)
      .then(setAnalytics)
      .catch(() => {});
  }, [granularity]);

  const handleSelectProvider = (key: EmailProviderType) => {
    setSelectedProviderKey(key);
    syncProviderDraft(providers, key);
  };

  const handleSaveProvider = async (e: React.FormEvent, makeActive = true) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const data = await apiFetch('/api/email/providers', {
        method: 'PUT',
        body: JSON.stringify({
          ...(makeActive ? { activeProvider: selectedProviderKey } : {}),
          providerConfig: {
            provider: selectedProviderKey,
            enabled: providerDraft.enabled ?? true,
            fromName: providerDraft.fromName,
            fromEmail: providerDraft.fromEmail,
            replyToEmail: providerDraft.replyToEmail,
            smtpHost: providerDraft.smtpHost,
            smtpPort: providerDraft.smtpPort ? Number(providerDraft.smtpPort) : undefined,
            smtpEncryption: providerDraft.smtpEncryption,
            smtpUsername: providerDraft.smtpUsername,
            mailgunDomain: providerDraft.mailgunDomain,
            sesRegion: providerDraft.sesRegion,
            ...(providerDraft.secret?.trim() ? { secret: providerDraft.secret.trim() } : {}),
          },
        }),
      });
      setSettings(data.settings);
      setProviders(data.providers || []);
      syncProviderDraft(data.providers || [], selectedProviderKey);
      setNotice(`Saved ${selectedProviderKey} configuration${makeActive ? ' and set as active provider' : ''}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save provider.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSystemSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const data = await apiFetch('/api/email/providers', {
        method: 'PUT',
        body: JSON.stringify({
          tokenTtlMinutes: Number(ttlDraft),
          resendCooldownSeconds: Number(cooldownDraft),
          maxBatchRetries: Number(maxRetriesDraft),
          companyName: companyNameDraft,
          supportEmail: supportEmailDraft,
          websiteUrl: websiteUrlDraft,
        }),
      });
      setSettings(data.settings);
      setNotice('Email security, TTL, cooldown, and company compliance settings saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleTestProvider = async () => {
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/email/providers/test-connection', {
        method: 'POST',
        body: JSON.stringify({ provider: selectedProviderKey }),
      });
      setNotice(res.message);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Connection verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      await apiFetch('/api/email/templates', {
        method: 'POST',
        body: JSON.stringify({
          id: editingTpl?.id,
          key: tplKey.trim() || undefined,
          name: tplName.trim(),
          category: tplCategory,
          subject: tplSubject,
          htmlBody: tplHtml,
          textBody: tplText,
          requiredPlaceholders: tplPlaceholders
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          active: true,
        }),
      });
      setEditingTpl(null);
      setTplName('');
      setTplKey('');
      setTplSubject('');
      setTplHtml('');
      setTplText('');
      setTplPlaceholders('');
      setNotice('Email template saved cleanly.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save template.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCampaign = async (e: React.FormEvent, dispatchNow: boolean) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const customEmails = cmpCustomCsv
        .split(/[\s,;]+/)
        .map((x) => x.trim().toLowerCase())
        .filter((x) => x.includes('@'));

      const saved = await apiFetch('/api/email/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name: cmpName.trim(),
          templateId: cmpTemplateId || undefined,
          subject: cmpSubject.trim(),
          htmlBody: cmpHtml,
          bannerUrl: cmpBanner.trim() || undefined,
          group: cmpGroup,
          customEmails,
          scheduledFor: cmpSchedule || undefined,
        }),
      });

      if (dispatchNow) {
        // Resolve recipients from Firestore active users matching group
        const filteredUsers = users.filter((u) => {
          if (u.status !== 'active' || !u.email) return false;
          if (cmpGroup === 'customers') return u.accountType === 'customer';
          if (cmpGroup === 'employees') return u.accountType === 'employee';
          return true;
        });
        const disp = await apiFetch(`/api/email/campaigns/${saved.campaign.id}/dispatch`, {
          method: 'POST',
          body: JSON.stringify({
            recipients: filteredUsers.map((u) => ({ email: u.email, fullName: u.fullName, uid: u.uid })),
          }),
        });
        setNotice(
          `Campaign "${disp.campaign.name}" processed (${disp.campaign.sentCount} sent, ${disp.campaign.failedCount} failed, ${disp.campaign.unsubscribedCount} suppressed).`
        );
      } else {
        setNotice(`Campaign "${saved.campaign.name}" saved${cmpSchedule ? ' and scheduled' : ' as draft'}.`);
      }
      setCmpName('');
      setCmpSubject('');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Campaign operation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportSubscribers = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      const lines = csvImportText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const rows = lines.map((line) => {
        const [email, fullName, group] = line.split(',').map((s) => s?.trim() || '');
        return {
          email,
          fullName: fullName || email.split('@')[0],
          group: (['customer', 'employee', 'external', 'imported'].includes(group) ? group : 'imported') as
            | 'customer'
            | 'employee'
            | 'external'
            | 'imported',
        };
      });
      const res = await apiFetch('/api/email/subscribers/import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      setCsvImportText('');
      setNotice(`Imported ${res.imported} subscriber(s), skipped ${res.skipped}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Subscriber import failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/email/test-send', {
        method: 'POST',
        body: JSON.stringify({
          to: testRecipient.trim(),
          templateKey: testTemplateKey || undefined,
          subject: testSubject,
          htmlBody: testBody,
        }),
      });
      setLastTestLog(res.log);
      if (res.accepted) {
        setNotice(`Test email accepted by provider for ${testRecipient}.`);
      } else {
        setErrorMsg(res.log?.errorMessage || 'Provider rejected or could not send test email.');
      }
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Test send failed.');
    } finally {
      setBusy(false);
    }
  };

  const failedLogs = useMemo(() => logs.filter((l) => l.status === 'failed' || l.status === 'bounced'), [logs]);
  const visibleLogs = useMemo(
    () => (logStatusFilter === 'all' ? logs : logs.filter((l) => l.status === logStatusFilter)),
    [logs, logStatusFilter]
  );

  const subTabs: Array<{ id: EmailSubTab; label: string; Icon: React.ElementType; badge?: number }> = [
    { id: 'overview', label: 'Overview & DNS', Icon: Activity },
    { id: 'providers', label: 'Providers', Icon: Zap },
    { id: 'smtp_security', label: 'SMTP & Security', Icon: Settings },
    { id: 'templates', label: 'Templates', Icon: FileText, badge: templates.length },
    { id: 'campaigns', label: 'Campaigns', Icon: Layers, badge: campaigns.length },
    { id: 'subscribers', label: 'Subscribers', Icon: Users, badge: subscribers.length },
    { id: 'logs', label: 'Delivery Logs', Icon: Mail, badge: logs.length },
    { id: 'failed', label: 'Failed & Bounced', Icon: AlertTriangle, badge: failedLogs.length || undefined },
    { id: 'verifications', label: 'Verification Reports', Icon: ShieldCheck, badge: verifications.length },
    { id: 'analytics', label: 'Analytics', Icon: BarChart3 },
    { id: 'automation', label: 'Automation Rules', Icon: RefreshCw },
    { id: 'test', label: 'Test Center', Icon: TestTube2 },
  ];

  const webhookBase =
    typeof window !== 'undefined' ? `${window.location.origin}/api/email/webhooks` : '/api/email/webhooks';

  return (
    <div className="space-y-5">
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

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 p-1.5 rounded-xl bg-[#F3F5F8] dark:bg-slate-800">
        {subTabs.map(({ id, label, Icon, badge }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              subTab === id
                ? 'bg-[#1178B9] text-white'
                : 'text-[#293858] dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
            {badge !== undefined && badge > 0 && (
              <span className="px-1.5 py-0.2 rounded bg-black/15 text-[10px] tabular-nums">{badge}</span>
            )}
          </button>
        ))}
      </div>

      {/* 1. OVERVIEW & DNS */}
      {subTab === 'overview' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-[11px] text-slate-500">Total Dispatched</p>
              <p className="text-2xl font-bold text-[#082B59] dark:text-[#EAF4FF] tabular-nums">{analytics?.totalSent ?? 0}</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-[11px] text-slate-500">Delivery Rate</p>
              <p className="text-2xl font-bold text-emerald-600 tabular-nums">{analytics?.deliveryRate ?? 0}%</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-[11px] text-slate-500">Open Rate</p>
              <p className="text-2xl font-bold text-[#1178B9] tabular-nums">{analytics?.openRate ?? 0}%</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-[11px] text-slate-500">Bounce Rate</p>
              <p className="text-2xl font-bold text-amber-600 tabular-nums">{analytics?.bounceRate ?? 0}%</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-[11px] text-slate-500">Unsubscribe Rate</p>
              <p className="text-2xl font-bold text-slate-700 dark:text-slate-200 tabular-nums">{analytics?.unsubscribeRate ?? 0}%</p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-[11px] text-slate-500">Verification Rate</p>
              <p className="text-2xl font-bold text-[#082B59] dark:text-[#EAF4FF] tabular-nums">{analytics?.verificationRate ?? 0}%</p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-[#15243A] dark:text-slate-100">
              Domain Authentication (SPF, DKIM, DMARC) & Provider Webhooks
            </h3>
            <p className="text-slate-500">
              Active Provider: <strong className="text-[#082B59] dark:text-white uppercase">{settings?.activeProvider || 'unconfigured'}</strong> · Verification Token TTL:{' '}
              <strong>{settings?.tokenTtlMinutes ?? 30} min</strong> · Resend Cooldown: <strong>{settings?.resendCooldownSeconds ?? 60}s</strong>
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-mono text-[11px]">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F5F8FC] dark:bg-slate-950 p-3 space-y-1">
                <p className="font-bold text-[#082B59] dark:text-[#EAF4FF]">SPF (TXT @)</p>
                <p className="break-all text-slate-600 dark:text-slate-300">v=spf1 include:_spf.google.com include:spf.brevo.com include:amazonses.com ~all</p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F5F8FC] dark:bg-slate-950 p-3 space-y-1">
                <p className="font-bold text-[#082B59] dark:text-[#EAF4FF]">DKIM (CNAME / TXT)</p>
                <p className="break-all text-slate-600 dark:text-slate-300">Add provider DKIM selector TXT/CNAME records from Resend/Brevo/SendGrid/SES console.</p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F5F8FC] dark:bg-slate-950 p-3 space-y-1">
                <p className="font-bold text-[#082B59] dark:text-[#EAF4FF]">DMARC (TXT _dmarc)</p>
                <p className="break-all text-slate-600 dark:text-slate-300">v=DMARC1; p=quarantine; rua=mailto:dmarc@sevensundayethiopia.com; pct=100</p>
              </div>
            </div>
            <div className="rounded-lg bg-[#EAF4FF]/60 dark:bg-[#082B59]/30 p-3 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Webhook Endpoint (Delivered / Opened / Clicked / Bounced):</strong>{' '}
                <code className="font-mono">{webhookBase}/:provider</code>
              </span>
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(`${webhookBase}/${settings?.activeProvider || 'resend'}`)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-medium"
              >
                <Copy className="w-3 h-3" /> Copy Active Webhook URL
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. PROVIDERS */}
      {subTab === 'providers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 space-y-2">
            {providers.map((p) => (
              <button
                key={p.provider}
                type="button"
                onClick={() => handleSelectProvider(p.provider)}
                className={`w-full text-left rounded-xl border p-3.5 text-xs transition-colors flex items-center justify-between ${
                  selectedProviderKey === p.provider
                    ? 'border-[#1178B9] bg-[#EAF4FF] dark:bg-[#082B59]/50'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                }`}
              >
                <div>
                  <p className="font-bold text-[#15243A] dark:text-slate-100">{p.label}</p>
                  <p className="text-[11px] text-slate-500">
                    {p.hasSecret ? `Secret stored (${p.maskedSecret})` : 'No credentials stored'}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  {settings?.activeProvider === p.provider && (
                    <span className="px-2 py-0.5 rounded bg-[#082B59] text-white text-[10px] font-bold">ACTIVE</span>
                  )}
                  <span className={`text-[10px] font-semibold ${p.enabled ? 'text-emerald-600' : 'text-slate-400'}`}>
                    {p.enabled ? 'Enabled' : 'Disabled'}
                  </span>
                </div>
              </button>
            ))}
          </div>

          <form onSubmit={(e) => handleSaveProvider(e, true)} className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#15243A] dark:text-slate-100">
                Configure {providerDraft.label || selectedProviderKey} (AES-256-GCM Encrypted Secrets)
              </h3>
              {!isSuperAdmin && (
                <span className="text-[11px] text-amber-600 font-semibold">Read-Only (Super Admin required to save secrets)</span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">From Display Name</label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={providerDraft.fromName || ''}
                  onChange={(e) => setProviderDraft({ ...providerDraft, fromName: e.target.value })}
                  className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">From Email</label>
                <input
                  type="email"
                  disabled={!isSuperAdmin}
                  value={providerDraft.fromEmail || ''}
                  onChange={(e) => setProviderDraft({ ...providerDraft, fromEmail: e.target.value })}
                  className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Reply-To Email</label>
                <input
                  type="email"
                  disabled={!isSuperAdmin}
                  value={providerDraft.replyToEmail || ''}
                  onChange={(e) => setProviderDraft({ ...providerDraft, replyToEmail: e.target.value })}
                  className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  {selectedProviderKey.includes('smtp') || selectedProviderKey === 'amazon_ses'
                    ? 'SMTP Password / App Password'
                    : 'Provider API Key'}{' '}
                  {providerDraft.hasSecret ? `(Saved: ${providerDraft.maskedSecret})` : ''}
                </label>
                <input
                  type="password"
                  disabled={!isSuperAdmin}
                  value={providerDraft.secret || ''}
                  onChange={(e) => setProviderDraft({ ...providerDraft, secret: e.target.value })}
                  placeholder={providerDraft.hasSecret ? 'Leave blank to keep stored encrypted secret' : 'Enter secret / app password'}
                  className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
                />
              </div>

              {(selectedProviderKey === 'gmail_smtp' || selectedProviderKey === 'custom_smtp' || selectedProviderKey === 'amazon_ses') && (
                <>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">SMTP Host</label>
                    <input
                      type="text"
                      disabled={!isSuperAdmin}
                      value={providerDraft.smtpHost || ''}
                      onChange={(e) => setProviderDraft({ ...providerDraft, smtpHost: e.target.value })}
                      className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Port</label>
                      <input
                        type="number"
                        disabled={!isSuperAdmin}
                        value={providerDraft.smtpPort || 587}
                        onChange={(e) => setProviderDraft({ ...providerDraft, smtpPort: Number(e.target.value) })}
                        className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Encryption</label>
                      <select
                        disabled={!isSuperAdmin}
                        value={providerDraft.smtpEncryption || 'starttls'}
                        onChange={(e) =>
                          setProviderDraft({
                            ...providerDraft,
                            smtpEncryption: e.target.value as EmailProviderConfigPublic['smtpEncryption'],
                          })
                        }
                        className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-2"
                      >
                        <option value="ssl">SSL / TLS (465)</option>
                        <option value="starttls">STARTTLS (587)</option>
                        <option value="tls">TLS</option>
                        <option value="none">None</option>
                      </select>
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-slate-500 mb-1">SMTP Username</label>
                    <input
                      type="text"
                      disabled={!isSuperAdmin}
                      value={providerDraft.smtpUsername || ''}
                      onChange={(e) => setProviderDraft({ ...providerDraft, smtpUsername: e.target.value })}
                      className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
                    />
                  </div>
                </>
              )}

              {selectedProviderKey === 'mailgun' && (
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-500 mb-1">Mailgun Sending Domain</label>
                  <input
                    type="text"
                    disabled={!isSuperAdmin}
                    value={providerDraft.mailgunDomain || ''}
                    onChange={(e) => setProviderDraft({ ...providerDraft, mailgunDomain: e.target.value })}
                    placeholder="mg.sevensundayethiopia.com"
                    className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
                  />
                </div>
              )}
            </div>

            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                disabled={!isSuperAdmin}
                checked={Boolean(providerDraft.enabled)}
                onChange={(e) => setProviderDraft({ ...providerDraft, enabled: e.target.checked })}
              />
              Enable this email provider
            </label>

            {providerDraft.lastTestedAt && (
              <div className="p-3 rounded-lg bg-[#F5F8FC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                Last Connection Check ({new Date(providerDraft.lastTestedAt).toLocaleString()}):{' '}
                <strong className={providerDraft.lastTestStatus === 'ok' ? 'text-emerald-600' : 'text-red-600'}>
                  {providerDraft.lastTestMessage}
                </strong>
              </div>
            )}

            {isSuperAdmin && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-[#1178B9] hover:bg-[#0D6096] disabled:opacity-50 text-white font-semibold"
                >
                  Save & Set Active Provider
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleTestProvider}
                  className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-[#EAF4FF] font-semibold"
                >
                  Test Connection
                </button>
              </div>
            )}
          </form>
        </div>
      )}

      {/* 3. SMTP & SECURITY SETTINGS */}
      {subTab === 'smtp_security' && (
        <form onSubmit={handleSaveSystemSettings} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 text-xs max-w-3xl">
          <h3 className="text-sm font-bold text-[#15243A] dark:text-slate-100">
            Token Security, Rate Limits & Brand Footer Metadata
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Verification Token TTL (min)</label>
              <input
                type="number"
                min={5}
                max={1440}
                disabled={!isSuperAdmin}
                value={ttlDraft}
                onChange={(e) => setTtlDraft(Number(e.target.value))}
                className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Resend Cooldown (sec)</label>
              <input
                type="number"
                min={10}
                max={600}
                disabled={!isSuperAdmin}
                value={cooldownDraft}
                onChange={(e) => setCooldownDraft(Number(e.target.value))}
                className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Max Retry Attempts</label>
              <input
                type="number"
                min={0}
                max={10}
                disabled={!isSuperAdmin}
                value={maxRetriesDraft}
                onChange={(e) => setMaxRetriesDraft(Number(e.target.value))}
                className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Legal Company Name</label>
              <input
                type="text"
                disabled={!isSuperAdmin}
                value={companyNameDraft}
                onChange={(e) => setCompanyNameDraft(e.target.value)}
                className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Support Email</label>
              <input
                type="email"
                disabled={!isSuperAdmin}
                value={supportEmailDraft}
                onChange={(e) => setSupportEmailDraft(e.target.value)}
                className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Public Website URL (used for verification & unsubscribe links)</label>
            <input
              type="url"
              disabled={!isSuperAdmin}
              value={websiteUrlDraft}
              onChange={(e) => setWebsiteUrlDraft(e.target.value)}
              className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
            />
          </div>

          {isSuperAdmin && (
            <button type="submit" disabled={busy} className="min-h-[40px] px-4 py-2 rounded-lg bg-[#082B59] hover:bg-[#1178B9] text-white font-semibold">
              Save Security & Compliance Settings
            </button>
          )}
        </form>
      )}

      {/* 4. TEMPLATES */}
      {subTab === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={handleSaveTemplate} className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-xs h-fit">
            <h3 className="text-sm font-bold text-[#15243A] dark:text-slate-100">
              {editingTpl ? `Edit Template: ${editingTpl.name}` : 'Create Custom Email Template'}
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                placeholder="Template Name"
                className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
              />
              <input
                type="text"
                disabled={Boolean(editingTpl?.isSystem)}
                value={tplKey}
                onChange={(e) => setTplKey(e.target.value)}
                placeholder="Template Key (optional)"
                className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3 font-mono"
              />
            </div>
            <select
              value={tplCategory}
              onChange={(e) => setTplCategory(e.target.value as EmailTemplateCategory)}
              className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
            >
              <option value="transactional">Transactional</option>
              <option value="security">Security</option>
              <option value="billing">Billing</option>
              <option value="marketing">Marketing</option>
              <option value="system">System</option>
            </select>
            <input
              type="text"
              required
              value={tplSubject}
              onChange={(e) => setTplSubject(e.target.value)}
              placeholder="Email Subject (supports {{user_name}})"
              className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
            />
            <input
              type="text"
              value={tplPlaceholders}
              onChange={(e) => setTplPlaceholders(e.target.value)}
              placeholder="Required placeholders (comma separated, e.g. user_name,order_number)"
              className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3 font-mono"
            />
            <textarea
              rows={5}
              required
              value={tplHtml}
              onChange={(e) => setTplHtml(e.target.value)}
              placeholder="HTML Body with {{placeholders}}..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3 py-2 font-mono text-[11px]"
            />
            <textarea
              rows={2}
              value={tplText}
              onChange={(e) => setTplText(e.target.value)}
              placeholder="Plain text fallback..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3 py-2 text-[11px]"
            />
            <div className="flex gap-2">
              {canEdit && (
                <button type="submit" disabled={busy} className="flex-1 min-h-[40px] rounded-lg bg-[#1178B9] hover:bg-[#0D6096] text-white font-semibold">
                  {editingTpl ? 'Save Changes' : 'Create Template'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setPreviewHtml(tplHtml || '<p>No HTML entered yet.</p>')}
                className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold"
              >
                Preview
              </button>
            </div>
          </form>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            <div className="px-5 py-3 font-bold text-sm">Branded Email Templates ({templates.length})</div>
            {templates.map((tpl) => (
              <div key={tpl.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[#15243A] dark:text-slate-100">{tpl.name}</span>
                    <span className="px-2 py-0.5 rounded bg-[#EAF4FF] dark:bg-[#082B59] text-[#082B59] dark:text-[#EAF4FF] text-[10px] font-mono">
                      {tpl.key}
                    </span>
                    <span className="text-[10px] uppercase text-slate-400">{tpl.category}</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 truncate">{tpl.subject}</p>
                  {tpl.requiredPlaceholders.length > 0 && (
                    <p className="text-[10px] font-mono text-slate-400">
                      Placeholders: {tpl.requiredPlaceholders.map((p) => `{{${p}}}`).join(', ')}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPreviewHtml(tpl.htmlBody)}
                    className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-[#EAF4FF]"
                  >
                    Preview
                  </button>
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTpl(tpl);
                          setTplName(tpl.name);
                          setTplKey(tpl.key);
                          setTplCategory(tpl.category);
                          setTplSubject(tpl.subject);
                          setTplHtml(tpl.htmlBody);
                          setTplText(tpl.textBody);
                          setTplPlaceholders(tpl.requiredPlaceholders.join(', '));
                        }}
                        className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-[#EAF4FF]"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => apiFetch(`/api/email/templates/${tpl.id}/duplicate`, { method: 'POST' }).then(() => loadAll())}
                        className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-[#EAF4FF]"
                      >
                        Duplicate
                      </button>
                      {!tpl.isSystem && (
                        <button
                          type="button"
                          onClick={() => apiFetch(`/api/email/templates/${tpl.id}`, { method: 'DELETE' }).then(() => loadAll())}
                          className="p-1 text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. CAMPAIGNS */}
      {subTab === 'campaigns' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={(e) => handleCreateCampaign(e, false)} className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-[#15243A] dark:text-slate-100">Bulk Email Campaign Composer</h3>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={cmpName}
                onChange={(e) => setCmpName(e.target.value)}
                placeholder="Campaign Name"
                className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
              />
              <select
                value={cmpTemplateId}
                onChange={(e) => {
                  setCmpTemplateId(e.target.value);
                  const found = templates.find((t) => t.id === e.target.value);
                  if (found) {
                    setCmpSubject(found.subject);
                    setCmpHtml(found.htmlBody);
                  }
                }}
                className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-2"
              >
                <option value="">Start from template (optional)</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            <input
              type="text"
              required
              value={cmpSubject}
              onChange={(e) => setCmpSubject(e.target.value)}
              placeholder="Email Subject"
              className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={cmpGroup}
                onChange={(e) => setCmpGroup(e.target.value as EmailSubscriberGroup)}
                className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-2"
              >
                <option value="all">All Verified Users & Opted-In Subscribers</option>
                <option value="customers">Customers Only</option>
                <option value="employees">Employees Only</option>
                <option value="custom">Custom CSV Email List Only</option>
              </select>
              <input
                type="datetime-local"
                value={cmpSchedule}
                onChange={(e) => setCmpSchedule(e.target.value)}
                className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-2"
              />
            </div>
            <input
              type="url"
              value={cmpBanner}
              onChange={(e) => setCmpBanner(e.target.value)}
              placeholder="Optional Header Banner Image URL"
              className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
            />
            <textarea
              rows={2}
              value={cmpCustomCsv}
              onChange={(e) => setCmpCustomCsv(e.target.value)}
              placeholder="Optional extra / custom CSV emails (comma or newline separated)"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3 py-2"
            />
            <textarea
              rows={5}
              required
              value={cmpHtml}
              onChange={(e) => setCmpHtml(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3 py-2 font-mono text-[11px]"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !cmpName.trim() || !cmpSubject.trim()}
                onClick={(e) => handleCreateCampaign(e, true)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1178B9] hover:bg-[#0D6096] disabled:opacity-50 text-white font-semibold"
              >
                <Send className="w-3.5 h-3.5" /> Save & Send Batch Now
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-[#082B59] text-white font-semibold"
              >
                {cmpSchedule ? 'Schedule Campaign' : 'Save Draft'}
              </button>
              <button
                type="button"
                onClick={() => setCmpPreviewMode('desktop')}
                className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Desktop / Mobile Preview
              </button>
            </div>
          </form>

          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            <div className="px-5 py-3 font-bold text-sm">Campaign History & Queue ({campaigns.length})</div>
            {campaigns.length === 0 ? (
              <p className="p-8 text-center text-slate-500">No email campaigns created yet.</p>
            ) : (
              campaigns.map((c) => (
                <div key={c.id} className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-sm">{c.name}</p>
                      <p className="text-slate-500">{c.subject}</p>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-[#EAF4FF] text-[#082B59] uppercase font-bold text-[10px]">
                      {c.status}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                    <span>
                      Sent: <strong>{c.sentCount}</strong>/{c.totalRecipients} · Failed: <strong>{c.failedCount}</strong> · Suppressed: <strong>{c.unsubscribedCount}</strong>
                    </span>
                    <div className="flex gap-1.5">
                      {c.status !== 'paused' ? (
                        <button
                          type="button"
                          onClick={() => apiFetch(`/api/email/campaigns/${c.id}/status`, { method: 'POST', body: JSON.stringify({ status: 'paused' }) }).then(() => loadAll())}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200"
                        >
                          <Pause className="w-3 h-3" /> Pause
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => apiFetch(`/api/email/campaigns/${c.id}/status`, { method: 'POST', body: JSON.stringify({ status: 'scheduled' }) }).then(() => loadAll())}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1178B9] text-white"
                        >
                          <Play className="w-3 h-3" /> Resume
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 6. SUBSCRIBERS */}
      {subTab === 'subscribers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
          <div className="lg:col-span-5 space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                try {
                  await apiFetch('/api/email/subscribers', {
                    method: 'POST',
                    body: JSON.stringify({ email: subEmail, fullName: subName, group: subGroup, optedIn: true }),
                  });
                  setSubEmail('');
                  setSubName('');
                  setNotice('Subscriber saved.');
                  await loadAll();
                } catch (err) {
                  setErrorMsg(err instanceof Error ? err.message : 'Unable to save subscriber.');
                } finally {
                  setBusy(false);
                }
              }}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
            >
              <h3 className="text-sm font-bold flex items-center gap-2"><Plus className="w-4 h-4 text-[#1178B9]" /> Add Subscriber</h3>
              <input type="email" required value={subEmail} onChange={(e) => setSubEmail(e.target.value)} placeholder="email@example.com" className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3" />
              <div className="grid grid-cols-2 gap-2">
                <input type="text" value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="Full Name" className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3" />
                <select value={subGroup} onChange={(e) => setSubGroup(e.target.value as typeof subGroup)} className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-2">
                  <option value="customer">Customer</option>
                  <option value="employee">Employee</option>
                  <option value="external">External</option>
                </select>
              </div>
              <button type="submit" disabled={busy} className="w-full min-h-[38px] rounded-lg bg-[#1178B9] text-white font-semibold">Add Subscriber</button>
            </form>

            <form onSubmit={handleImportSubscribers} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h3 className="text-sm font-bold flex items-center gap-2"><Upload className="w-4 h-4 text-[#1178B9]" /> Bulk CSV Import</h3>
              <textarea
                rows={4}
                required
                value={csvImportText}
                onChange={(e) => setCsvImportText(e.target.value)}
                placeholder={'buyer1@company.et, Abebe Bikila, customer\nsales@partner.et, Tigist Alemu, external'}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3 py-2 font-mono text-[11px]"
              />
              <button type="submit" disabled={busy} className="w-full min-h-[38px] rounded-lg bg-[#082B59] text-white font-semibold">Import CSV Rows</button>
            </form>
          </div>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 font-bold text-sm">
              Subscriber Registry & Opt-Out Suppression ({subscribers.length})
            </div>
            <table className="w-full text-left">
              <thead className="bg-[#EAF4FF] dark:bg-slate-950 text-[#082B59] dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">Subscriber</th>
                  <th className="px-4 py-2.5">Group</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {subscribers.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-2.5">
                      <p className="font-semibold">{s.fullName}</p>
                      <p className="text-slate-500">{s.email}</p>
                    </td>
                    <td className="px-4 py-2.5 capitalize">{s.group}</td>
                    <td className="px-4 py-2.5">
                      <span className={`px-2 py-0.5 rounded font-semibold text-[10px] ${s.optedIn ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                        {s.optedIn ? 'Opted In' : 'Unsubscribed'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          apiFetch('/api/email/subscribers', {
                            method: 'POST',
                            body: JSON.stringify({ email: s.email, fullName: s.fullName, group: s.group, optedIn: !s.optedIn }),
                          }).then(() => loadAll())
                        }
                        className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-[#EAF4FF]"
                      >
                        {s.optedIn ? 'Unsubscribe' : 'Re-Opt In'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 7. DELIVERY LOGS */}
      {subTab === 'logs' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto text-xs">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-sm">Real-Time Delivery Logs ({visibleLogs.length})</span>
            <select
              value={logStatusFilter}
              onChange={(e) => setLogStatusFilter(e.target.value)}
              className="min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 px-2.5"
            >
              <option value="all">All Statuses</option>
              <option value="queued">Queued</option>
              <option value="accepted">Accepted</option>
              <option value="delivered">Delivered</option>
              <option value="opened">Opened</option>
              <option value="bounced">Bounced</option>
              <option value="failed">Failed</option>
            </select>
          </div>
          <table className="w-full text-left">
            <thead className="bg-[#EAF4FF] dark:bg-slate-950 text-[#082B59] dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5">Recipient</th>
                <th className="px-4 py-2.5">Subject / Template</th>
                <th className="px-4 py-2.5">Provider</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleLogs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2.5 font-medium">{l.recipient}</td>
                  <td className="px-4 py-2.5">
                    <p className="truncate max-w-[260px]">{l.subject}</p>
                    {l.errorMessage && <p className="text-[11px] text-red-600">{l.errorMessage}</p>}
                  </td>
                  <td className="px-4 py-2.5 font-mono">{l.provider}</td>
                  <td className="px-4 py-2.5">
                    <span className="px-2 py-0.5 rounded bg-[#EAF4FF] text-[#082B59] uppercase font-bold text-[10px]">
                      {l.status}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 tabular-nums text-slate-500">{new Date(l.updatedAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 8. FAILED & BOUNCED */}
      {subTab === 'failed' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          <div className="px-5 py-3 font-bold text-sm">Failed & Bounced Dispatch Queue ({failedLogs.length})</div>
          {failedLogs.length === 0 ? (
            <p className="p-8 text-center text-slate-500">Zero failed or bounced emails recorded.</p>
          ) : (
            failedLogs.map((l) => (
              <div key={l.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-bold">{l.recipient} · {l.subject}</p>
                  <p className="text-red-600 mt-0.5">{l.errorMessage || 'Bounce reported by recipient mail server'}</p>
                  <p className="text-slate-400 tabular-nums">Attempts: {l.attempts}/{l.maxAttempts} · {new Date(l.updatedAt).toLocaleString()}</p>
                </div>
                <button
                  type="button"
                  onClick={() => apiFetch(`/api/email/logs/${l.id}/retry`, { method: 'POST' }).then(() => loadAll())}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1178B9] text-white font-semibold"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Retry Now
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* 9. VERIFICATION REPORTS */}
      {subTab === 'verifications' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto text-xs">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 font-bold text-sm">
            One-Time Email Verification & Email Change Reports ({verifications.length})
          </div>
          <table className="w-full text-left">
            <thead className="bg-[#EAF4FF] dark:bg-slate-950 text-[#082B59] dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5">Account Email</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Resends</th>
                <th className="px-4 py-2.5">Expires At</th>
                <th className="px-4 py-2.5">Verified At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {verifications.map((v) => (
                <tr key={v.id}>
                  <td className="px-4 py-2.5">
                    <p className="font-semibold">{v.pendingNewEmail || v.email}</p>
                    {v.pendingNewEmail && <p className="text-[11px] text-slate-400">Changing from {v.email}</p>}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className={`px-2 py-0.5 rounded uppercase font-bold text-[10px] ${
                      v.status === 'verified' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
                    }`}>
                      {v.status}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 tabular-nums">{v.resendCount}</td>
                  <td className="px-4 py-2.5 tabular-nums text-slate-500">{new Date(v.expiresAt).toLocaleString()}</td>
                  <td className="px-4 py-2.5 tabular-nums text-slate-500">{v.verifiedAt ? new Date(v.verifiedAt).toLocaleString() : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 10. ANALYTICS */}
      {subTab === 'analytics' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#15243A] dark:text-slate-100">Email Engagement & Verification Analytics</h3>
            <div className="flex gap-1 p-1 rounded-lg bg-[#F3F5F8] dark:bg-slate-800">
              {(['daily', 'weekly', 'monthly'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGranularity(g)}
                  className={`px-3 py-1 rounded capitalize font-semibold ${
                    granularity === g ? 'bg-[#082B59] text-white' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics?.series || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="bucket" fontSize={11} />
                <YAxis fontSize={11} allowDecimals={false} />
                <Tooltip />
                <Legend />
                <Bar dataKey="sent" name="Sent" fill="#082B59" radius={[4, 4, 0, 0]} />
                <Bar dataKey="delivered" name="Delivered" fill="#1178B9" radius={[4, 4, 0, 0]} />
                <Bar dataKey="opened" name="Opened" fill="#087CEB" radius={[4, 4, 0, 0]} />
                <Bar dataKey="failed" name="Failed" fill="#ef4444" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* 11. AUTOMATION RULES */}
      {subTab === 'automation' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          <div className="px-5 py-3 font-bold text-sm">Automated Event Triggers & Retry Policies ({automationRules.length})</div>
          {automationRules.map((rule) => (
            <div key={rule.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="font-bold text-sm">{rule.name}</p>
                <p className="text-slate-500">{rule.description}</p>
                <p className="text-[11px] font-mono text-slate-400 mt-1">
                  Trigger: {rule.trigger} · Template: {rule.templateKey} · Max Retries: {rule.maxRetries}
                </p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() =>
                    apiFetch(`/api/email/automation/${rule.id}`, {
                      method: 'PUT',
                      body: JSON.stringify({ enabled: !rule.enabled }),
                    }).then(() => loadAll())
                  }
                  className={`min-h-[36px] px-3.5 py-1.5 rounded-lg font-semibold ${
                    rule.enabled ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {rule.enabled ? 'Enabled' : 'Disabled'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 12. TEST CENTER */}
      {subTab === 'test' && (
        <form onSubmit={handleSendTestEmail} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 text-xs max-w-2xl">
          <h3 className="text-sm font-bold text-[#15243A] dark:text-slate-100">Live Email Dispatch & Template Test Center</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Recipient Email *</label>
              <input
                type="email"
                required
                value={testRecipient}
                onChange={(e) => setTestRecipient(e.target.value)}
                className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Template (or custom)</label>
              <select
                value={testTemplateKey}
                onChange={(e) => setTestTemplateKey(e.target.value)}
                className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-2"
              >
                <option value="">Custom Subject / Body</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.key}>{t.name} ({t.key})</option>
                ))}
              </select>
            </div>
          </div>

          {!testTemplateKey && (
            <>
              <input
                type="text"
                value={testSubject}
                onChange={(e) => setTestSubject(e.target.value)}
                className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3"
              />
              <textarea
                rows={4}
                value={testBody}
                onChange={(e) => setTestBody(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F5F8FC] dark:bg-slate-950 px-3 py-2 font-mono text-[11px]"
              />
            </>
          )}

          <button type="submit" disabled={busy} className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1178B9] hover:bg-[#0D6096] text-white font-semibold">
            <Send className="w-3.5 h-3.5" /> {busy ? 'Dispatching...' : 'Send Live Test Email'}
          </button>

          {lastTestLog && (
            <div className="p-3 rounded-lg bg-[#F5F8FC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <CheckCircle2 className={`w-4 h-4 ${lastTestLog.status === 'accepted' ? 'text-emerald-600' : 'text-red-600'}`} />
                Provider Status: {lastTestLog.status.toUpperCase()} ({lastTestLog.provider})
              </p>
              {lastTestLog.providerMessageId && <p className="font-mono text-[11px]">Message ID: {lastTestLog.providerMessageId}</p>}
              {lastTestLog.errorMessage && <p className="text-red-600">{lastTestLog.errorMessage}</p>}
            </div>
          )}
        </form>
      )}

      {/* HTML Preview Modal */}
      {previewHtml !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#082B59]/70 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl">
            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-bold">
              <span>Responsive Email Template Preview</span>
              <button type="button" onClick={() => setPreviewHtml(null)} className="px-2 py-1 rounded border">Close</button>
            </div>
            <iframe title="Email template preview" srcDoc={previewHtml} className="w-full h-[65vh] bg-white" sandbox="" />
          </div>
        </div>
      )}

      {/* Campaign Desktop / Mobile Preview Modal */}
      {cmpPreviewMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#082B59]/70 p-4">
          <div className="w-full max-w-3xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl">
            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-bold">
              <span>Campaign Preview — {cmpSubject || 'No Subject'}</span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setCmpPreviewMode('desktop')} className={`px-2 py-1 rounded ${cmpPreviewMode === 'desktop' ? 'bg-[#082B59] text-white' : 'border'}`}>Desktop</button>
                <button type="button" onClick={() => setCmpPreviewMode('mobile')} className={`px-2 py-1 rounded ${cmpPreviewMode === 'mobile' ? 'bg-[#082B59] text-white' : 'border'}`}>Mobile (375px)</button>
                <button type="button" onClick={() => setCmpPreviewMode(null)} className="px-2 py-1 rounded border">Close</button>
              </div>
            </div>
            <div className="p-4 bg-slate-100 dark:bg-slate-950 flex justify-center">
              <iframe
                title="Campaign preview"
                srcDoc={`${cmpBanner ? `<img src="${cmpBanner.replace(/"/g, '')}" style="max-width:100%;margin-bottom:16px;" />` : ''}${cmpHtml}`}
                className={`bg-white border rounded-lg h-[60vh] ${cmpPreviewMode === 'mobile' ? 'w-[375px]' : 'w-full'}`}
                sandbox=""
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
