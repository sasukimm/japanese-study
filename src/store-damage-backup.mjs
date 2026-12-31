export function preserveDamagedStorage(storage, key, raw) {
  const backupKey = `jp-study-damaged-v1:${encodeURIComponent(key)}`;
  const previous = storage.getItem(backupKey) ?? null;
  let parsed;
  try { parsed = JSON.parse(previous); } catch { /* Retain an older raw backup as-is. */ }
  const copies = Array.isArray(parsed) && parsed.every(value => typeof value === 'string')
    ? parsed : previous === null ? [] : [previous];
  if (!copies.includes(raw)) storage.setItem(backupKey, JSON.stringify([...copies, raw]));
}
