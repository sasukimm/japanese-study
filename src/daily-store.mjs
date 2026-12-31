import { normaliseDaily } from './daily-plan.mjs';
import { preserveDamagedStorage } from './store-damage-backup.mjs';

const prefix = 'jp-study-daily-v1:';
export const dailyStorageKey = account => prefix + (account ? `account:${encodeURIComponent(account)}` : 'guest');
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const fields = ['cards', 'exposure', 'cueExposure', 'flash', 'signals', 'queued', 'queuePractice', 'days', 'extras', 'activity'];

export function createDailyStore(materials, getStorage = () => localStorage) {
  const remembered = new Map();

  function read(account) {
    const key = dailyStorageKey(account);
    const last = remembered.get(key);
    let raw;
    try {
      raw = getStorage().getItem(key) ?? null;
    } catch {
      return { ...(last || { state: normaliseDaily(null, materials) }), readable: false, available: false };
    }
    if (last?.raw === raw) return { ...last, readable: true };

    let parsed;
    try { parsed = JSON.parse(raw); } catch { /* Keep the original until a durable backup can be written. */ }
    const damaged = raw !== null && (!record(parsed) || parsed.version !== 1 ||
      fields.some(field => parsed[field] !== undefined && !record(parsed[field])) ||
      ['session', 'parked'].some(field => parsed[field] != null && !record(parsed[field])));
    const entry = { raw, readable: true, available: true, damaged, state: normaliseDaily(parsed, materials) };
    remembered.set(key, entry);
    return entry;
  }

  async function change(account, update) {
    const key = dailyStorageKey(account);
    function apply() {
      const entry = read(account);
      const state = normaliseDaily(entry.state, materials);
      if (update(state) === false) return entry;
      const next = { ...entry, available: false, state };
      try {
        if (entry.readable) {
          const storage = getStorage();
          if (entry.damaged) preserveDamagedStorage(storage, key, entry.raw);
          const raw = JSON.stringify(state);
          storage.setItem(key, raw);
          Object.assign(next, { raw, available: true, damaged: false });
        }
      } catch { /* Continue in this tab until storage can be read and written. */ }
      remembered.set(key, next);
      return next;
    }
    // Read and write under a per-account lock so two open browsers tabs
    // cannot both grade the same turn or discard each other's answers.
    const locks = globalThis.navigator?.locks;
    if (locks) {
      try { return await locks.request(key, apply); } catch { /* Browsers may disable Web Locks. */ }
    }
    return apply();
  }

  return { read, change };
}
