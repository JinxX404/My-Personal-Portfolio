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
  totpFactors,
  enrollmentState,
  listTotpFactors,
  enrollTotp,
  unenrollTotp,
  qrCodeSrc,
  normalizeTotpInput,
} from './mfa.mjs';
import {
  captureResetHash,
  isRecoveryEvent,
  matchesRecoverySession,
  resetMfaGate,
} from './passwordReset.mjs';
import { messages } from '../i18n/messages.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

async function loadExportedFn(relPath, fnName, bindings = {}) {
  const source = await readFile(join(root, relPath), 'utf8');
  const pattern = new RegExp(`export\\s+(?:async\\s+)?function\\s+${fnName}\\s*\\(`);
  const match = pattern.exec(source);
  assert.ok(match, `Could not find exported function ${fnName} in ${relPath}`);
  const start = match.index;
  let i = source.indexOf('(', start);
  let parenDepth = 0;
  let bodyStart = -1;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      i = source.indexOf('\n', i);
      if (i === -1) break;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i = source.indexOf('*/', i + 2);
      if (i === -1) break;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i += 1;
      while (i < source.length && source[i] !== quote) {
        if (source[i] === '\\') i += 1;
        i += 1;
      }
      i += 1;
      continue;
    }
    if (ch === '(') parenDepth += 1;
    else if (ch === ')') {
      parenDepth -= 1;
      if (parenDepth === 0) {
        bodyStart = source.indexOf('{', i + 1);
        break;
      }
    }
    i += 1;
  }
  assert.ok(bodyStart !== -1, `Could not find body for ${fnName} in ${relPath}`);
  let braceDepth = 0;
  let bodyEnd = -1;
  const templateBraceStack = [];
  i = bodyStart;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      i = source.indexOf('\n', i);
      if (i === -1) break;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i = source.indexOf('*/', i + 2);
      if (i === -1) break;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i += 1;
      while (i < source.length && source[i] !== quote) {
        if (source[i] === '\\') i += 1;
        i += 1;
      }
      i += 1;
      continue;
    }
    if (ch === '`') {
      i += 1;
      while (i < source.length) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === '$' && source[i + 1] === '{') {
          templateBraceStack.push(braceDepth);
          braceDepth += 1;
          i += 2;
          break;
        }
        if (source[i] === '`') {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === '{') braceDepth += 1;
    else if (ch === '}') {
      braceDepth -= 1;
      if (templateBraceStack.length && braceDepth === templateBraceStack[templateBraceStack.length - 1]) {
        templateBraceStack.pop();
        i += 1;
        while (i < source.length) {
          if (source[i] === '\\') {
            i += 2;
            continue;
          }
          if (source[i] === '$' && source[i + 1] === '{') {
            templateBraceStack.push(braceDepth);
            braceDepth += 1;
            i += 2;
            break;
          }
          if (source[i] === '`') {
            i += 1;
            break;
          }
          i += 1;
        }
        continue;
      }
      if (braceDepth === 0) {
        bodyEnd = i + 1;
        break;
      }
    }
    i += 1;
  }
  assert.ok(bodyEnd !== -1, `Unterminated body for ${fnName} in ${relPath}`);
  const fnSource = source.slice(start, bodyEnd).replace(/^export\s+/, '');
  const names = Object.keys(bindings);
  const values = Object.values(bindings);
  return new Function(...names, `return (${fnSource});`)(...values);
}

function fakeClient({ factors, aal, challengeId = 'ch-1', verifyError = null, challengeError = null, enrollData = null, enrollError = null, unenrollError = null, listError = null, aalError = null } = {}) {
  const calls = [];
  return {
    calls,
    auth: {
      mfa: {
        listFactors: async () => {
          calls.push(['listFactors']);
          if (listError) return { data: null, error: listError };
          return { data: factors, error: null };
        },
        enroll: async (args) => {
          calls.push(['enroll', args]);
          if (enrollError) return { data: null, error: enrollError };
          return {
            data: enrollData || {
              id: 'factor-new',
              type: 'totp',
              friendly_name: args.friendlyName,
              totp: { qr_code: '<svg></svg>', secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/x' },
            },
            error: null,
          };
        },
        unenroll: async (args) => {
          calls.push(['unenroll', args]);
          if (unenrollError) return { data: null, error: unenrollError };
          return { data: { id: args.factorId }, error: null };
        },
        getAuthenticatorAssuranceLevel: async () => (aalError ? { data: null, error: aalError } : { data: aal, error: null }),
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
  assert.equal(status.error, null);
});

test('mfaStatus fails closed: an unreadable factor list is an error, not "no factor" (#129)', async () => {
  const broken = { auth: { mfa: { listFactors: async () => { throw new Error('down'); } } } };
  assert.deepEqual(await mfaStatus(broken), {
    factor: null, factors: [], currentLevel: null, nextLevel: null, error: 'down',
  });

  const denied = fakeClient({ listError: { message: 'not allowed' } });
  const deniedStatus = await mfaStatus(denied);
  assert.equal(deniedStatus.factor, null);
  assert.equal(deniedStatus.error, 'not allowed');

  // Factor known but level unreadable: still asks for the code.
  const aalDown = fakeClient({
    factors: { totp: [{ id: 'totp-1', status: 'verified' }] },
    aalError: { message: 'aal down' },
  });
  const aalStatus = await mfaStatus(aalDown);
  assert.equal(aalStatus.factor.id, 'totp-1');
  assert.equal(aalStatus.error, 'aal down');
  assert.equal(needsMfaChallenge(aalStatus.factor, { currentLevel: aalStatus.currentLevel }), true);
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
  assert.match(login, /verifyMfaCode\(selectedFactor \|\| mfaPending\.factorId, clean\)/);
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

test('enrollmentState tells verified, unfinished, and no setup apart', () => {
  assert.equal(enrollmentState([]), 'none');
  assert.equal(enrollmentState(null), 'none');
  assert.equal(enrollmentState([{ id: 'a', status: 'unverified' }]), 'unverified');
  assert.equal(
    enrollmentState([
      { id: 'a', status: 'unverified' },
      { id: 'b', status: 'verified' },
    ]),
    'verified',
  );
  // Also accepts the raw listFactors() shape.
  assert.equal(enrollmentState({ totp: [{ id: 'b', status: 'verified' }] }), 'verified');
  assert.deepEqual(totpFactors({ totp: [{ id: 'a' }], phone: [{ id: 'p' }] }), [{ id: 'a' }]);
  assert.deepEqual(totpFactors(null), []);
});

test('listTotpFactors returns every TOTP factor and the session level', async () => {
  const client = fakeClient({
    factors: {
      totp: [
        { id: 'old', status: 'unverified' },
        { id: 'totp-1', status: 'verified' },
      ],
      phone: [{ id: 'phone-1', status: 'verified' }],
    },
    aal: { currentLevel: 'aal2', nextLevel: 'aal2' },
  });
  const result = await listTotpFactors(client);
  assert.equal(result.success, true);
  assert.deepEqual(result.factors.map((factor) => factor.id), ['old', 'totp-1']);
  assert.equal(result.currentLevel, 'aal2');
});

test('listTotpFactors surfaces failures instead of pretending there is no factor', async () => {
  const denied = fakeClient({ listError: { message: 'not allowed' } });
  assert.deepEqual(await listTotpFactors(denied), { success: false, error: 'not allowed' });
  const broken = { auth: { mfa: { listFactors: async () => { throw new Error('down'); } } } };
  assert.deepEqual(await listTotpFactors(broken), { success: false, error: 'down' });
});

test('enrollTotp starts a TOTP factor and returns the QR code and secret', async () => {
  const client = fakeClient({});
  const result = await enrollTotp(client);
  assert.deepEqual(result, {
    success: true,
    factorId: 'factor-new',
    qrCode: '<svg></svg>',
    secret: 'JBSWY3DPEHPK3PXP',
    uri: 'otpauth://totp/x',
  });
  assert.deepEqual(client.calls, [
    ['enroll', { factorType: 'totp', friendlyName: 'Authenticator app' }],
  ]);
});

test('enrollTotp fails cleanly when Supabase refuses (e.g. duplicate name)', async () => {
  const client = fakeClient({
    enrollError: { message: 'A factor with the friendly name "Authenticator app" already exists' },
  });
  const result = await enrollTotp(client);
  assert.equal(result.success, false);
  assert.match(result.error, /already exists/);
});

test('a freshly enrolled factor is confirmed through challenge + verify', async () => {
  const client = fakeClient({});
  const enrolled = await enrollTotp(client);
  const verified = await verifyTotpCode(client, enrolled.factorId, '654321');
  assert.deepEqual(verified, { success: true });
  assert.deepEqual(client.calls.slice(1), [
    ['challenge', 'factor-new'],
    ['verify', { factorId: 'factor-new', challengeId: 'ch-1', code: '654321' }],
  ]);
});

test('unenrollTotp removes a factor and fails cleanly without an id or on refusal', async () => {
  const client = fakeClient({});
  assert.deepEqual(await unenrollTotp(client, 'totp-1'), { success: true });
  assert.deepEqual(client.calls, [['unenroll', { factorId: 'totp-1' }]]);

  assert.deepEqual(await unenrollTotp(client, null), { success: false, error: 'missing factor' });
  assert.equal(client.calls.length, 1);

  const refused = fakeClient({ unenrollError: { message: 'AAL2 required' } });
  assert.deepEqual(await unenrollTotp(refused, 'totp-1'), {
    success: false,
    error: 'AAL2 required',
  });
});

test('qrCodeSrc makes the raw SVG QR code usable as an image source', () => {
  assert.equal(
    qrCodeSrc('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
    `data:image/svg+xml;utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"></svg>')}`,
  );
  assert.equal(qrCodeSrc('data:image/svg+xml;utf-8,%3Csvg%3E'), 'data:image/svg+xml;utf-8,%3Csvg%3E');
  assert.equal(qrCodeSrc(''), '');
  assert.equal(qrCodeSrc(null), '');
});

test('the Security tab wires enroll, verify, and unenroll into Settings', async () => {
  const tab = await readFile(
    join(root, 'src/pages/admin-dashboard/components/settings-tabs/SecuritySettingsTab.jsx'),
    'utf8',
  );
  assert.match(tab, /enrollTotp\(await getSupabase\(\)/);
  assert.match(tab, /verifyTotpCode\(await getSupabase\(\), enrollment\.factorId, clean\)/);
  assert.match(tab, /unenrollTotp\(await getSupabase\(\), confirmRemove\.id\)/);
  assert.match(tab, /qrCodeSrc\(enrollment\.qrCode\)/);
  assert.match(tab, /autoComplete="one-time-code"/);
  assert.match(tab, /t\('mfa\.enroll\.setUp'\)/);
  assert.match(tab, /t\('mfa\.enroll\.removeBody'\)/);

  const settings = await readFile(
    join(root, 'src/pages/admin-dashboard/components/SettingsManager.jsx'),
    'utf8',
  );
  assert.match(settings, /id: 'security', label: 'Security'/);
  assert.match(settings, /activeTab === 'security' && <SecuritySettingsTab \/>/);
  // Account actions are not saved through Settings.
  assert.match(settings, /!activeMeta\.account/);
});

test('the enrollment copy exists in English and Arabic', () => {
  for (const key of [
    'mfa.enroll.heading',
    'mfa.enroll.intro',
    'mfa.enroll.statusOn',
    'mfa.enroll.statusOff',
    'mfa.enroll.statusUnfinished',
    'mfa.enroll.unfinishedBody',
    'mfa.enroll.setUp',
    'mfa.enroll.restart',
    'mfa.enroll.discard',
    'mfa.enroll.scanHint',
    'mfa.enroll.qrAlt',
    'mfa.enroll.secretLabel',
    'mfa.enroll.copySecret',
    'mfa.enroll.copied',
    'mfa.enroll.copyFailed',
    'mfa.enroll.cancel',
    'mfa.enroll.done',
    'mfa.enroll.otherSessions',
    'mfa.enroll.addedOn',
    'mfa.enroll.remove',
    'mfa.enroll.removeTitle',
    'mfa.enroll.removeBody',
    'mfa.enroll.removed',
    'mfa.enroll.discarded',
    'mfa.enroll.loadFailed',
    'mfa.enroll.failed',
    'mfa.enroll.loading',
  ]) {
    assert.ok(messages.en[key], `missing EN ${key}`);
    assert.ok(messages.ar[key], `missing AR ${key}`);
  }
});

test('password reset, sign-out and MFA fail-closed wiring (#129)', async () => {
  const forgot = await readFile(join(root, 'src/pages/forgot-password/index.jsx'), 'utf8');
  assert.match(forgot, /redirectTo: `\$\{window\.location\.origin\}\/reset-password`/);

  const reset = await readFile(join(root, 'src/pages/reset-password/index.jsx'), 'utf8');
  assert.match(reset, /PASSWORD_RECOVERY/);
  assert.match(reset, /auth\.updateUser\(\{ password \}\)/);
  assert.match(reset, /autoComplete="new-password"/);
  // fix5: a successful reset revokes every session, not just this browser's.
  assert.match(reset, /signOut\(\{ scope: 'global' \}\)/);

  const routes = await readFile(join(root, 'src/Routes.jsx'), 'utf8');
  assert.match(routes, /path="\/reset-password"/);

  const auth = await readFile(join(root, 'src/context/AuthContext.jsx'), 'utf8');
  assert.match(auth, /status\.error/);
  assert.match(auth, /authError/);
  assert.match(auth, /signOut\(\{ scope:/);
  assert.match(auth, /arg = 'global'/); // fix5: sign-out defaults to global

  const requireAuth = await readFile(join(root, 'src/components/RequireAuth.jsx'), 'utf8');
  assert.match(requireAuth, /mfaPending \|\| authError/);
  assert.match(requireAuth, /Enter code/);

  const sidebar = await readFile(join(root, 'src/pages/admin-dashboard/components/Sidebar.jsx'), 'utf8');
  assert.match(sidebar, /Sign out/);
  assert.match(sidebar, /signOut\(\{ scope: 'global' \}\)/);
});

test('normalizeTotpInput keeps Arabic-Indic and Eastern digits', () => {
  assert.equal(normalizeTotpInput('١٢٣٤٥٦'), '123456');
  assert.equal(normalizeTotpInput('۱۲۳۴۵۶'), '123456');
  assert.equal(normalizeTotpInput(' 12-34 56 '), '123456');
  assert.equal(normalizeTotpInput('1234567'), '123456');
  assert.equal(normalizeTotpInput(''), '');
});

test('fix5: only a genuine recovery link hash counts, captured before supabase consumes it', () => {
  const recovery = captureResetHash('#access_token=tok&refresh_token=ref&token_type=bearer&type=recovery');
  assert.deepEqual(recovery, {
    linkError: null,
    isRecoveryLink: true,
    recoveryToken: 'tok',
    pkceCode: null,
  });

  // PKCE recovery code in query string is captured, without faking an implicit access token.
  const pkce = captureResetHash('', '?code=pkce-123');
  assert.deepEqual(pkce, {
    linkError: null,
    isRecoveryLink: true,
    recoveryToken: null,
    pkceCode: 'pkce-123',
  });

  // A normal visit, an empty hash, and a hand-appended #type=recovery with
  // no token (the stolen-session trick) are all NOT recovery links.
  for (const hash of ['', '#', '#type=recovery', '#type=recovery&access_token=%20', '#access_token=tok&type=signup', '#foo=bar']) {
    const parsed = captureResetHash(hash);
    assert.equal(parsed.isRecoveryLink, false, hash);
    assert.equal(parsed.linkError, null, hash);
    assert.equal(parsed.recoveryToken, null, hash);
  }

  const expired = captureResetHash('#error=access_denied&error_description=Email+link+is+invalid+or+has+expired');
  assert.equal(expired.isRecoveryLink, false);
  assert.equal(expired.linkError, 'Email link is invalid or has expired');
  assert.match(captureResetHash('#error=access_denied').linkError, /invalid or has expired/);

  // AUD-055: query-string recovery link errors are captured too.
  const queryError = captureResetHash('', '?error=access_denied&error_description=Query+link+expired');
  assert.equal(queryError.isRecoveryLink, false);
  assert.equal(queryError.linkError, 'Query link expired');
  assert.equal(queryError.recoveryToken, null);
  assert.equal(queryError.pkceCode, null);
  assert.match(captureResetHash('', '?error=access_denied').linkError, /invalid or has expired/);
  assert.match(captureResetHash('', '?error_code=otp_expired').linkError, /invalid or has expired/);
});

test('fix5: only PASSWORD_RECOVERY with a session unlocks the reset form', () => {
  const session = { user: { id: 'u1' } };
  assert.equal(isRecoveryEvent('PASSWORD_RECOVERY', session), true);
  assert.equal(isRecoveryEvent('PASSWORD_RECOVERY', null), false);
  // Ordinary-session events must never unlock a password change.
  for (const event of ['SIGNED_IN', 'INITIAL_SESSION', 'TOKEN_REFRESHED', 'USER_UPDATED', 'SIGNED_OUT']) {
    assert.equal(isRecoveryEvent(event, session), false, event);
  }
});

test('fix5: reset MFA gate requires the code at AAL1 and fails closed on error', () => {
  const factor = { id: 'totp-1', status: 'verified' };
  assert.equal(resetMfaGate({ factor, factors: [factor], currentLevel: 'aal1', error: null }), 'required');
  assert.equal(resetMfaGate({ factor, factors: [factor], currentLevel: 'aal2', error: null }), 'not-required');
  assert.equal(resetMfaGate({ factor: null, factors: [], currentLevel: 'aal1', error: null }), 'not-required');
  // Unreadable status is never "no factor": fail closed, factor known or not.
  assert.equal(resetMfaGate({ factor: null, factors: [], currentLevel: null, error: 'down' }), 'error');
  assert.equal(resetMfaGate({ factor, factors: [factor], currentLevel: null, error: 'aal down' }), 'error');
  assert.equal(resetMfaGate(null), 'error');
});

test('fix5: reset page is recovery-only, MFA-gated before updateUser, globally signed out', async () => {
  const reset = await readFile(join(root, 'src/pages/reset-password/index.jsx'), 'utf8');

  // Hash and query captured on first render, before the client is loaded.
  assert.ok(reset.indexOf('captureResetHash(window.location.hash, window.location.search)') < reset.indexOf('getSupabase()'));
  assert.match(reset, /isRecoveryEvent\(event, session\)/);
  // No ready from an ordinary sign-in event, and getSession() only counts
  // when its access_token matches the captured implicit recovery token.
  assert.doesNotMatch(reset, /event === 'SIGNED_IN'/);
  assert.match(reset, /matchesRecoverySession\(captured, session\)/);
  assert.doesNotMatch(reset, /captured\.isRecoveryLink && session/);
  assert.doesNotMatch(reset, /prev === 'ready' \|\| session/);

  // MFA gate wired from the shared helpers, code verified before updateUser.
  assert.match(reset, /mfaStatus\(await getSupabase\(\)\)/);
  assert.match(reset, /resetMfaGate\(status\)/);
  assert.match(reset, /mfaState === 'error'/);
  assert.match(reset, /autoComplete="one-time-code"/);
  assert.ok(reset.indexOf('verifyTotpCode(supabase') < reset.indexOf('auth.updateUser'));
  assert.ok(reset.indexOf('auth.updateUser') < reset.indexOf("signOut({ scope: 'global' })"));
});

test('fix5: sign-out scopes -- user-initiated global, cleanup/escape local', async () => {
  const auth = await readFile(join(root, 'src/context/AuthContext.jsx'), 'utf8');
  // Default is global; explicit local still honoured.
  assert.match(auth, /arg = 'global'/);
  assert.match(auth, /arg\?\.scope \|\| 'global'/);
  assert.match(auth, /scope === 'global' \? 'global' : 'local'/);
  // The signIn MFA-status-error cleanup stays explicitly local.
  assert.match(auth, /auth\.signOut\(\{ scope: 'local' \}\)/);

  const sidebar = await readFile(join(root, 'src/pages/admin-dashboard/components/Sidebar.jsx'), 'utf8');
  assert.match(sidebar, /signOut\(\{ scope: 'global' \}\)/);
  assert.doesNotMatch(sidebar, /scope: 'local'/);

  // Login "different account" abandons an AAL1 half-login: local only.
  const login = await readFile(join(root, 'src/pages/login/index.jsx'), 'utf8');
  assert.match(login, /signOut\(\{ scope: 'local' \}\)/);

  // RequireAuth: unverified/MFA-owed escape hatch local, fully signed-in
  // forbidden sign-out global. No bare signOut() left to inherit a default.
  const requireAuth = await readFile(join(root, 'src/components/RequireAuth.jsx'), 'utf8');
  assert.equal((requireAuth.match(/signOut\(\{ scope: 'local' \}\)/g) || []).length, 1);
  assert.equal((requireAuth.match(/signOut\(\{ scope: 'global' \}\)/g) || []).length, 1);
  assert.doesNotMatch(requireAuth, /onClick=\{\(\) => signOut\(\)\}/);
});

test('AUD-001: forged recovery hash or PKCE code cannot unlock an existing signed-in session', () => {
  const existingSession = { access_token: 'existing-aal2-jwt', user: { id: 'admin-1' } };
  const forgedHash = captureResetHash('#type=recovery&access_token=fake-token');
  assert.equal(matchesRecoverySession(forgedHash, existingSession), false);

  const forgedPkce = captureResetHash('', '?code=fake-code');
  assert.equal(matchesRecoverySession(forgedPkce, existingSession), false);

  const realHash = captureResetHash('#type=recovery&access_token=real-rec-jwt');
  assert.equal(matchesRecoverySession(realHash, existingSession), false);
  assert.equal(matchesRecoverySession(realHash, { access_token: 'real-rec-jwt' }), true);
  assert.equal(matchesRecoverySession(captureResetHash('#type=recovery'), { access_token: '' }), false);
  assert.equal(matchesRecoverySession(null, existingSession), false);

  // Simulate ResetPassword gate with GoTrue preserving the existing session on URL failure.
  const evaluateGate = (captured, { event = 'INITIAL_SESSION', session = null } = {}) => {
    if (captured.linkError) return 'link-error';
    if (isRecoveryEvent(event, session)) return 'ready';
    return matchesRecoverySession(captured, session) ? 'ready' : 'no-session';
  };
  assert.equal(evaluateGate(forgedHash, { session: existingSession }), 'no-session');
  assert.equal(evaluateGate(forgedPkce, { session: existingSession }), 'no-session');
  assert.equal(evaluateGate(realHash, { session: { access_token: 'real-rec-jwt' } }), 'ready');
  assert.equal(evaluateGate(forgedPkce, { event: 'PASSWORD_RECOVERY', session: existingSession }), 'ready');
});

test('AUD-012: checkUserIsAdmin distinguishes query errors from non-admin empty results', async () => {
  const makeClient = (result) => async () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => result,
        }),
      }),
    }),
  });
  const checkUserIsAdmin = await loadExportedFn('src/context/AuthContext.jsx', 'checkUserIsAdmin', {
    getSupabase: makeClient({ data: null, error: null }),
  });

  assert.deepEqual(await checkUserIsAdmin(null, makeClient({ data: null, error: null })), { isAdmin: false, error: null });
  assert.deepEqual(await checkUserIsAdmin({ id: 'u1', app_metadata: { is_admin: true } }, makeClient({ data: null, error: { message: 'ignored' } })), { isAdmin: true, error: null });
  assert.deepEqual(await checkUserIsAdmin({ id: 'u1' }, makeClient({ data: { user_id: 'u1' }, error: null })), { isAdmin: true, error: null });
  assert.deepEqual(await checkUserIsAdmin({ id: 'u1' }, makeClient({ data: null, error: null })), { isAdmin: false, error: null });
  assert.deepEqual(await checkUserIsAdmin({ id: 'u1' }, makeClient({ data: null, error: { message: '503 Service Unavailable' } })), {
    isAdmin: false,
    error: '503 Service Unavailable',
  });
});

test('AUD-012: resolveAdminSyncState preserves verified grant on transient admin_users error and fails closed on boot', async () => {
  const resolveAdminSyncState = await loadExportedFn('src/context/AuthContext.jsx', 'resolveAdminSyncState', {
    needsMfaChallenge,
  });
  const aal2Status = { factor: { id: 'f1', status: 'verified', friendly_name: 'Phone' }, factors: [{ id: 'f1', friendly_name: 'Phone' }], currentLevel: 'aal2', error: null };
  const aal1Status = { factor: { id: 'f1', status: 'verified', friendly_name: 'Phone' }, factors: [{ id: 'f1', friendly_name: 'Phone' }], currentLevel: 'aal1', error: null };

  // Silent re-check on active admin during transient DB blip keeps the grant.
  assert.deepEqual(
    resolveAdminSyncState({
      adminCheck: { isAdmin: false, error: 'network error' },
      status: aal2Status,
      keepVerifiedGrant: true,
      userId: 'u1',
    }),
    { preserveGrant: true },
  );

  // Initial boot error fails closed with retryable authError and null verifiedUser.id.
  const bootError = resolveAdminSyncState({
    adminCheck: { isAdmin: false, error: '503' },
    status: aal2Status,
    keepVerifiedGrant: false,
    userId: 'u1',
  });
  assert.equal(bootError.preserveGrant, false);
  assert.equal(bootError.isAdmin, false);
  assert.deepEqual(bootError.verifiedUser, { id: null, isAdmin: false });
  assert.match(bootError.authError, /Could not verify admin access/);

  // Transient error when session dropped to AAL1 with a verified factor still enforces MFA.
  const downgraded = resolveAdminSyncState({
    adminCheck: { isAdmin: false, error: '503' },
    status: aal1Status,
    keepVerifiedGrant: true,
    userId: 'u1',
  });
  assert.equal(downgraded.isAdmin, false);
  assert.equal(downgraded.mfaPending.factorId, 'f1');
  assert.equal(downgraded.authError, null);

  // Initial boot error with pending TOTP (AAL1) still reaches the MFA prompt without granting admin (#221/#224).
  const bootPendingMfa = resolveAdminSyncState({
    adminCheck: { isAdmin: false, error: 'permission denied for table admin_users' },
    status: aal1Status,
    keepVerifiedGrant: false,
    userId: 'u1',
  });
  assert.equal(bootPendingMfa.preserveGrant, false);
  assert.equal(bootPendingMfa.isAdmin, false);
  assert.equal(bootPendingMfa.mfaPending.factorId, 'f1');
  assert.equal(bootPendingMfa.authError, null);
  assert.deepEqual(bootPendingMfa.verifiedUser, { id: 'u1', isAdmin: false });

  // Initial boot error with no enrolled factor still fails closed with retryable authError.
  const noFactorStatus = { factor: null, factors: [], currentLevel: 'aal1', error: null };
  const bootNoFactorError = resolveAdminSyncState({
    adminCheck: { isAdmin: false, error: '503' },
    status: noFactorStatus,
    keepVerifiedGrant: false,
    userId: 'u1',
  });
  assert.equal(bootNoFactorError.preserveGrant, false);
  assert.equal(bootNoFactorError.isAdmin, false);
  assert.equal(bootNoFactorError.mfaPending, null);
  assert.deepEqual(bootNoFactorError.verifiedUser, { id: null, isAdmin: false });
  assert.match(bootNoFactorError.authError, /Could not verify admin access/);

  // Combined adminCheck.error + status.error with verified factor and unknown currentLevel fails closed (no admin grant, demands MFA challenge).
  const combinedError = resolveAdminSyncState({
    adminCheck: { isAdmin: false, error: '503' },
    status: { factor: { id: 'f1', status: 'verified', friendly_name: 'Phone' }, factors: [{ id: 'f1' }], currentLevel: null, error: 'mfa down' },
    keepVerifiedGrant: false,
    userId: 'u1',
  });
  assert.equal(combinedError.preserveGrant, false);
  assert.equal(combinedError.isAdmin, false);
  assert.equal(combinedError.mfaPending.factorId, 'f1');
  assert.deepEqual(combinedError.verifiedUser, { id: 'u1', isAdmin: false });
  assert.equal(combinedError.authError, null);

  // Genuine empty result ({ data: null, error: null }) still revokes admin access.
  const revoked = resolveAdminSyncState({
    adminCheck: { isAdmin: false, error: null },
    status: aal2Status,
    keepVerifiedGrant: true,
    userId: 'u1',
  });
  assert.equal(revoked.preserveGrant, false);
  assert.equal(revoked.isAdmin, false);
  assert.equal(revoked.authError, null);
  assert.deepEqual(revoked.verifiedUser, { id: 'u1', isAdmin: false });
});

test('AUD-013: performSignOut falls back to local sign-out when global revocation fails', async () => {
  const performSignOut = await loadExportedFn('src/context/AuthContext.jsx', 'performSignOut');

  const makeAuthClient = (impl) => {
    const scopes = [];
    return {
      scopes,
      auth: {
        signOut: async ({ scope }) => {
          scopes.push(scope);
          return impl(scope, scopes.length);
        },
      },
    };
  };

  const okClient = makeAuthClient(async () => ({ error: null }));
  assert.deepEqual(await performSignOut(okClient, 'global'), { success: true });
  assert.deepEqual(okClient.scopes, ['global']);

  const errClient = makeAuthClient(async (scope) => (
    scope === 'global' ? { error: { message: 'session revoked' } } : { error: null }
  ));
  assert.deepEqual(await performSignOut(errClient, 'global'), {
    success: true,
    warning: 'session revoked',
  });
  assert.deepEqual(errClient.scopes, ['global', 'local']);

  const throwClient = makeAuthClient(async (scope) => {
    if (scope === 'global') throw new Error('offline');
    return { error: null };
  });
  assert.deepEqual(await performSignOut(throwClient, 'global'), {
    success: true,
    warning: 'offline',
  });
  assert.deepEqual(throwClient.scopes, ['global', 'local']);

  const localFailClient = makeAuthClient(async () => ({ error: { message: 'local fail' } }));
  assert.deepEqual(await performSignOut(localFailClient, 'local'), {
    success: false,
    error: 'local fail',
  });
  assert.deepEqual(localFailClient.scopes, ['local']);

  // AuthContext wiring resets verifiedUserRef and awaits syncAdmin before clearing mfaPending.
  const auth = await readFile(join(root, 'src/context/AuthContext.jsx'), 'utf8');
  assert.match(auth, /verifiedUserRef\.current = \{ id: null, isAdmin: false \};/);
  assert.match(auth, /clearLocalAuthState\(\);/);
  assert.match(auth, /await syncAdmin\(activeSession\.user, \{ silent: true, session: activeSession \}\);/);
  assert.doesNotMatch(auth, /if \(result\.success\) setMfaPending\(null\);/);
});

test('AUD-014 and AUD-055: TOTP naming, error formatting, redirect handling, and auth UI guards', async () => {
  const nextTotpFriendlyName = await loadExportedFn(
    'src/pages/admin-dashboard/components/settings-tabs/SecuritySettingsTab.jsx',
    'nextTotpFriendlyName',
  );
  assert.equal(nextTotpFriendlyName([]), 'Authenticator app');
  assert.equal(nextTotpFriendlyName([{ friendly_name: 'Authenticator app', status: 'verified' }]), 'Authenticator app 2');
  // Removing factor #1 leaves "Authenticator app 2", so next factor avoids colliding with it.
  assert.equal(nextTotpFriendlyName([{ friendly_name: 'Authenticator app 2', status: 'verified' }]), 'Authenticator app');
  assert.equal(
    nextTotpFriendlyName([
      { friendly_name: 'Authenticator app', status: 'verified' },
      { friendly_name: 'Authenticator app 2', status: 'unverified' },
    ]),
    'Authenticator app 3',
  );
  assert.equal(
    nextTotpFriendlyName([
      { friendly_name: 'authenticator app', status: 'verified' },
      { friendly_name: 'AUTHENTICATOR APP 2', status: 'verified' },
      { friendly_name: 'Authenticator app 4', status: 'unverified' },
    ]),
    'Authenticator app 3',
  );

  const formatMfaError = await loadExportedFn(
    'src/pages/admin-dashboard/components/settings-tabs/SecuritySettingsTab.jsx',
    'formatMfaError',
  );
  assert.equal(formatMfaError('Failed.', ''), 'Failed.');
  assert.equal(formatMfaError('Failed.', 'Failed.'), 'Failed.');
  assert.equal(formatMfaError('Failed.', 'AAL2 required'), 'Failed. (AAL2 required)');

  const resolveRedirectTarget = await loadExportedFn('src/pages/login/index.jsx', 'resolveRedirectTarget');
  assert.equal(resolveRedirectTarget(null), '/admin');
  assert.equal(resolveRedirectTarget({ pathname: '/admin/projects', search: '?tab=live', hash: '#top' }), '/admin/projects?tab=live#top');
  assert.equal(resolveRedirectTarget('/admin/settings?tab=security#mfa'), '/admin/settings?tab=security#mfa');
  assert.equal(resolveRedirectTarget({ pathname: '//evil.example/phish', search: '?x=1' }), '/admin');
  assert.equal(resolveRedirectTarget('https://evil.example/phish'), '/admin');

  const tab = await readFile(
    join(root, 'src/pages/admin-dashboard/components/settings-tabs/SecuritySettingsTab.jsx'),
    'utf8',
  );
  assert.match(tab, /nextTotpFriendlyName\(factors \|\| \[\]\)/);
  assert.match(tab, /formatMfaError\(t\('mfa\.enroll\.loadFailed'\), loadError\)/);
  assert.match(tab, /onClose=\{\(\) => \{ if \(busy !== 'remove'\) setConfirmRemove\(null\); \}\}/);

  const login = await readFile(join(root, 'src/pages/login/index.jsx'), 'utf8');
  assert.match(login, /resolveRedirectTarget\(location\.state\?\.from\)/);
  assert.ok((login.match(/setSelectedFactor\(''\);/g) || []).length >= 3);
  assert.doesNotMatch(login, /toast\.success\('Signed in\.'\);/);

  const forgot = await readFile(join(root, 'src/pages/forgot-password/index.jsx'), 'utf8');
  assert.match(forgot, /isSupabaseConfigured/);
  assert.ok(forgot.indexOf('if (!isSupabaseConfigured())') < forgot.indexOf('getSupabase()'));
  assert.match(forgot, /disabled=\{isSubmitting \|\| !isConfigured\}/);
});
