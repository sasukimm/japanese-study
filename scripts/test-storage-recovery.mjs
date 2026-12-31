import assert from 'node:assert/strict';
import { createDailyStore, dailyStorageKey } from '../src/daily-store.mjs';
import { createContrastReview } from '../src/discover-review.mjs';
import { createRemedialStore, remedialStorageKey } from '../src/remedial-storage.mjs';

const account = 'scope/a';
const day = '2026-12-31';
const summary = { total: 1, firstPass: 1, recovered: 0 };
const fixtures = [
  {
    key: dailyStorageKey(account), guest: dailyStorageKey(),
    saved: { version: 1, days: { '2026-12-30': summary } },
    malformed: '{"version":1,"days":[]}',
    write(storage) {
      return createDailyStore(new Map(), () => storage).change(account, state => { state.days[day] = summary; });
    },
    previous: state => state.days['2026-12-30'], added: state => state.days[day],
    expected: summary
  },
  {
    key: remedialStorageKey(account), guest: remedialStorageKey(),
    saved: { version: 1, wrong: { old: true } },
    malformed: '{"version":1,"wrong":[]}',
    write(storage) {
      return createRemedialStore(() => account, { storage: () => storage }).update(state => ({
        ...state, wrong: { ...state.wrong, new: true }
      }));
    },
    previous: state => state.wrong.old, added: state => state.wrong.new,
    expected: true
  },
  {
    key: 'jp-study-contrast-review-v1:account:' + account, guest: 'jp-study-contrast-review-v1:guest',
    saved: { trail: { old: day } },
    malformed: '{"trail":[]}',
    write(storage) {
      createContrastReview('account:' + account, { getStorage: () => storage,
        now: () => Date.parse('2026-12-30T16:00:00Z') }).record('trail', 'new', false);
    },
    previous: state => state.trail.old, added: state => state.trail.new,
    expected: '2027-01-01'
  }
];

for (const fixture of fixtures) {
  const { key, guest, saved, malformed, write, previous, added, expected } = fixture;
  const scopedBackup = `jp-study-damaged-v1:${encodeURIComponent(key)}`;
  const guestBackup = `jp-study-damaged-v1:${encodeURIComponent(guest)}`;
  const original = JSON.stringify(saved);
  const values = new Map([[key, original], [guest, 'private guest content']]);
  const writes = [];
  let deniedRead, deniedWrite;
  const storage = {
    getItem(name) {
      if (name === deniedRead) {
        deniedRead = undefined;
        throw new DOMException('Transient read failure', 'SecurityError');
      }
      return values.get(name) ?? null;
    },
    setItem(name, value) {
      writes.push(name);
      if (name === deniedWrite) throw new DOMException('Simulated quota exhaustion', 'QuotaExceededError');
      values.set(name, value);
    }
  };
  deniedRead = key;
  await write(storage);
  assert.deepEqual(writes, [], `${key}: an unreadable primary never triggers a write`);
  assert.equal(values.get(key), original);
  await write(storage);
  const joined = JSON.parse(values.get(key));
  assert.deepEqual(previous(joined), previous(saved));
  assert.deepEqual(added(joined), expected);
  assert.equal(values.has(scopedBackup), false, 'a valid existing state does not need a damage backup');

  const truncated = '{"partial":';
  values.set(key, truncated);
  writes.length = 0;
  deniedWrite = scopedBackup;
  await write(storage);
  assert.deepEqual(writes, [scopedBackup], `${key}: a failed backup never replaces the damaged primary`);
  assert.equal(values.get(key), truncated);
  deniedWrite = key;
  await write(storage);
  assert.deepEqual(JSON.parse(values.get(scopedBackup)), [truncated]);
  assert.equal(values.get(key), truncated, 'the backup survives a failed primary write');
  deniedWrite = undefined;
  await write(storage);
  assert.deepEqual(added(JSON.parse(values.get(key))), expected);
  assert.deepEqual(JSON.parse(values.get(scopedBackup)), [truncated], 'a retry does not duplicate the same archive');

  values.set(key, malformed);
  deniedRead = scopedBackup;
  await write(storage);
  assert.equal(values.get(key), malformed, 'an unreadable archive prevents replacement');
  await write(storage);
  assert.deepEqual(JSON.parse(values.get(scopedBackup)), [truncated, malformed]);
  assert.deepEqual(added(JSON.parse(values.get(key))), expected);
  assert.equal(values.get(guest), 'private guest content');
  assert.equal(values.has(guestBackup), false);
}

console.log('Daily, remedial and contrast stores preserve unreadable and damaged history within its own profile.');
