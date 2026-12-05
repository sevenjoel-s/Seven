import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    firebaseUser: null,
    profile: null,
    authReady: true,
    portalIntent: 'customer',
    setPortalIntent: vi.fn(),
    getToken: vi.fn(async () => null),
    signInWithGoogle: vi.fn(async () => {}),
    signInWithEmail: vi.fn(async () => {}),
    registerWithEmail: vi.fn(async () => {}),
    resendVerificationEmail: vi.fn(async () => ({})),
    requestPasswordReset: vi.fn(async () => {}),
    updateAvailability: vi.fn(async () => {}),
    logout: vi.fn(async () => {}),
    authError: null,
    clearAuthError: vi.fn(),
  }),
}));

vi.mock('../src/context/ThemeContext', () => ({
  useTheme: () => ({
    theme: 'light',
    toggleTheme: vi.fn(),
  }),
}));

import { PWAInstallButton } from '../src/components/shared/PWAComponents';
import { DownloadCenter } from '../src/components/downloads/DownloadCenter';
import { PortalGateway } from '../src/components/auth/PortalGateway';

describe('Real App Download & Install UI Behavior', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/downloads/releases')) {
          return new Response(JSON.stringify({ releases: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/api/downloads/qr')) {
          return new Response(
            JSON.stringify({
              url: 'http://localhost:3000/download',
              pngDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
              svg: '<svg></svg>',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('always renders PWAInstallButton when not installed and opens dialog with real OS package download link', () => {
    render(React.createElement(PWAInstallButton));
    const trigger = screen.getByRole('button', { name: /Download \/ Install App/i });
    expect(trigger).toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByText(/Download & Install 7Sunday Meet/i)).toBeInTheDocument();
    const pkgLink = screen.getByRole('link', { name: /App Package/i });
    expect(pkgLink.getAttribute('href')).toMatch(/^\/api\/downloads\/app\/(windows|macos|linux|ios|android)$/);
  });

  it('renders real downloadable links in DownloadCenter with zero dead Coming Soon blockers', async () => {
    render(React.createElement(DownloadCenter, { embedded: true }));

    await waitFor(() => {
      expect(screen.getByText(/All Supported Platforms/i)).toBeInTheDocument();
    });

    expect(screen.queryByText(/Coming Soon/i)).not.toBeInTheDocument();

    const downloadLinks = screen
      .getAllByRole('link')
      .map((el) => el.getAttribute('href'))
      .filter((href): href is string => Boolean(href));

    expect(downloadLinks).toContain('/api/downloads/app/windows');
    expect(downloadLinks).toContain('/api/downloads/app/macos');
    expect(downloadLinks).toContain('/api/downloads/app/linux');
    expect(downloadLinks).toContain('/api/downloads/app/ios');
    expect(downloadLinks).toContain('/api/downloads/app/android');
  });

  it('renders a working Download App button on the PortalGateway login page', () => {
    const onOpenDownloads = vi.fn();
    render(
      React.createElement(PortalGateway, {
        onGuestJoinCode: vi.fn(),
        onOpenDownloads,
      })
    );

    const btn = screen.getByRole('button', { name: /Download App/i });
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onOpenDownloads).toHaveBeenCalledTimes(1);
  });
});
