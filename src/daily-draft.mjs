export const dailyDraftLifetime = 10 * 60 * 1000;
const storageKey = 'jp-study-daily-tab-draft-v1';
const historyKey = 'jpDailyDraftAnchor';

export const dailyDraftAttempt = turn => turn && JSON.stringify([
  turn.sessionId, turn.day, turn.kind, turn.position, turn.id, turn.retry === true,
  turn.mode, turn.variant ?? 0, turn.signalKey ?? null, turn.signalAt ?? null
]);
const revision = turn => JSON.stringify([
  turn.hinted === true, turn.reveal ?? null, turn.revealedOn ?? null, turn.mistake ?? null,
  turn.recast === true, turn.exposedOn ?? null, turn.previousExposure ?? null, turn.early === true
]);
const belongs = (record, account) => record?.account === (account ?? null);
const matches = (record, turn) => turn && belongs(record, turn.account)
  && record.attempt === dailyDraftAttempt(turn) && record.revision === revision(turn);

export function createDailyDraft({
  storage = () => globalThis.sessionStorage,
  history = () => globalThis.history,
  now = Date.now,
  newAnchor = () => globalThis.crypto.randomUUID(),
  schedule = setTimeout,
  cancel = clearTimeout,
  onExpire = () => {}
} = {}) {
  let record;
  let timer;
  let mayResume = true;

  function stored() {
    try { return JSON.parse(storage()?.getItem(storageKey) || 'null'); }
    catch { return null; }
  }

  function anchorEntry(anchor) {
    try {
      const page = history();
      if (!page) return false;
      if (page.state?.[historyKey] !== anchor) page.replaceState({ ...page.state, [historyKey]: anchor }, '');
      return true;
    } catch { return false; }
  }

  function clear() {
    const anchor = record?.anchor || stored()?.anchor;
    record = undefined;
    cancel(timer);
    mayResume = false;
    try { storage()?.removeItem(storageKey); }
    catch {
      // If storage became read-only, make its copy ineligible on reload.
      try { if (history()?.state?.[historyKey] === anchor) anchorEntry(null); } catch {}
    }
  }

  function fresh(entry) {
    const remaining = entry?.expires - now();
    return remaining > 0 && remaining <= dailyDraftLifetime;
  }

  function arm() {
    cancel(timer);
    timer = schedule(() => {
      if (!record) return;
      if (fresh(record)) { arm(); return; }
      clear();
      onExpire();
    }, Math.max(0, record.expires - now()));
  }

  function load() {
    if (record && !fresh(record)) { clear(); onExpire(); }
    if (record || !mayResume) return record;
    const saved = stored();
    if (!saved) return;
    if (!fresh(saved)) { clear(); return; }
    try {
      // A new window may inherit sessionStorage from its opener, but not
      // this history entry. Never resume that inherited copy.
      if (!saved.anchor || history()?.state?.[historyKey] !== saved.anchor) return;
    } catch { return; }
    if (typeof saved.value !== 'string' || saved.value.length > 180
      || typeof saved.rewrite !== 'string' || saved.rewrite.length > 180) return;
    record = saved;
    arm();
    return record;
  }

  function persist() {
    arm();
    try {
      if (!record.anchor) record.anchor = newAnchor();
      if (anchorEntry(record.anchor)) storage()?.setItem(storageKey, JSON.stringify(record));
    } catch {
      // Keep the current text in memory and stop any older saved version
      // from coming back after a reload.
      anchorEntry(null);
    }
  }

  function read(turn) {
    const saved = load();
    if (matches(saved, turn)) return { value: saved.value, rewrite: saved.rewrite, recastFailed: saved.recastFailed };
  }

  function write(turn, changes) {
    if (!turn) return;
    const previous = read(turn) || { value: '', rewrite: '', recastFailed: false };
    const value = (changes.value ?? previous.value).slice(0, 180);
    const rewrite = (changes.rewrite ?? previous.rewrite).slice(0, 180);
    if (!value && !rewrite) { clear(); return; }
    record = {
      account: turn.account ?? null, attempt: dailyDraftAttempt(turn), revision: revision(turn),
      anchor: matches(record, turn) ? record.anchor : undefined,
      expires: now() + dailyDraftLifetime, value, rewrite,
      recastFailed: Boolean(rewrite && (changes.recastFailed ?? previous.recastFailed))
    };
    persist();
  }

  function advance(before, after) {
    const saved = load();
    if (!matches(saved, before)) return;
    if (!after || !belongs(saved, after.account) || saved.attempt !== dailyDraftAttempt(after)) { clear(); return; }
    saved.revision = revision(after);
    persist();
  }

  function discardOther(account, turn) {
    const saved = load();
    if (belongs(saved, account) && !matches(saved, turn)) clear();
  }

  function switchAccount(account) {
    const saved = load() || (mayResume && stored());
    if (saved && !belongs(saved, account)) clear();
  }

  return { read, write, advance, discardOther, switchAccount, clear };
}
