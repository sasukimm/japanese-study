import { speakingGoals } from './listening-speaking-goals.mjs';

const prefix = 'jp-study-speaking-review-v1:';
export const speakingStorageKey = account => prefix + (account == null ? 'guest' : `account:${encodeURIComponent(account)}`);
const empty = () => ({ version:1, lessons:{} });
const object = value => value && typeof value === 'object' && !Array.isArray(value);

function validDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validReview(lesson, record) {
  if (!object(record) || Object.keys(record).length !== 2 || !validDay(record.due) || !Array.isArray(record.missed)) return false;
  const valid = speakingGoals(lesson).map(goal => goal.id);
  return record.missed.length > 0 && new Set(record.missed).size === record.missed.length
    && record.missed.every(id => valid.includes(id));
}

export function validSpeakingReviews(state) {
  return Boolean(object(state) && Object.keys(state).length === 2 && state.version === 1 && object(state.lessons)
    && Object.entries(state.lessons).every(([lesson, record]) => validReview(lesson, record)));
}

function read(storage, account) {
  const raw = storage.getItem(speakingStorageKey(account));
  const state = raw === null ? empty() : JSON.parse(raw);
  if (!validSpeakingReviews(state)) throw new Error('Invalid speaking review record');
  return state;
}

export function readSpeakingReviews(storage, account) {
  try { return read(storage(), account).lessons; }
  catch { return {}; }
}

export async function updateSpeakingReview(storage, account, lesson, review, {
  locks = globalThis.navigator?.locks, isCurrent = () => true
} = {}) {
  if (!speakingGoals(lesson).length || (review !== null && !validReview(lesson, review))) return false;
  const key = speakingStorageKey(account);
  function write() {
    if (!isCurrent()) return false;
    const device = storage();
    const state = read(device, account);
    if (review) state.lessons[lesson] = review;
    else if (!Object.hasOwn(state.lessons, lesson)) return true;
    else delete state.lessons[lesson];
    device.setItem(key, JSON.stringify(state));
    return true;
  }
  try { return locks?.request ? await locks.request(key, write) : write(); }
  catch { return false; }
}
