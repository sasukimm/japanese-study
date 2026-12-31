import { withReviewLock } from './progress-storage.mjs';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const scope = account => account == null ? 'guest' : `account:${encodeURIComponent(account)}`;
const workbookId = /^(y([34])-intermediate-1-l(\d{2})):(vocabulary|grammar)$/u;

export const lessonWorkbookStorageKey = account => `jp-study-lesson-workbooks-v1:${scope(account)}`;
const preferencesKey = (account, id) => `jp-study-lesson-workbook-prefs-v1:${scope(account)}:${id}`;
const legacyKey = (lesson, type) => type === 'grammar'
  ? `jp-study-grammar-wb-v1:${lesson}` : `jp-study-vocab-wb-v2:${lesson}`;
const empty = () => ({ status: {}, stars: [] });

function materialId(workbook, value) {
  if (typeof value !== 'string') return false;
  const [, , year, lesson, type] = workbook;
  const match = /^y([34])-l(\d{1,2})-([vg])\d{3}$/u.exec(value);
  return match && match[1] === year && Number(match[2]) === Number(lesson) && match[3] === type[0];
}

function validProgress(workbook, progress) {
  if (!object(progress) || Object.keys(progress).length !== 2 || !object(progress.status) || !Array.isArray(progress.stars)) return false;
  const grades = Object.entries(progress.status);
  return grades.length <= 300 && grades.every(([key, result]) =>
    materialId(workbook, key) && (result === 'right' || result === 'wrong'))
    && progress.stars.length <= 300 && new Set(progress.stars).size === progress.stars.length
    && progress.stars.every(key => materialId(workbook, key));
}

export function validLessonWorkbooks(value) {
  return object(value) && Object.keys(value).length <= 20 && Object.entries(value).every(([key, progress]) => {
    const workbook = workbookId.exec(key);
    if (!workbook) return false;
    const [, , year, lesson, type] = workbook;
    const supported = year === '4' ? Number(lesson) >= 5 && Number(lesson) <= 12
      : Number(lesson) >= 1 && Number(lesson) <= 4 && type === 'vocabulary';
    return supported && validProgress(workbook, progress);
  });
}

export const hasWorkbookGrades = progress => Boolean(Object.keys(progress.status).length || progress.stars.length);

function readWorkbooks(storage, key) {
  const raw = storage.getItem(key);
  const workbooks = raw === null ? {} : JSON.parse(raw);
  if (!validLessonWorkbooks(workbooks)) throw new Error('Invalid lesson workbook');
  return workbooks;
}

export function createLessonWorkbook({
  lesson, type, getAccount, getScopeVersion, isReady, storage = () => globalThis.localStorage, locks,
  onIssue = () => {}
}) {
  const account = getAccount() ?? null;
  const scopeVersion = getScopeVersion();
  const authorised = isReady();
  const id = `${lesson}:${type}`;
  const key = lessonWorkbookStorageKey(account);
  const settings = preferencesKey(account, id);
  const stillCurrent = () => authorised && isReady()
    && getScopeVersion() === scopeVersion && (getAccount() ?? null) === account;
  let original = empty(), preferences = {};
  if (stillCurrent()) {
    try { original = readWorkbooks(storage(), key)[id] || empty(); }
    catch { onIssue('無法讀取本課閃卡紀錄，原有資料已保留。'); }
    try { preferences = JSON.parse(storage().getItem(settings)) || {}; } catch {}
  }
  const state = { ...preferences, status: { ...original.status }, stars: [...original.stars] };
  let pendingGrades = new Map(), pendingStars = new Map();
  let baseline = original, lastPrefs = JSON.stringify(preferences);

  function withLocalEdits(progress) {
    const status = { ...progress.status };
    for (const [key, value] of pendingGrades) {
      if (value === undefined) delete status[key];
      else status[key] = value;
    }
    const stars = new Set(progress.stars);
    for (const [key, present] of pendingStars) {
      if (present) stars.add(key);
      else stars.delete(key);
    }
    return { status, stars: [...stars] };
  }

  function refresh() {
    if (!stillCurrent()) return null;
    try {
      const progress = withLocalEdits(readWorkbooks(storage(), key)[id] || empty());
      const sameGrades = Object.keys(progress.status).length === Object.keys(baseline.status).length
        && Object.entries(progress.status).every(([id, grade]) => baseline.status[id] === grade);
      const sameStars = progress.stars.length === baseline.stars.length && progress.stars.every(id => baseline.stars.includes(id));
      if (sameGrades && sameStars) return null;
      baseline = progress;
      return { status: { ...progress.status }, stars: [...progress.stars] };
    } catch {
      onIssue('無法讀取本課閃卡紀錄，原有資料已保留。');
      return null;
    }
  }

  function save({ status, stars, ...prefs }) {
    if (!stillCurrent()) {
      if (!authorised) onIssue('正在確認帳戶，暫時無法儲存本課閃卡紀錄。');
      return;
    }
    const serialized = JSON.stringify(prefs);
    if (serialized !== lastPrefs) {
      try {
        storage().setItem(settings, serialized);
        lastPrefs = serialized;
      } catch { /* Preferences do not prevent saving grades. */ }
    }
    for (const key of new Set([...Object.keys(status), ...Object.keys(baseline.status)])) {
      if (status[key] !== baseline.status[key]) pendingGrades.set(key, status[key]);
    }
    const beforeStars = new Set(baseline.stars), afterStars = new Set(stars);
    for (const key of new Set([...beforeStars, ...afterStars])) {
      if (beforeStars.has(key) !== afterStars.has(key)) pendingStars.set(key, afterStars.has(key));
    }
    baseline = { status: { ...status }, stars: [...stars] };
    if (!pendingGrades.size && !pendingStars.size) return;
    // Apply only this tab's grade/star edits, preserving other cards and lessons.
    void withReviewLock(key, () => {
      if (!stillCurrent() || (!pendingGrades.size && !pendingStars.size)) return;
      const target = storage();
      const all = readWorkbooks(target, key);
      all[id] = withLocalEdits(all[id] || empty());
      if (!validLessonWorkbooks(all)) throw new Error('Invalid lesson workbook');
      target.setItem(key, JSON.stringify(all));
      pendingGrades = new Map();
      pendingStars = new Map();
      onIssue('');
    }, locks).catch(() => {
      if (stillCurrent()) onIssue('本課閃卡紀錄未能儲存，請檢查瀏覽器儲存設定後再試。');
    });
  }

  function legacy() {
    if (!stillCurrent() || account !== null) return null;
    try {
      const raw = storage().getItem(legacyKey(lesson, type));
      if (raw === null) return null;
      let value;
      try { value = JSON.parse(raw); } catch { return { progress: null, raw }; }
      const progress = { status: value?.status, stars: value?.stars };
      return { progress: validLessonWorkbooks({ [id]: progress }) ? progress : null, raw };
    } catch { return null; }
  }

  async function copyLegacy(expected) {
    return withReviewLock(key, () => {
      if (!stillCurrent() || account !== null) return null;
      const current = legacy();
      if (!current?.progress || current.raw !== expected.raw) return null;
      const target = storage();
      const all = readWorkbooks(target, key);
      if (hasWorkbookGrades(all[id] || empty()) || pendingGrades.size || pendingStars.size) return null;
      all[id] = current.progress;
      target.setItem(key, JSON.stringify(all));
      baseline = current.progress;
      return current.progress;
    }, locks);
  }

  return { state, legacy, copyLegacy, save, refresh, stillCurrent };
}
