import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dailyStorageKey } from '../src/daily-store.mjs';
import { remedialStorageKey } from '../src/remedial-storage.mjs';
import { readSpeakingReviews, speakingStorageKey, updateSpeakingReview } from '../src/listening-speaking-store.mjs';
import { listeningReviewKey } from '../src/listening-review-store.mjs';
import { intermediateChallengeKey } from '../src/intermediate-challenge-store.mjs';
import { GUEST_PROGRESS_KEY, REVIEW_STORAGE_KEY, REVIEW_LAYOUT_KEY, PROGRESS_OWNER_KEY } from '../src/progress-storage.mjs';
import { createLessonWorkbook, lessonWorkbookStorageKey } from '../src/lesson-workbook-storage.mjs';
import {
  applyStudyRestore, exportStudyBackup, parseStudyBackup, previewStudyRestore, readPreviousStudyBackup,
  readQuarantinedStudyRecords,
  STUDY_BACKUP_MAX_BYTES
} from '../src/study-backup.mjs';

function memory(initial = []) {
  const entries = new Map(initial);
  return {
    get length() { return entries.size; },
    key(index) { return [...entries.keys()][index] ?? null; },
    getItem(key) { return entries.get(key) ?? null; },
    setItem(key, value) { entries.set(key, value); },
    removeItem(key) { entries.delete(key); }
  };
}

const account = 'account:one';
const lesson = 'y1-beginner-1-l01';
const daily = dailyStorageKey(account);
const contrast = `jp-study-contrast-review-v1:account:${account}`;
const remedial = remedialStorageKey(account);
const recent = `jp-study-recent-lessons-v1:account:${account}`;
const practice = `jp-study-reading-practice-v1:account:${encodeURIComponent(account)}:${lesson}:reading:exam`;
const dated = new Date('2026-12-31T05:00:08.000Z');
const day = '2026-12-31';
const cardId = 'y1-l01-v001';
const taskId = JSON.stringify(['questions', 'source', '日本語ですか？', 0]);
const values = new Map(Object.entries({
  [daily]: { version: 1, strategy: 'breadth', queued: { [cardId]: day }, queuePractice: { [cardId]: { day, outcome: 'early' } },
    days: { [day]: { total: 1, firstPass: 0, recovered: 0, assisted: 1, checkedWithHelp: 1,
      outcomes: [{ id: cardId, mode: 'reading', first: 'recast', early: true }] } },
    diagnosis: { day, outcomes: [{ id: cardId, mode: 'reading', first: 'exact' }] },
    activity: { [day]: { first: 1, retries: 2, earlyAttempts: 1, retryAttempts: 1, delayed: 1, delayedRemembered: 1,
      delayedExact: 1, delayedSelf: 0, evidenceLessons: [lesson], rounds: { core: 1 }, remedial: { 'cloze-test': cardId } } },
    session: { id: 1, day, kind: 'core', turns: [
      { id: 'y4-l12-g007', mode: 'apply', retry: false, reveal: 'missing', mistake: 1, result: 'again' },
      { id: cardId, mode: 'meaning', retry: false, hinted: true }
    ], finished: null } },
  [contrast]: { tara: { 'y2-l25-g001': day }, activity: { [day]: { tara: ['y2-l25-g001', 'y3-l2-g001'] } } },
  [remedial]: { version: 1, correctedCards: { [cardId]: '2026-12-30T16:00:00Z' }, completed: 2 },
  [recent]: [{ key: lesson, module: 'reading', itemId: null, readerPosition: 'practice-p1' }],
  [practice]: { steps: [taskId], answers: { [taskId]: 'はい' }, current: taskId, complete: true,
    choiceOrder: { [taskId]: ['いいえ', 'はい'] } }
}).map(([key, value]) => [key, JSON.stringify(value)]));
const secrets = [
  ['jp-study-sync-account-account:one', '{"cards":{"secret":true}}'],
  ['jp-study-remedial-account:one', 'unsafe'],
  ['jp-study-today-graded:account:account%3Aone', 'unsafe'],
  ['jp-study-daily-v1:guest', '{"version":1}'],
  ['jp-study-reading-practice-v1:account:second:y1-beginner-1-l01:reading:exam', 'do not read'],
  ['jp-study-reading-practice-v1:account:account%3Aone:y1-beginner-1-l01:reading:mp3', 'do not read'],
  [`jp-study-contrast-review-v1:account:${account}:extra`, 'do not read']
];

test('round trip is allowlisted, scope-bound and recoverable from a dated prior copy', async () => {
  const source = memory([...values, ...secrets]);
  const getItem = source.getItem.bind(source);
  source.getItem = key => {
    assert(values.has(key) || [speakingStorageKey(account), listeningReviewKey(account), intermediateChallengeKey(account), lessonWorkbookStorageKey(account)].includes(key), `should not inspect ${key}`);
    return getItem(key);
  };
  const file = exportStudyBackup(source, account, dated);
  assert.deepEqual(Object.keys(parseStudyBackup(file, account).records).sort(),
    ['contrast', 'daily', 'recent', 'remedial', `${lesson}:reading:exam`, 'workbooks'].sort());
  const old = JSON.stringify({ version: 1, completed: 9 });
  const removed = practice.replace(/exam$/, 'furigana');
  const destination = memory([[remedial, old], [removed, 'false'], ...secrets]);
  const before = exportStudyBackup(destination, account, dated);
  const preview = previewStudyRestore(destination, account, file, dated);
  assert.equal(destination.getItem(remedial), old);
  assert.equal(await applyStudyRestore(destination, preview, () => account, { locks: null }), true);
  assert.equal(destination.getItem(removed), null);
  for (const [key, value] of [...values, ...secrets]) assert.equal(destination.getItem(key), value);
  assert.equal(readPreviousStudyBackup(destination, account), before);
  assert.throws(() => previewStudyRestore(destination, 'other', file), { code: 'scope' });
  assert.throws(() => previewStudyRestore(destination, null, file), { code: 'scope' });
  assert.equal(readPreviousStudyBackup(destination, null), null);
  assert.equal(await applyStudyRestore(destination, previewStudyRestore(destination, account, file), () => account, { locks: null }), false);
});

test('oral due dates and missed goals are private, validated and portable in v2', async () => {
  const key = speakingStorageKey(account);
  const otherKey = speakingStorageKey('other');
  const source = memory([[otherKey, 'not ours']]);
  const speakingLesson = 'y4-intermediate-1-l05';
  const review = { due:'2027-01-01', missed:['destination', 'turns'] };
  assert.equal(await updateSpeakingReview(() => source, account, speakingLesson, review, {locks:null}), true);
  assert.equal(await updateSpeakingReview(() => source, account, speakingLesson, null, {locks:null, isCurrent:() => false}), false);
  assert.deepEqual(readSpeakingReviews(() => source, account), {[speakingLesson]:review});
  assert.deepEqual(readSpeakingReviews(() => source, null), {});
  const file = exportStudyBackup(source, account, dated);
  const parsed = parseStudyBackup(file, account);
  assert.deepEqual(parsed.records, {speaking:{version:1, lessons:{[speakingLesson]:review}}, workbooks:{}});
  for (const mutate of [
    value => { value.due = '2027-02-30'; },
    value => { value.missed.push('not-a-goal'); },
    value => { value.missed.push(value.missed[0]); },
    value => { value.draft = '駅どこ？'; }
  ]) {
    const bad = JSON.parse(file);
    mutate(bad.records.speaking.lessons[speakingLesson]);
    assert.throws(() => parseStudyBackup(JSON.stringify(bad), account), {code:'data'});
  }
  assert.throws(() => parseStudyBackup(file, null), {code:'scope'});
  assert.throws(() => parseStudyBackup(JSON.stringify({...parsed, version:1}), account), {code:'data'});
  const target = memory([[otherKey, 'not ours']]);
  await applyStudyRestore(target, previewStudyRestore(target, account, file, dated), () => account, {locks:null});
  assert.equal(target.getItem(key), source.getItem(key));
  assert.equal(target.getItem(otherKey), 'not ours');
  const olderV2 = exportStudyBackup(memory(values), account, dated);
  const preview = previewStudyRestore(target, account, olderV2, dated);
  assert.deepEqual(preview.planned.speaking, parsed.records.speaking);
  await applyStudyRestore(target, preview, () => account, {locks:null});
  assert.equal(target.getItem(key), source.getItem(key));
});

test('a twelve-question diagnostic and its exact recovery references are portable', () => {
  const turns = Array.from({ length: 12 }, (_, index) => ({
    id: `y1-l01-v${String(index + 1).padStart(3, '0')}`, mode: 'produce', retry: false
  }));
  const record = { version: 1, session: { id: 2, day, kind: 'diagnosis', turns },
    diagnosis: { day, outcomes: turns.map(({ id, mode }) => ({ id, mode, first: 'miss' })), practice: { [cardId]: day },
      practiceResults: { [cardId]: 'exact' } },
    parked: { id: 1, day, kind: 'core', turns: [{ id: 'y1-l01-g003', mode: 'gap' }] } };
  const source = memory([[daily, JSON.stringify(record)]]);
  assert.deepEqual(parseStudyBackup(exportStudyBackup(source, account, dated), account).records.daily, record);
  const probe = { ...record, strategy: 'intermediate', cueExposure: { [day]: { [cardId]: ['source', 'meaning:0'] } },
    diagnosis: { ...record.diagnosis, probeResults: { [cardId]: { day, mode: 'reading', result: 'miss', reason: 'blank' } } },
    session: { id: 3, day, kind: 'focus', strategy: 'intermediate', diagnosisProbe: true,
      turns: [{ id: cardId, mode: 'reading', early: true, relatedExposure: true, previousReason: 'form' }] },
    days: { [day]: { total: 1, firstPass: 0, recovered: 1,
      outcomes: [{ id: cardId, mode: 'produce', first: 'miss', retry: 'exact', retryExposed: true, reason: 'polarity' }] } } };
  const probeSource = memory([[daily, JSON.stringify(probe)]]);
  assert.deepEqual(parseStudyBackup(exportStudyBackup(probeSource, account, dated), account).records.daily, probe);
  const grammarId = 'y4-l7-g006';
  const meaning = { version: 1, diagnosis: { day, outcomes: [{ id: grammarId, mode: 'apply', first: 'meaningOnly' }],
    practice: { [grammarId]: day }, practiceResults: { [grammarId]: 'meaningOnly' } } };
  const meaningSource = memory([[daily, JSON.stringify(meaning)]]);
  assert.deepEqual(parseStudyBackup(exportStudyBackup(meaningSource, account, dated), account).records.daily, meaning);
});

test('corrupt, oversized, foreign or unsupported records fail before any overwrite', () => {
  const destination = memory(values);
  const file = exportStudyBackup(destination, account, dated);
  assert.throws(() => parseStudyBackup('{', account), { code: 'json' });
  assert.throws(() => parseStudyBackup('x'.repeat(STUDY_BACKUP_MAX_BYTES + 1), account), { code: 'size' });
  for (const [mutation, code] of [
    [file => { file.version = 10; }, 'version'],
    [file => { file.createdAt = '2026-02-30T10:00:00.000Z'; }, 'format'],
    [file => { file.scope = null; }, 'scope'],
    [file => { file.records = {}; }, 'data'],
    [file => { file.records.daily.queued[cardId] = '2026-02-30'; }, 'data'],
    [file => { file.records.daily.cards = { 'wrong id': 0 }; }, 'data'],
    [file => { file.records.recent[0].itemId = '<img>'; }, 'data'],
    [file => { file.records[`${lesson}:listening:exam`] = null; }, 'data'],
    [file => { delete file.records[`${lesson}:reading:exam`].answers[taskId]; }, 'data'],
    [file => { file.records['jp-study-sync-account-victim'] = {}; }, 'data']
  ]) {
    const malformed = JSON.parse(file);
    mutation(malformed);
    assert.throws(() => previewStudyRestore(destination, account, JSON.stringify(malformed)), { code });
  }
  assert.equal(exportStudyBackup(destination, account, dated), file);
  destination.setItem(daily, '{"version":1,"session":20}');
  assert.throws(() => previewStudyRestore(destination, account, file), { code: 'existing' });
  destination.setItem(daily, '{"version":2,"session":null}');
  assert.throws(() => previewStudyRestore(destination, account, file), { code: 'local-version' });
});

test('a truncated local record can be quarantined only with confirmation', async () => {
  const file = exportStudyBackup(memory(values), account, dated);
  const raw = '{"version":1,"session":' + ' '.repeat(2400);
  const older = exportStudyBackup(memory([[remedial, '{"version":1,"completed":9}']]), account, dated);
  const destination = memory([[daily, raw], [remedial, '{"version":1,"completed":1}'], ...secrets]);
  destination.setItem(`jp-study-backup-before-v1:account:${encodeURIComponent(account)}`, older);
  const preview = previewStudyRestore(destination, account, file, dated);
  const options = { locks: null, confirmDamaged: true };
  assert.deepEqual(preview.damaged, ['daily']);
  assert.equal(preview.current.remedial.completed, 1);
  assert.throws(() => exportStudyBackup(destination, account), { code: 'existing' });
  await assert.rejects(applyStudyRestore(destination, preview, () => account, { locks: null }), { code: 'confirm-damaged' });
  assert.equal(readQuarantinedStudyRecords(destination, account), null);
  assert.equal(destination.getItem(daily), raw);

  const write = destination.setItem.bind(destination);
  destination.setItem = (key, value) => {
    if (key.startsWith('jp-study-backup-damaged')) throw new Error('quota');
    write(key, value);
  };
  await assert.rejects(applyStudyRestore(destination, preview, () => account, options), { code: 'checkpoint' });
  assert.equal(destination.getItem(daily), raw);
  assert.equal(readPreviousStudyBackup(destination, account), older);

  // The damaged daily value is bigger than the replacement and is written first.
  destination.setItem = (key, value) => {
    if (key === practice) throw new Error('quota');
    write(key, value);
  };
  await assert.rejects(applyStudyRestore(destination, preview, () => account, options), { code: 'rolled-back' });
  assert.equal(destination.getItem(daily), raw);
  assert.equal(destination.getItem(contrast), null);

  destination.setItem = write;
  await assert.rejects(applyStudyRestore(destination, preview, () => 'other', options), { code: 'stale' });
  assert.equal(await applyStudyRestore(destination, preview, () => account, options), true);
  assert.equal(destination.getItem(daily), values.get(daily));
  assert.equal(readPreviousStudyBackup(destination, account), older);
  const quarantine = readQuarantinedStudyRecords(destination, account);
  assert.deepEqual(JSON.parse(quarantine).records, { daily: raw, remedial: '{"version":1,"completed":1}' });
  assert.throws(() => parseStudyBackup(quarantine, account), { code: 'format' });
  assert.equal(readQuarantinedStudyRecords(destination, 'other'), null);
  assert.equal(readQuarantinedStudyRecords(destination, null), null);
  for (const [key, value] of secrets) assert.equal(destination.getItem(key), value);
});

test('a storage read failure cannot start restoration or create a quarantine', async () => {
  const file = exportStudyBackup(memory(values), account, dated);
  const destination = memory([[daily, '{"version":1']]);
  const preview = previewStudyRestore(destination, account, file, dated);
  const getItem = destination.getItem.bind(destination);
  destination.getItem = key => {
    if (key === daily) throw new Error('unreadable');
    return getItem(key);
  };
  assert.throws(() => previewStudyRestore(destination, account, file), { code: 'storage' });
  await assert.rejects(applyStudyRestore(destination, preview, () => account, { locks: null, confirmDamaged: true }), { code: 'storage' });
  assert.equal(destination.length, 1);
  assert.equal(getItem(daily), '{"version":1');
});

test('stale previews cannot write after a same-scope edit, scope change or cancellation', async () => {
  const source = memory(values);
  const file = exportStudyBackup(source, account, dated);
  const destination = memory();
  const preview = previewStudyRestore(destination, account, file, dated);
  await assert.rejects(applyStudyRestore(destination, preview, () => null, { locks: null }), { code: 'stale' });
  await assert.rejects(applyStudyRestore(destination, preview, () => account, { locks: null, isCurrent: () => false }), { code: 'stale' });
  destination.setItem(remedial, '{"version":1,"completed":11}');
  await assert.rejects(applyStudyRestore(destination, preview, () => account, { locks: null }), { code: 'stale' });
  assert.equal(readPreviousStudyBackup(destination, account), null);
  assert.equal(destination.getItem(daily), null);
});

test('a checkpoint failure prevents overwrites and a partial write is rolled back', async () => {
  const file = exportStudyBackup(memory(values), account, dated);
  const destination = memory([[remedial, '{"version":1,"completed":9}']]);
  const preview = previewStudyRestore(destination, account, file, dated);
  const write = destination.setItem.bind(destination);
  destination.setItem = (key, value) => {
    if (key.startsWith('jp-study-backup-before')) throw new Error('quota');
    write(key, value);
  };
  await assert.rejects(applyStudyRestore(destination, preview, () => account, { locks: null }), { code: 'checkpoint' });
  assert.equal(destination.length, 1);
  destination.setItem = (key, value) => {
    if (key === practice) throw new Error('quota');
    write(key, value);
  };
  await assert.rejects(applyStudyRestore(destination, preview, () => account, { locks: null }), { code: 'rolled-back' });
  assert.equal(destination.getItem(remedial), '{"version":1,"completed":9}');
  assert.equal(destination.getItem(daily), null);
  assert.equal(destination.getItem(contrast), null);
  assert.equal(readPreviousStudyBackup(destination, account), preview.copy);
});

const guestDaily = dailyStorageKey(null);
const guestCards = '{"version":1,"cards":{"y1-l01-v001":{"status":"incorrect","bookmarked":true}}}';
const otherCards = '{"version":1,"cards":{"y1-l01-v002":{"status":"correct"}}}';
const viewedKey = 'jp-study-today';
const gradedKey = 'jp-study-today-graded';
const viewed = JSON.stringify({ [day]: 7 });
const graded = JSON.stringify({ [day]: [cardId] });

function guestMemory(initial = []) {
  return memory([[REVIEW_LAYOUT_KEY, 'true'], ...initial]);
}

test('guest v3 carries verified flashcards and statistics, with full rollback and a dated prior copy', async () => {
  const source = guestMemory([[GUEST_PROGRESS_KEY, guestCards], [REVIEW_STORAGE_KEY, guestCards],
    [viewedKey, viewed], [gradedKey, graded], [guestDaily, '{"version":1}']]);
  const file = exportStudyBackup(source, null, dated);
  const parsed = parseStudyBackup(file, null);
  assert.equal(parsed.version, 3);
  assert.deepEqual(parsed.records.flashcards, JSON.parse(guestCards));
  assert.deepEqual(parsed.records.flashViewed, JSON.parse(viewed));
  assert.deepEqual(parsed.records.flashGraded, JSON.parse(graded));
  assert.throws(() => parseStudyBackup(file, account), { code: 'scope' });
  assert.throws(() => parseStudyBackup(JSON.stringify({ ...parsed, scope: account }), account), { code: 'data' });
  assert.throws(() => parseStudyBackup(JSON.stringify({ ...parsed, version: 1 }), null), { code: 'data' });
  const priorViewed = JSON.stringify({ [day]: 99 });
  const target = guestMemory([[GUEST_PROGRESS_KEY, otherCards], [REVIEW_STORAGE_KEY, otherCards],
    [viewedKey, priorViewed], [daily, values.get(daily)]]);
  const preview = previewStudyRestore(target, null, file, dated);
  const write = target.setItem.bind(target);
  target.setItem = (key, value) => {
    if (key === GUEST_PROGRESS_KEY) throw new Error('quota');
    write(key, value);
  };
  await assert.rejects(applyStudyRestore(target, preview, () => null, { locks: null }), { code: 'rolled-back' });
  assert.equal(target.getItem(GUEST_PROGRESS_KEY), otherCards);
  assert.equal(target.getItem(REVIEW_STORAGE_KEY), otherCards);
  assert.equal(target.getItem(viewedKey), priorViewed);
  assert.equal(target.getItem(gradedKey), null);
  assert.deepEqual(parseStudyBackup(readPreviousStudyBackup(target, null), null).records.flashcards, JSON.parse(otherCards));

  target.setItem = write;
  assert.equal(await applyStudyRestore(target, preview, () => null, { locks: null }), true);
  assert.equal(target.getItem(GUEST_PROGRESS_KEY), guestCards);
  assert.equal(target.getItem(REVIEW_STORAGE_KEY), guestCards);
  assert.equal(target.getItem(daily), values.get(daily));
  assert.equal(target.getItem(viewedKey), viewed);
  assert.equal(target.getItem(gradedKey), graded);
  const priorCopy = readPreviousStudyBackup(target, null);
  assert.equal(await applyStudyRestore(target, previewStudyRestore(target, null, priorCopy), () => null, { locks: null }), true);
  assert.equal(target.getItem(GUEST_PROGRESS_KEY), otherCards);
  assert.equal(target.getItem(REVIEW_STORAGE_KEY), otherCards);
  assert.deepEqual(JSON.parse(target.getItem(gradedKey)), {});
});

test('a confirmed guest compatibility copy is portable if the main record is missing or damaged', async () => {
  for (const primary of [null, '{"version":1,"cards":']) {
    const source = guestMemory([[REVIEW_STORAGE_KEY, guestCards], [guestDaily, '{"version":1}']]);
    if (primary) source.setItem(GUEST_PROGRESS_KEY, primary);
    const file = exportStudyBackup(source, null, dated);
    assert.deepEqual(parseStudyBackup(file, null).records.flashcards, JSON.parse(guestCards));
    const preview = previewStudyRestore(source, null, file, dated);
    assert.deepEqual(preview.damaged, primary ? ['flashcards'] : []);
    if (primary) await assert.rejects(applyStudyRestore(source, preview, () => null, { locks: null }), { code: 'confirm-damaged' });
    assert.equal(await applyStudyRestore(source, preview, () => null, { locks: null, confirmDamaged: true }), true);
    assert.equal(source.getItem(GUEST_PROGRESS_KEY), guestCards);
    if (primary) {
      const archived = JSON.parse(readQuarantinedStudyRecords(source, null)).records;
      assert.equal(archived.flashcards, primary);
      assert.equal(archived.flashcardsCompatibility, guestCards);
    }
  }
});

test('legacy storage and a known other owner cannot become guest flashcards or counters', async () => {
  const old = memory([[REVIEW_STORAGE_KEY, otherCards], [viewedKey, viewed], [gradedKey, graded],
    [guestDaily, '{"version":1}']]);
  const standalone = parseStudyBackup(exportStudyBackup(old, null, dated), null);
  assert.deepEqual(Object.keys(standalone.records), ['daily', 'workbooks']);
  standalone.records.flashcards = JSON.parse(guestCards);
  const guestFile = JSON.stringify(standalone);
  assert.equal(await applyStudyRestore(old, previewStudyRestore(old, null, guestFile), () => null, { locks: null }), true);
  assert.equal(old.getItem(GUEST_PROGRESS_KEY), guestCards);
  assert.equal(old.getItem(REVIEW_STORAGE_KEY), otherCards);
  assert.equal(old.getItem(viewedKey), viewed);
  assert.equal(old.getItem(gradedKey), graded);

  const conflicted = guestMemory([[REVIEW_STORAGE_KEY, guestCards], [GUEST_PROGRESS_KEY, guestCards],
    [PROGRESS_OWNER_KEY, '"previous-account"'], [viewedKey, viewed], [guestDaily, '{"version":1}']]);
  const sharedRead = conflicted.getItem.bind(conflicted);
  conflicted.getItem = key => {
    assert.notEqual(key, REVIEW_STORAGE_KEY, 'known other ownership rules out even reading the shared copy');
    return sharedRead(key);
  };
  const exported = parseStudyBackup(exportStudyBackup(conflicted, null, dated), null);
  assert.equal(exported.records.flashViewed, undefined);
  exported.records.flashcards = JSON.parse(otherCards);
  await applyStudyRestore(conflicted, previewStudyRestore(conflicted, null, JSON.stringify(exported)), () => null, { locks: null });
  assert.equal(conflicted.getItem(GUEST_PROGRESS_KEY), otherCards);
  assert.equal(sharedRead(REVIEW_STORAGE_KEY), guestCards);
  assert.equal(conflicted.getItem(viewedKey), viewed);
});

test('v1 overlay leaves every absent record and guest flashcard intact', async () => {
  const target = guestMemory([[guestDaily, '{"version":1,"strategy":"balanced"}'],
    [remedialStorageKey(null), '{"version":1,"completed":7}'], [GUEST_PROGRESS_KEY, guestCards], [REVIEW_STORAGE_KEY, guestCards],
    [viewedKey, viewed], [gradedKey, graded]]);
  const previous = parseStudyBackup(exportStudyBackup(target, null, dated), null).records;
  const file = JSON.stringify({ format: 'japanese-study-device-records', version: 1, scope: null,
    createdAt: dated.toISOString(), records: { daily: { version: 1, strategy: 'breadth' } } });
  const preview = previewStudyRestore(target, null, file);
  assert.equal(await applyStudyRestore(target, preview, () => null, { locks: null }), true);
  assert.equal(target.getItem(GUEST_PROGRESS_KEY), guestCards);
  assert.equal(target.getItem(REVIEW_STORAGE_KEY), guestCards);
  assert.equal(target.getItem(viewedKey), viewed);
  assert.equal(target.getItem(gradedKey), graded);
  assert.equal(JSON.parse(target.getItem(remedialStorageKey(null))).completed, 7);
  assert.deepEqual(parseStudyBackup(readPreviousStudyBackup(target, null), null).records, previous);
});

const workbookLesson = 'y4-intermediate-1-l12';
const vocabularyBook = `${workbookLesson}:vocabulary`;
const grammarBook = `${workbookLesson}:grammar`;
const workbookKey = lessonWorkbookStorageKey(null);
const firstWord = 'y4-l12-v001';
const nextWord = 'y4-l12-v002';
const personalBooks = {
  [vocabularyBook]: { status: { [firstWord]: 'wrong', [nextWord]: 'right' }, stars: [firstWord] },
  [grammarBook]: { status: { 'y4-l12-g001': 'right' }, stars: ['y4-l12-g001'] }
};
const olderBooks = { [vocabularyBook]: { status: { [firstWord]: 'right' }, stars: [] } };
const oldBook = `jp-study-vocab-wb-v2:${workbookLesson}`;
const oldBookRaw = `  ${JSON.stringify({ ...olderBooks[vocabularyBook], direction:'reverse', listQuery:'我的字詞' })}  `;

test('v3 workbook export and restore preserve scope with exact rollback', async () => {
  const privateValues = [[oldBook, oldBookRaw],
    [lessonWorkbookStorageKey('another'), JSON.stringify(olderBooks)],
    [`jp-study-lesson-workbook-prefs-v1:guest:${vocabularyBook}`, '{"listQuery":"私人搜尋"}']];
  const source = guestMemory([[workbookKey, JSON.stringify(personalBooks)], [guestDaily, '{"version":1}'], ...privateValues]);
  const file = exportStudyBackup(source, null, dated);
  assert.deepEqual(parseStudyBackup(file, null).records.workbooks, personalBooks);
  assert.equal(file.includes('私人搜尋'), false);
  assert.equal(file.includes('我的字詞'), false);
  const target = guestMemory([[workbookKey, JSON.stringify(olderBooks)], ...privateValues]);
  const view = previewStudyRestore(target, null, file, dated);
  target.setItem(workbookKey, '{}');
  await assert.rejects(applyStudyRestore(target, view, () => null, { locks: null }), { code:'stale' });
  target.setItem(workbookKey, JSON.stringify(olderBooks));
  const write = target.setItem.bind(target);
  target.setItem = (key, value) => {
    if (key === workbookKey) throw new Error('quota');
    write(key, value);
  };
  await assert.rejects(applyStudyRestore(target, view, () => null, { locks: null }), { code:'rolled-back' });
  assert.deepEqual(JSON.parse(target.getItem(workbookKey)), olderBooks);
  assert.equal(target.getItem(guestDaily), null);
  assert.deepEqual(parseStudyBackup(readPreviousStudyBackup(target, null), null).records.workbooks, olderBooks);
  target.setItem = write;
  assert.equal(await applyStudyRestore(target, view, () => null, { locks: null }), true);
  assert.deepEqual(JSON.parse(target.getItem(workbookKey)), personalBooks);
  for (const [key, raw] of privateValues) assert.equal(target.getItem(key), raw);
  const older = JSON.parse(file);
  delete older.records.workbooks;
  older.version = 2;
  older.records.daily.strategy = 'breadth';
  assert.equal(await applyStudyRestore(target, previewStudyRestore(target, null, JSON.stringify(older)), () => null, { locks:null }), true);
  assert.deepEqual(JSON.parse(target.getItem(workbookKey)), personalBooks);

  for (const mutate of [
    value => { delete value.records.workbooks; },
    value => { value.records = {}; },
    value => { value.version = 2; },
    value => { value.records.workbooks[vocabularyBook].status['y4-l11-v001'] = 'wrong'; },
    value => { value.records.workbooks[grammarBook].stars.push(firstWord); },
    value => { value.records.workbooks[vocabularyBook].status[firstWord] = 'delete'; },
    value => { value.records.workbooks[vocabularyBook].listQuery = 'private'; }
  ]) {
    const malformed = JSON.parse(file);
    mutate(malformed);
    assert.throws(() => parseStudyBackup(JSON.stringify(malformed), null), { code:'data' });
  }
});

test('legacy workbook copy is explicit, guest-only, stale-safe and leaves the shared original byte-for-byte intact', async () => {
  const storage = memory([[oldBook, oldBookRaw]]);
  let active = 'alpha', generation = 0, ready = true;
  const blocked = [];
  const locks = { request: (_key, handler) => new Promise(resolve => blocked.push(() => resolve(handler()))) };
  const open = () => createLessonWorkbook({ lesson: workbookLesson, type: 'vocabulary', getAccount: () => active,
    getScopeVersion: () => generation, isReady: () => ready, storage: () => storage, locks });
  const signed = open();
  assert.equal(signed.legacy(), null);
  signed.save({ status:{ [firstWord]:'wrong' }, stars:[firstWord] });
  active = null;
  generation++;
  active = 'alpha';
  generation++;
  await blocked.shift()();
  assert.equal(storage.getItem(lessonWorkbookStorageKey('alpha')), null, 'an earlier authentication generation cannot save');
  active = null;
  generation++;
  ready = false;
  assert.equal(open().legacy(), null);
  ready = true;
  const guestStore = open();
  assert.deepEqual(guestStore.state, { status:{}, stars:[] });
  const displayed = guestStore.legacy();
  assert.deepEqual(displayed.progress, olderBooks[vocabularyBook]);
  assert.equal(storage.getItem(workbookKey), null);
  const copying = guestStore.copyLegacy(displayed);
  await blocked.shift()();
  assert.deepEqual(await copying, olderBooks[vocabularyBook]);
  assert.deepEqual(JSON.parse(storage.getItem(workbookKey)), olderBooks);
  assert.equal(storage.getItem(oldBook), oldBookRaw);
});

test('refreshing workbook marks preserves optimistic changes and ignores an obsolete scope', async () => {
  const storage = memory();
  const blocked = [];
  let generation = 0;
  const locks = { request: (_key, handler) => new Promise(resolve => blocked.push(() => resolve(handler()))) };
  const store = createLessonWorkbook({ lesson:workbookLesson, type:'vocabulary', getAccount:() => null,
    getScopeVersion:() => generation, isReady:() => true, storage:() => storage, locks });
  store.save({ status:{ [firstWord]:'wrong' }, stars:[firstWord] });
  storage.setItem(workbookKey, JSON.stringify({ [vocabularyBook]:{ status:{ [nextWord]:'right' }, stars:[nextWord] } }));
  const latest = store.refresh();
  assert.deepEqual(latest.status, { [firstWord]:'wrong', [nextWord]:'right' });
  assert.deepEqual(new Set(latest.stars), new Set([firstWord, nextWord]));
  assert.equal(store.refresh(), null);
  await blocked.shift()();
  assert.deepEqual(JSON.parse(storage.getItem(workbookKey))[vocabularyBook], latest);
  generation++;
  storage.setItem(workbookKey, '{}');
  assert.equal(store.refresh(), null);
});
