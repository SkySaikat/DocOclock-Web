// @vitest-environment jsdom
import React, {StrictMode} from 'react';
import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {AccountRecovery} from '../views/patient/AccountRecovery';

const auth = vi.hoisted(() => ({
  resetPasswordForEmail: vi.fn(), exchangeCodeForSession: vi.fn(), verifyOtp: vi.fn(),
  setSession: vi.fn(), getUser: vi.fn(), updateUser: vi.fn(), signOut: vi.fn(),
}));
vi.mock('../supabase', () => ({getRecoveryAuth: () => auth}));
const verified = {data: {user: {id: 'recovering-user'}, session: {}}, error: null};
beforeEach(() => {
  vi.resetAllMocks();
  for (const fn of [auth.exchangeCodeForSession, auth.setSession, auth.verifyOtp, auth.getUser]) fn.mockResolvedValue(verified);
  for (const fn of [auth.resetPasswordForEmail, auth.updateUser, auth.signOut]) fn.mockResolvedValue({error:null});
});
afterEach(cleanup);

function openReset(suffix: string) {
  history.replaceState({}, '', '/reset-password' + suffix);
  render(<StrictMode><AccountRecovery reset /></StrictMode>);
}
function requestEmail() {
  render(<AccountRecovery />);
  fireEvent.change(screen.getByLabelText('Account email'), {target:{value:'user@example.test'}});
  fireEvent.click(screen.getByText('Send recovery link'));
}
async function savePassword() {
  fireEvent.change(await screen.findByLabelText(/New password/), {target:{value:'local-test-only-value'}});
  fireEvent.click(screen.getByText('Save password'));
}

it('requests the email from the browser with the reset route on the same origin', async () => {
  requestEmail();
  await screen.findByText(/Open the newest email/);
  expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('user@example.test', {redirectTo:location.origin + '/reset-password'});
});
it('shows a delivery error and leaves the form available to retry', async () => {
  auth.resetPasswordForEmail.mockResolvedValue({error:new Error('Email rate limit exceeded')});
  requestEmail();
  await screen.findByText('Email rate limit exceeded');
  expect(screen.getByRole('button').hasAttribute('disabled')).toBe(false);
});
it('exchanges a PKCE code once, scrubs it, and updates the verified account', async () => {
  openReset('?code=sample');
  await savePassword();
  await screen.findByText(/Password updated/);
  expect(location.search).toBe('');
  expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(1);
  expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('sample');
  expect(auth.updateUser).toHaveBeenCalledWith({password:'local-test-only-value'});
});
it('accepts a recovery token hash', async () => {
  openReset('?type=recovery&token_hash=sample');
  await screen.findByLabelText(/New password/);
  expect(auth.verifyOtp).toHaveBeenCalledWith({type:'recovery', token_hash:'sample'});
});
it('accepts a legacy recovery session fragment', async () => {
  openReset('#type=recovery&access_token=test-access&refresh_token=test-refresh');
  await screen.findByLabelText(/New password/);
  expect(location.hash).toBe('');
  expect(auth.setSession).toHaveBeenCalledWith({access_token:'test-access', refresh_token:'test-refresh'});
});
it('accepts a staff invite link so the invitee sets their own password', async () => {
  openReset('#type=invite&access_token=sample&refresh_token=sample');
  await screen.findByLabelText(/New password/);
  expect(location.hash).toBe('');
});
it('accepts an invite token hash', async () => {
  openReset('?type=invite&token_hash=sample');
  await screen.findByLabelText(/New password/);
  expect(auth.verifyOtp).toHaveBeenCalledWith({type:'invite', token_hash:'sample'});
});
it.each(['','?error_code=otp_expired&code=sample','?type=signup&token_hash=sample'])('rejects an invalid link even with a prior session (%s)', async suffix => {
  openReset(suffix);
  await screen.findByRole('link', {name:/Request a new/});
  expect(screen.queryByLabelText(/New password/)).toBeNull();
  expect(auth.getUser).not.toHaveBeenCalled();
});
it('rejects an expired code and a mismatched recovery identity', async () => {
  auth.exchangeCodeForSession.mockResolvedValueOnce({data:{user:null, session:null},error:new Error('Expired')});
  openReset('?code=expired');
  await screen.findByRole('link',{name:/Request a new/});
  cleanup();
  auth.getUser.mockResolvedValueOnce({data:{user:{id:'someone-else'}},error:null});
  openReset('?code=valid');
  await savePassword();
  await screen.findByRole('link',{name:/Request a new/});
  expect(auth.updateUser).not.toHaveBeenCalled();
});
