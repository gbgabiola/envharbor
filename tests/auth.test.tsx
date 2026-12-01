// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { AuthGate } from '../src/components/auth-gate';
const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  assurance: vi.fn(),
  access: vi.fn(),
  factors: vi.fn(),
  subscribe: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
}));
vi.mock('../src/lib/supabase', () => ({
  demoMode: false,
  supabase: {
    rpc: mocks.access,
    auth: {
      getSession: mocks.getSession,
      onAuthStateChange: mocks.subscribe,
      mfa: { getAuthenticatorAssuranceLevel: mocks.assurance, listFactors: mocks.factors },
    },
  },
}));
beforeEach(() => {
  mocks.getSession.mockResolvedValue({
    data: { session: { user: { id: '10000000-0000-4000-8000-000000000001' } } },
    error: null,
  });
  mocks.assurance.mockResolvedValue({
    data: { currentLevel: 'aal2', nextLevel: 'aal2' },
    error: null,
  });
  mocks.access.mockReset().mockResolvedValue({ data: true, error: null });
  mocks.factors.mockResolvedValue({ data: { totp: [] }, error: null });
});
afterEach(cleanup);
describe('authentication gate', () => {
  it('renders vault content only after owner and MFA checks', async () => {
    render(
      <AuthGate>
        <div>Protected vault</div>
      </AuthGate>,
    );
    expect(screen.queryByText('Protected vault')).toBeNull();
    await screen.findByText('Protected vault');
    expect(mocks.access).toHaveBeenCalledWith('vault_access');
  });
  it('denies an authenticated non-owner', async () => {
    mocks.access.mockResolvedValue({ data: false, error: null });
    render(
      <AuthGate>
        <div>Protected vault</div>
      </AuthGate>,
    );
    await screen.findByRole('heading', { name: 'This vault is private.' });
    expect(screen.queryByText('Protected vault')).toBeNull();
  });
  it('requires authenticator enrollment before vault access at aal1', async () => {
    mocks.assurance.mockResolvedValue({
      data: { currentLevel: 'aal1', nextLevel: 'aal1' },
      error: null,
    });
    render(
      <AuthGate>
        <div>Protected vault</div>
      </AuthGate>,
    );
    await screen.findByRole('button', { name: 'Set up authenticator' });
    expect(mocks.access).not.toHaveBeenCalled();
    expect(screen.queryByText('Protected vault')).toBeNull();
  });
  it('fails closed when authorization is unavailable', async () => {
    mocks.access.mockResolvedValue({ data: null, error: new Error('unavailable') });
    render(
      <AuthGate>
        <div>Protected vault</div>
      </AuthGate>,
    );
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Unable to reach your vault.' })).toBeTruthy(),
    );
    expect(screen.queryByText('Protected vault')).toBeNull();
  });
});
