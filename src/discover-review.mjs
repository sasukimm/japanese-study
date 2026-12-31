import { addStudyDays, studyDay } from './daily-plan.mjs';
import { preserveDamagedStorage } from './store-damage-backup.mjs';
import { taraTransfer, taraTransferCues, transferOutcomes, transferRecordId } from './discover-transfer.mjs';

const prefix = 'jp-study-contrast-review-v1:';
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const object = value => value && typeof value === 'object' && !Array.isArray(value);

export const contrastScope = accountId => accountId ? 'account:' + accountId : 'guest';
export const contrastStorageKey = accountId => prefix + contrastScope(accountId);
const answerId = value => typeof value === 'string' && /^[a-z0-9-]{1,160}$/iu.test(value) && value !== 'constructor';

function cleanActivity(value) {
  if (!object(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([day, trails]) => validDay(day) && object(trails)).map(([day, trails]) => [day,
    Object.fromEntries(Object.entries(trails).filter(([trail, ids]) => answerId(trail) && Array.isArray(ids))
      .map(([trail, ids]) => [trail, [...new Set(ids.filter(answerId))].slice(0, 150)]))]));
}

export function createContrastReview(scope, { getStorage = () => localStorage, now = Date.now } = {}) {
  const key = prefix + scope;
  function read() {
    let storage, raw;
    try {
      storage = getStorage();
      raw = storage.getItem(key) ?? null;
    } catch {
      return { records: {}, activity: {} };
    }
    let parsed;
    try { parsed = JSON.parse(raw); } catch { /* Preserve malformed storage before replacing it. */ }
    const { activity: storedActivity, ...records } = object(parsed) ? parsed : {};
    const activity = cleanActivity(storedActivity);
    const damaged = raw !== null && (!object(parsed) ||
      (storedActivity !== undefined && JSON.stringify(storedActivity) !== JSON.stringify(activity)) ||
      Object.values(records).some(dates => !object(dates) || Object.values(dates).some(date => !validDay(date))));
    const usable = damaged ? Object.fromEntries(Object.entries(records).flatMap(([trail, dates]) => {
      const valid = object(dates) ? Object.entries(dates).filter(([, date]) => validDay(date)) : [];
      return valid.length ? [[trail, Object.fromEntries(valid)]] : [];
    })) : records;
    return { records: usable, activity, storage, raw, damaged };
  }

  function due(trail) {
    const dates = read().records[trail.id];
    const today = studyDay(now());
    return trail.questions.filter(question => validDay(dates?.[question.id]) && dates[question.id] <= today);
  }

  function pending() { return read().records; }
  function snapshot() { const { records, activity } = read(); return { records, activity }; }

  function transferQueue() {
    const dates = read().records.tara || {};
    return taraTransferCues.flatMap(cue => {
      const variant = taraTransfer[cue].scenarios.findIndex((_, index) => validDay(dates[transferRecordId(cue, index)]));
      if (variant < 0) return [];
      return [{ trailId: 'tara', cue, label: taraTransfer[cue].label, variant,
        due: dates[transferRecordId(cue, variant)], href: `#/courses?trail=tara&transfer=${cue}` }];
    });
  }

  function recordTransfer(cue, variant, outcome) {
    if (!Object.hasOwn(taraTransfer, cue) || !taraTransfer[cue].scenarios[variant]
      || !Object.hasOwn(transferOutcomes, outcome)) return false;
    const { records, activity, storage, raw, damaged } = read();
    if (!storage) return false;
    const dates = { ...records.tara };
    taraTransfer[cue].scenarios.forEach((_, index) => delete dates[transferRecordId(cue, index)]);
    if (outcome !== 'done') {
      const next = (variant + 1) % taraTransfer[cue].scenarios.length;
      dates[transferRecordId(cue, next)] = addStudyDays(studyDay(now()), 1);
    }
    if (Object.keys(dates).length) records.tara = dates;
    else delete records.tara;
    try {
      if (damaged) preserveDamagedStorage(storage, key, raw);
      storage.setItem(key, JSON.stringify({ ...records, activity }));
      return true;
    } catch { return false; }
  }

  function record(trailId, questionId, correct) {
    const { records, activity, storage, raw, damaged } = read();
    if (!storage || !answerId(trailId) || !answerId(questionId) || trailId === 'activity') return;
    const existing = records[trailId];
    const dates = existing && typeof existing === 'object' && !Array.isArray(existing) ? { ...existing } : {};
    const day = studyDay(now());
    if (correct) {
      if (validDay(dates[questionId]) && dates[questionId] <= day) delete dates[questionId];
    } else {
      dates[questionId] = addStudyDays(day, 1);
    }
    if (Object.keys(dates).length) records[trailId] = dates;
    else delete records[trailId];
    try {
      if (damaged) preserveDamagedStorage(storage, key, raw);
      const daily = activity[day] ||= {};
      daily[trailId] = [...new Set([...(daily[trailId] || []), questionId])];
      const oldest = addStudyDays(day, -89);
      for (const date of Object.keys(activity)) if (date < oldest) delete activity[date];
      storage.setItem(key, JSON.stringify({ ...records, activity }));
    } catch { /* Do not replace active history if the raw backup could not be saved. */ }
  }

  return { due, pending, snapshot, record, transferQueue, recordTransfer };
}

export function readContrastTransferQueue(accountId, options) {
  return createContrastReview(contrastScope(accountId), options).transferQueue();
}
