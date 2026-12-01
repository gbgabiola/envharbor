// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { AuthGate } from '../src/components/auth-gate';
const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('../src/lib/backend', () => ({
  demoMode: false,
  api: mocks.api,
  signOut: vi.fn(),
  BackendError: class extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  },
}));
beforeEach(() => {
  mocks.api
    .mockReset()
    .mockResolvedValue({ userId: 'owner', owner: true, enrolled: true, verified: true });
});
afterEach(cleanup);
describe('authentication gate', () => {
  it('renders sign-in for an anonymous session without exposing vault content', async () => {
    mocks.api.mockResolvedValue(null);
    render(
      <AuthGate>
        <div>Protected vault</div>
      </AuthGate>,
    );
    await screen.findByRole('button', { name: 'Continue with GitHub' });
    expect(screen.queryByText('Protected vault')).toBeNull();
  });
  it('renders vault content only after server owner and MFA checks', async () => {
    render(
      <AuthGate>
        <div>Protected vault</div>
      </AuthGate>,
    );
    expect(screen.queryByText('Protected vault')).toBeNull();
    await screen.findByText('Protected vault');
    expect(mocks.api).toHaveBeenCalledWith('session');
  });
  it('denies an authenticated non-owner', async () => {
    mocks.api.mockResolvedValue({ userId: 'other', owner: false, enrolled: true, verified: false });
    render(
      <AuthGate>
        <div>Protected vault</div>
      </AuthGate>,
    );
    await screen.findByRole('heading', { name: 'This vault is private.' });
    expect(screen.queryByText('Protected vault')).toBeNull();
  });
  it('requires authenticator enrollment before vault access', async () => {
    mocks.api.mockResolvedValue({ userId: 'owner', owner: true, enrolled: false, verified: false });
    render(
      <AuthGate>
        <div>Protected vault</div>
      </AuthGate>,
    );
    await screen.findByRole('button', { name: 'Set up authenticator' });
    expect(screen.queryByText('Protected vault')).toBeNull();
  });
  it('requires a new MFA challenge even for an enrolled GitHub user', async () => {
    mocks.api.mockResolvedValue({ userId: 'owner', owner: true, enrolled: true, verified: false });
    render(
      <AuthGate>
        <div>Protected vault</div>
      </AuthGate>,
    );
    await screen.findByLabelText('Authentication code');
    expect(screen.queryByText('Protected vault')).toBeNull();
  });
  it('fails closed when authorization is unavailable', async () => {
    mocks.api.mockRejectedValue(new Error('unavailable'));
    render(
      <AuthGate>
        <div>Protected vault</div>
      </AuthGate>,
    );
    await screen.findByRole('heading', { name: 'Unable to reach your vault.' });
    expect(screen.queryByText('Protected vault')).toBeNull();
  });
});
