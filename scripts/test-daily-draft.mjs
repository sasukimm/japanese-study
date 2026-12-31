import assert from 'node:assert/strict';
import { createDailyDraft, dailyDraftLifetime } from '../src/daily-draft.mjs';

const stored = new Map();
const storage = () => ({
  getItem: key => stored.get(key),
  setItem: (key, value) => stored.set(key, value),
  removeItem: key => stored.delete(key)
});
const historyEntry = () => ({ state: null, replaceState(state) { this.state = state; } });
const tab = historyEntry();
let now = 1_800_000_000_000;
let timer;
let expired = 0;
let count = 0;
const setup = {
  storage, history: () => tab, now: () => now, newAnchor: () => `draft-${++count}`,
  schedule: callback => { timer = callback; }, cancel: () => { timer = undefined; }, onExpire: () => { expired++; }
};
const turn = { sessionId: 1, day: '2026-12-31', kind: 'diagnosis', position: 0, id: 'y1-l01-v001', mode: 'produce' };
const revealed = { ...turn, reveal: 'compare', revealedOn: turn.day };
const draft = createDailyDraft(setup);
draft.write(turn, { value: 'テスト' });
assert.equal(draft.read({ ...turn, retry: false, variant: 0 }).value, 'テスト', 'equivalent legacy turn metadata matches');
assert.equal(createDailyDraft({ ...setup, history: historyEntry }).read(turn), undefined, 'copied storage alone cannot resume a draft');
assert.equal(createDailyDraft(setup).read(revealed), undefined, 'a different tab revealing the turn does not qualify this draft');
draft.advance(turn, revealed);
assert.equal(createDailyDraft(setup).read(revealed).value, 'テスト');
const recast = { ...revealed, recast: true, hinted: true };
draft.write(revealed, { rewrite: '言い換え', recastFailed: true });
draft.advance(revealed, recast);
assert.deepEqual(createDailyDraft(setup).read(recast), { value: 'テスト', rewrite: '言い換え', recastFailed: true });
draft.advance(recast, { ...turn, position: 1 });
assert.equal(stored.size, 0, 'grading removes a draft even while the round continues');

draft.write(turn, { value: '取り消し' });
draft.discardOther(null, { ...turn, retry: true });
assert.equal(stored.size, 0, 'a replacement attempt cannot reuse an older draft');
draft.write({ ...turn, account: 'learner-A' }, { value: '個別' });
const reloaded = createDailyDraft(setup);
assert.equal(reloaded.read(turn), undefined, 'guest startup cannot see a returning account draft');
reloaded.switchAccount('learner-A');
assert.equal(reloaded.read({ ...turn, account: 'learner-A' }).value, '個別');
reloaded.switchAccount('learner-B');
assert.equal(stored.size, 0);
reloaded.switchAccount('learner-A');
assert.equal(reloaded.read({ ...turn, account: 'learner-A' }), undefined, 'switching back does not revive the discarded draft');

draft.write(turn, { value: '期限' });
now += dailyDraftLifetime;
timer();
assert.equal(expired, 1);
assert.equal(draft.read(turn), undefined);
assert.equal(stored.size, 0);

const memory = createDailyDraft({ ...setup, storage: () => { throw new DOMException('Unavailable', 'SecurityError'); } });
memory.write(turn, { value: 'メモリー' });
assert.equal(memory.read(turn).value, 'メモリー');
assert.equal(createDailyDraft(setup).read(turn), undefined);
memory.clear();
assert.equal(memory.read(turn), undefined);

draft.write(turn, { value: '削除' });
const readonly = createDailyDraft({ ...setup, storage: () => ({
  ...storage(), removeItem() { throw new DOMException('Read only', 'SecurityError'); }
}) });
assert.equal(readonly.read(turn).value, '削除');
readonly.clear();
assert.equal(createDailyDraft(setup).read(turn), undefined, 'clearing also revokes the history anchor if storage cannot delete');
draft.write(turn, { value: '前の文' });
const outOfSpace = createDailyDraft({ ...setup, storage: () => ({
  ...storage(), setItem() { throw new DOMException('Full', 'QuotaExceededError'); }
}) });
outOfSpace.write(turn, { value: '新しい文' });
assert.equal(outOfSpace.read(turn).value, '新しい文');
assert.equal(createDailyDraft(setup).read(turn), undefined, 'an unsuccessful update cannot revive the older draft');
outOfSpace.clear();
draft.clear();
console.log('Daily tab drafts respect exact turns, account scope, reload anchors, grading, replacement and expiry.');
