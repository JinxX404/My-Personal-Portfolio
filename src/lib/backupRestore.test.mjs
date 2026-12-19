import test from 'node:test';
import assert from 'node:assert/strict';
import { BACKUP_TABLES } from '../../scripts/backup-export.mjs';
import {
  RESTORE_TABLES,
  restoreBackup,
  targetConfirmationValue,
  validateBackup,
} from '../../scripts/backup-restore.mjs';

function emptyBackup() {
  return {
    exported_at: '2026-12-19T00:00:00.000Z',
    skipped: [],
    tables: Object.fromEntries(BACKUP_TABLES.map((table) => [table, []])),
  };
}

test('restore validates complete tables and rejects skipped or duplicate rows', () => {
  const missing = emptyBackup();
  delete missing.tables.projects;
  assert.throws(() => validateBackup(missing), /projects: backup table is missing or invalid/);

  const skipped = emptyBackup();
  skipped.skipped.push({ table: 'skills', status: 404 });
  assert.throws(() => validateBackup(skipped), /backup is incomplete/);

  const duplicate = emptyBackup();
  duplicate.tables.projects = [{ id: 'same' }, { id: 'same' }];
  assert.throws(() => validateBackup(duplicate), /duplicate id values/);
});

test('restore preflights all tables and preserves row IDs and timestamps in dependency order', async () => {
  const backup = emptyBackup();
  backup.tables.contact_submissions = [{
    id: 'message-1', name: 'N', email: 'n@example.test', subject: 'S', message: 'M',
    status: 'replied', created_at: '2020-01-02T03:04:05.000Z',
  }];
  backup.tables.contact_replies = [{
    id: 'reply-1', message_id: 'message-1', subject: 'S', body: 'B', sent_to: 'n@example.test',
    created_at: '2020-01-03T03:04:05.000Z', status: 'sent',
  }];
  backup.tables.rag_questions = [{
    id: 424242, question: 'Q', lang: 'en', answered: true,
    created_at: '2021-02-03T04:05:06.000Z',
  }];
  backup.tables.admin_users = [{ user_id: 'old-auth-user', created_at: '2020-01-01T00:00:00.000Z' }];

  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith('/rpc/is_backup_restore')) return Response.json(true);
    if (options.method === 'POST') return { ok: true, status: 201 };
    return { ok: true, status: 200, json: async () => [] };
  };
  const result = await restoreBackup({
    fetchImpl, base: 'https://target.supabase.co/', key: 'do-not-print', backup, apply: true,
  });

  const writes = requests.filter(({ options }) => options.method === 'POST');
  assert.ok(writes.every(({ options }) => options.headers['x-portfolio-restore'] === '1'));
  const writtenTables = writes
    .filter(({ url }) => !url.includes('/rpc/'))
    .map(({ url }) => new URL(url).pathname.split('/').at(-1));
  assert.equal(writtenTables.indexOf('contact_submissions') < writtenTables.indexOf('contact_replies'), true);
  assert.deepEqual(writtenTables, ['contact_submissions', 'contact_replies', 'rag_questions']);
  assert.equal(RESTORE_TABLES.includes('admin_users'), false);

  const contactWrite = writes.find(({ url }) => url.endsWith('/contact_submissions?on_conflict=id'));
  const contact = JSON.parse(contactWrite.options.body)[0];
  assert.equal(contact.id, 'message-1');
  assert.equal(contact.created_at, '2020-01-02T03:04:05.000Z');
  assert.equal(contact.status, 'replied');
  assert.match(contactWrite.options.headers.Prefer, /resolution=merge-duplicates/);
  assert.ok(writes.some(({ url }) => url.endsWith('/rpc/reset_backup_restore_identity_sequences')));
  assert.equal(result.adminUsersToRecreate, 1);
  assert.equal(result.mode, 'applied');
});

test('restore dry run writes nothing and rejects rows absent from the backup', async () => {
  const backup = emptyBackup();
  const get = async (url, options) => {
    assert.notEqual(options.method, 'POST');
    return Response.json(url.endsWith('/rpc/is_backup_restore') ? true : []);
  };
  const dryRun = await restoreBackup({ fetchImpl: get, base: 'https://target.supabase.co', key: 'k', backup });
  assert.equal(dryRun.mode, 'dry-run');

  let writes = 0;
  const existingRows = async (url, options) => {
    if (url.endsWith('/rpc/is_backup_restore')) return Response.json(true);
    if (options.method === 'POST') writes += 1;
    if (url.includes('/projects?')) return { ok: true, status: 200, json: async () => [{ id: 'foreign-project' }] };
    return { ok: true, status: 200, json: async () => [] };
  };
  await assert.rejects(
    restoreBackup({ fetchImpl: existingRows, base: 'https://target.supabase.co', key: 'k', backup, apply: true }),
    /projects: target contains rows absent from the backup/,
  );
  assert.equal(writes, 0);
  await assert.rejects(restoreBackup({
    fetchImpl: async (_url, options) => {
      assert.notEqual(options.method, 'POST');
      return Response.json(false);
    },
    base: 'https://target.supabase.co', key: 'k', backup, apply: true,
  }), /migration 028/);
});

test('restore target confirmation is exact and endpoint errors omit credentials', async () => {
  assert.equal(targetConfirmationValue('https://abc123.supabase.co/'), 'abc123');
  assert.equal(targetConfirmationValue('http://localhost:54321'), 'localhost:54321');
  assert.throws(() => targetConfirmationValue('http://production.supabase.co'), /must use HTTPS/);
  assert.throws(() => targetConfirmationValue('https://user:pass@abc.supabase.co'), /must not contain credentials/);

  const backup = emptyBackup();
  const secret = 'service-role-secret';
  await assert.rejects(
    restoreBackup({
      fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ message: secret }) }),
      base: 'https://abc.supabase.co', key: secret, backup,
    }),
    (error) => !error.message.includes(secret),
  );
});
