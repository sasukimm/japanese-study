import { REMEDIAL_KEY, normalizeRemedial } from './remedial.mjs';
import { preserveDamagedStorage } from './store-damage-backup.mjs';

export const remedialStorageKey = account => account == null
  ? REMEDIAL_KEY : `${REMEDIAL_KEY}-account-${encodeURIComponent(account)}`;
const record = value => value && typeof value === 'object' && !Array.isArray(value);

export function createRemedialStore(getAccountId, {
  storage = () => globalThis.localStorage, locks = globalThis.navigator?.locks
} = {}) {
  const temporary = new Map();
  const key = () => remedialStorageKey(getAccountId());

  function read() {
    const scope = key();
    let stored;
    try {
      stored = storage().getItem(scope) ?? null;
    } catch {
      // A restricted browser can still keep the session in this tab.
    }
    const fallback = temporary.get(scope);
    const unsaved = fallback && (stored === undefined || fallback.stored === stored);
    if (fallback && !unsaved) temporary.delete(scope);
    const raw = unsaved ? fallback.raw : stored;
    let value, durable;
    try { durable = JSON.parse(stored); } catch { /* Preserve malformed storage before replacing it. */ }
    if (unsaved) value = JSON.parse(raw);
    else value = durable;
    const damaged = stored != null && (!record(durable) || durable.version !== 1 ||
      ['wrong', 'correctedCards'].some(field => durable[field] !== undefined && !record(durable[field])) ||
      (durable.session != null && !record(durable.session)));
    return { key: scope, stored, raw, damaged, available: !unsaved && stored !== undefined, state: normalizeRemedial(value) };
  }

  async function update(change, expected) {
    const scope = key();
    function write() {
      const current = read();
      if (current.key !== scope || (expected && (expected.key !== scope || expected.raw !== current.raw))) {
        return { ...current, applied: false };
      }
      const state = change(current.state);
      const raw = JSON.stringify(state);
      if (raw === JSON.stringify(current.state)) return { ...current, applied: false };
      if (key() !== scope) return { ...read(), applied: false };
      function retain() {
        temporary.set(scope, { stored: current.stored, raw });
        return { ...current, raw, state: normalizeRemedial(state), available: false, applied: true };
      }
      if (current.stored === undefined) return retain();
      try {
        const target = storage();
        if (current.damaged) preserveDamagedStorage(target, scope, current.stored);
        target.setItem(scope, raw);
        temporary.delete(scope);
      } catch { return retain(); }
      return { ...current, raw, stored: raw, damaged: false, state: normalizeRemedial(state), available: true, applied: true };
    }
    return locks?.request ? locks.request(scope, write) : write();
  }

  return { key, read, update };
}
