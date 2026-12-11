import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  verifiedTotpFactor,
  needsMfaChallenge,
  mfaStatus,
  verifyTotpCode,
} from './mfa.mjs';
import { messages } from '../i18n/messages.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

function fakeClient({ factors, aal, challengeId = 'ch-1', verifyError = null, challengeError = null } = {}) {
  const calls = [];
  return {
    calls,
    auth: {
      mfa: {
        listFactors: async () => ({ data: factors, error: null }),
        getAuthenticatorAssuranceLevel: () => ({ data: aal, error: null }),
        challenge: async ({ factorId }) => {
          calls.push(['challenge', factorId]);
          if (challengeError) return { data: null, error: challengeError };
          return { data: { id: challengeId }, error: null };
        },
        verify: async (args) => {
          calls.push(['verify', args]);
          if (verifyError) return { data: null, error: verifyError };
          return { data: { user: { id: 'u1' } }, error: null };
        },
      },
    },
  };
}

test('verified TOTP factor is picked, unverified and phone factors are not', () => {
  const factors = {
    totp: [
      { id: 'unverified', status: 'unverified', factor_type: 'totp' },
      { id: 'totp-1', status: 'verified', factor_type: 'totp' },
    ],
    phone: [{ id: 'phone-1', status: 'verified', factor_type: 'phone' }],
  };
  assert.equal(verifiedTotpFactor(factors).id, 'totp-1');
  assert.equal(verifiedTotpFactor({ totp: [] }), null);
  assert.equal(verifiedTotpFactor({}), null);
  assert.equal(verifiedTotpFactor(null), null);
});

test('the code is needed only with a verified factor and a session below AAL2', () => {
  const factor = { id: 'totp-1', status: 'verified' };
  assert.equal(needsMfaChallenge(factor, { currentLevel: 'aal1', nextLevel: 'aal2' }), true);
  assert.equal(needsMfaChallenge(factor, { currentLevel: 'aal2', nextLevel: 'aal2' }), false);
  assert.equal(needsMfaChallenge(null, { currentLevel: 'aal1', nextLevel: 'aal1' }), false);
  assert.equal(needsMfaChallenge(null, { currentLevel: 'aal2', nextLevel: 'aal2' }), false);
});

test('mfaStatus reports the verified factor and both assurance levels', async () => {
  const client = fakeClient({
    factors: { totp: [{ id: 'totp-1', status: 'verified' }] },
    aal: { currentLevel: 'aal1', nextLevel: 'aal2' },
  });
  const status = await mfaStatus(client);
  assert.equal(status.factor.id, 'totp-1');
  assert.equal(status.currentLevel, 'aal1');
  assert.equal(status.nextLevel, 'aal2');
});

test('mfaStatus never throws: an unreadable session means no factor', async () => {
  const broken = { auth: { mfa: { listFactors: async () => { throw new Error('down'); } } } };
  const status = await mfaStatus(broken);
  assert.deepEqual(status, { factor: null, currentLevel: null, nextLevel: null });
});

test('verifyTotpCode challenges then verifies with the 6-digit code', async () => {
  const client = fakeClient({});
  const result = await verifyTotpCode(client, 'totp-1', '123456');
  assert.deepEqual(result, { success: true });
  assert.deepEqual(client.calls, [
    ['challenge', 'totp-1'],
    ['verify', { factorId: 'totp-1', challengeId: 'ch-1', code: '123456' }],
  ]);
});

test('verifyTotpCode fails cleanly on a wrong code and on a failed challenge', async () => {
  const wrong = fakeClient({ verifyError: { message: 'Invalid TOTP code entered' } });
  assert.deepEqual(await verifyTotpCode(wrong, 'totp-1', '123456'), {
    success: false,
    error: 'Invalid TOTP code entered',
  });
  const noChallenge = fakeClient({ challengeError: { message: 'challenge failed' } });
  assert.deepEqual(await verifyTotpCode(noChallenge, 'totp-1', '123456'), {
    success: false,
    error: 'challenge failed',
  });
  assert.deepEqual(noChallenge.calls, [['challenge', 'totp-1']]);
});

test('verifyTotpCode rejects a non-6-digit code without calling the API', async () => {
  const client = fakeClient({});
  for (const bad of ['12345', '1234567', 'abcdef', '', null]) {
    assert.deepEqual(await verifyTotpCode(client, 'totp-1', bad), {
      success: false,
      error: 'invalid_code',
    });
  }
  assert.deepEqual(client.calls, []);
});

test('admin access is gated on AAL2 and the login page has the code step', async () => {
  const auth = await readFile(join(root, 'src/context/AuthContext.jsx'), 'utf8');
  assert.match(auth, /needsMfaChallenge/);
  assert.match(auth, /mfaPending/);
  assert.match(auth, /verifyMfaCode/);
  assert.match(auth, /mfaRequired: true/);

  const login = await readFile(join(root, 'src/pages/login/index.jsx'), 'utf8');
  assert.match(login, /verifyMfaCode\(mfaPending\.factorId, clean\)/);
  assert.match(login, /autoComplete="one-time-code"/);
  assert.match(login, /t\('mfa\.codeLabel'\)/);
  assert.match(login, /t\('mfa\.wrong'\)/);
});

test('the MFA copy exists in English and Arabic', () => {
  for (const key of [
    'mfa.title',
    'mfa.hint',
    'mfa.codeLabel',
    'mfa.verify',
    'mfa.invalid',
    'mfa.wrong',
    'mfa.verified',
    'mfa.differentAccount',
  ]) {
    assert.ok(messages.en[key], `missing EN ${key}`);
    assert.ok(messages.ar[key], `missing AR ${key}`);
  }
});
