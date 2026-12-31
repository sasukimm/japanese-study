// Reviewed evidence boundaries refer to the existing line IDs on each original track.
// No times or dialogue are copied into these mappings.
const tracks = {
  'y3-intermediate-1-l01': ['MP3 1', { q2:[['l01-09', 'l01-13']] }],
  'y3-intermediate-1-l02': ['MP3 5', { q1:[['l02-08', 'l02-10']], q2:[['l02-12', 'l02-14']] }],
  'y3-intermediate-1-l03': ['MP3 10', { q2:[['l03-09', 'l03-14']] }],
  'y3-intermediate-1-l04': ['MP3 14', { q1:[['l04-03', 'l04-05']], q2:[['l04-05', 'l04-06']] }],
  'y4-intermediate-1-l05': ['MP3 18', {
    q1:[['l05-d01', 'l05-d03']], q2:[['l05-d07', 'l05-d15']], q3:[['l05-d01']],
    q4:[['l05-d06']], q5:[['l05-d07', 'l05-d14']]
  }],
  'y4-intermediate-1-l06': ['MP3 23', {
    'l06-q1':[['l06-d03', 'l06-d05'], ['l06-d11']], 'l06-q2':[['l06-d11', 'l06-d12']],
    'l06-q3':[['l06-d13', 'l06-d16']], 'l06-q4':[['l06-d01', 'l06-d02']],
    'l06-q5':[['l06-d11']], 'l06-q6':[['l06-d13']]
  }],
  'y4-intermediate-1-l07': ['MP3 27', {
    'l07-q1':[['l07-d03', 'l07-d07']], 'l07-q2':[['l07-d11', 'l07-d16']],
    'l07-q3':[['l07-d04'], ['l07-d08']], 'l07-q4':[['l07-d16', 'l07-d18']]
  }],
  'y4-intermediate-1-l08': ['MP3 31', {
    'l08-q1':[['l08-d01']], 'l08-q2':[['l08-d05', 'l08-d12']], 'l08-q3':[['l08-d01']], 'l08-q4':[['l08-d10', 'l08-d12']]
  }],
  'y4-intermediate-1-l09': ['MP3 35', {
    'l09-q1':[['l09-d11', 'l09-d13']], 'l09-q2':[['l09-d11', 'l09-d16']], 'l09-q3':[['l09-d04']],
    'l09-q4':[['l09-d08']], 'l09-q5':[['l09-d12', 'l09-d13']]
  }],
  'y4-intermediate-1-l10': ['MP3 39', {
    'l10-q1':[['l10-d07', 'l10-d12']], 'l10-q2':[['l10-d13']], 'l10-q3':[['l10-d07', 'l10-d08']],
    'l10-q4':[['l10-d11', 'l10-d12']], 'l10-q5':[['l10-d15', 'l10-d16']]
  }],
  'y4-intermediate-1-l11': ['MP3 44', {
    'l11-q1':[['l11-d04', 'l11-d06']], 'l11-q2':[['l11-d07', 'l11-d12']],
    'l11-q3':[['l11-d03']], 'l11-q4':[['l11-d04', 'l11-d06'], ['l11-d10', 'l11-d12']]
  }],
  'y4-intermediate-1-l12': ['MP3 49', {
    'l12-q1':[['l12-d05']], 'l12-q2':[['l12-d12', 'l12-d16']],
    'l12-q3':[['l12-d05', 'l12-d06']], 'l12-q4':[['l12-d08', 'l12-d10'], ['l12-d18']]
  }]
};

export function listeningReplayRanges(key, data, question) {
  const track = Object.hasOwn(tracks, key) && tracks[key];
  if (!track || data?.trackLabel !== track[0] || !Array.isArray(data.scenes) || !question) return [];
  const reviewed = track[1];
  const references = Object.hasOwn(reviewed, question.id) ? reviewed[question.id]
    : typeof question.lineId === 'string' ? [[question.lineId]] : [];
  const ranges = [];
  for (const [first, last = first] of references) {
    const scene = data.scenes.find(scene => scene.lines.some(line => line.id === first));
    if (!scene) return [];
    const from = scene.lines.findIndex(line => line.id === first);
    const to = scene.lines.findIndex(line => line.id === last);
    if (to < from) return [];
    const start = scene.lines[from].start;
    const end = scene.lines[to].end;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end - start < 1
      || (Number.isFinite(data.duration) && end > data.duration)) return [];
    ranges.push({ start, end });
  }
  return ranges;
}
