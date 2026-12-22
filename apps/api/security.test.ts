import { test } from 'node:test';
import assert from 'node:assert/strict';
import { permits, validateSecrets } from './src/security.js';

test('authenticated readers and restricted management', () => {
  assert.ok(permits([], 'members.read'));
  assert.ok(!permits([], 'roles.assign'));
  const check = (key:string, grant:string, action:string) =>
    permits([{role:{key, permissions:[grant]}}], action);
  assert.ok(!check('moderator','bans.manage','bans.manage'));
  assert.ok(check('chief_admin','roles.manage','roles.assign'));
  assert.ok(check('owner','*','audit.read'));
  assert.ok(check('admin','bridge.manage','bridge.manage'));
  assert.ok(!check('admin','bridge.manage','roles.assign'));
});

test('reject production placeholders, short and reused secrets', () => {
  const jwt = 'a'.repeat(32);
  for (const bad of ['short', jwt, 'replace_with_another_long_random_secret']) {
    assert.throws(() => validateSecrets(jwt,bad));
  }
  validateSecrets(jwt,'b'.repeat(32));
});
