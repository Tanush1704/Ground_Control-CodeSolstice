import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { isFileServingAllowed, resolveConfig } from 'vite'

test('local dev configuration keeps private stores and SQLite sidecars out of static assets', async () => {
  const config = await resolveConfig({}, 'serve')
  const allowed = file => isFileServingAllowed(config, '/@fs/' + resolve(file))
  assert.equal(allowed('src/main.tsx'), true)
  for (const file of ['.groundcontrol/accounts.sqlite3', '.groundcontrol/judge/reports.sqlite3',
    '.groundcontrol/private', 'local.db', 'data/account.sqlite-wal', 'other.sqlite3-journal', '.env.local', '.git/config']) {
    assert.equal(allowed(file), false, file)
  }
})
