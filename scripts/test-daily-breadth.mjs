import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildCatalog } from '../src/course-catalog.mjs';
import { buildDailyMaterials, dailyModes } from '../src/daily-material.mjs';
import { addStudyDays, changeDailyQueue, currentTurn, dailyBacklogLimit, dailyCandidates, dailySkill, gradeDaily, normaliseDaily, planDaily, weeklyDailyActivity } from '../src/daily-plan.mjs';

const boot = JSON.parse(await readFile(new URL('../data/course-boot.json', import.meta.url)));
const items = boot.manifest.lessons.flatMap(lesson => ['grammar', 'vocabulary'].flatMap(type =>
  boot.groups[lesson[type]].map(item => ({ ...item, type }))));
const materials = buildDailyMaterials(buildCatalog(boot.manifest, items), items, path => boot.groups[path]);
const triples = new Set([...materials.values()].filter(material => material.type === 'vocabulary' && dailyModes(material).length === 3)
  .map(material => material.id));
const firstDay = '2026-12-31';
const epoch = Date.parse('2026-12-31T09:00:00+08:00');

function simulate(seed, recall, strategy = 'breadth', { request = false, chronic = null } = {}) {
  let randomState = seed;
  const random = () => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return randomState / 2 ** 32;
  };
  const state = normaliseDaily({ version: 1, strategy }, materials);
  let peak = 0;
  let maxGap = 0;
  let gap = 0;
  let recentDue = 0;
  let maxWeakWait = 0;
  let scheduled;
  let requestWait;
  let previousChronic;
  let chronicGap = 0;
  let chronicDelay = 0;
  let intermediateIntroductions = 0;
  let foundationIntroductions = 0;
  if (chronic) {
    state.session = { id: 500, kind: 'focus', day: firstDay, strategy,
      turns: [{ id: chronic, mode: 'reading', retry: false, reveal: 'blank' }] };
    gradeDaily(state, 'again', firstDay, epoch, materials.get(chronic));
    previousChronic = 0;
  }
  for (let index = 0; index < 365; index++) {
    const day = addStudyDays(firstDay, index);
    const candidate = dailyCandidates(materials, state, day);
    peak = Math.max(peak, candidate.due.length);
    recentDue = candidate.due.length;
    for (const row of candidate.due) if (row.weak) {
      maxWeakWait = Math.max(maxWeakWait, (Date.parse(day) - Date.parse(row.dueDay)) / 86_400_000);
    }
    const turns = planDaily({ materials, state, day, candidates: candidate });
    const dueById = new Map(candidate.due.map(row => [row.material.id, row]));
    for (const turn of turns) {
      const due = dueById.get(turn.id);
      if (!due) continue;
      assert.equal(turn.mode, due.mode, `a planned turn must preserve its due skill (${turn.id}, ${day})`);
      if (due.material.counters && turn.mode === 'reading') {
        assert.equal(turn.variant || 0, due.variant || 0, `a planned counter must preserve the due quantity (${turn.id}, ${day})`);
      }
    }
    const fresh = turns.filter(turn => !state.cards[turn.id]).length;
    if (strategy === 'intermediate') for (const turn of turns.filter(turn => !state.cards[turn.id])) {
      if (materials.get(turn.id).book === '中級 I') {
        assert(['apply', 'produce'].includes(turn.mode));
        intermediateIntroductions++;
      } else {
        foundationIntroductions++;
      }
    }
    if (candidate.due.length >= dailyBacklogLimit) {
      const week = weeklyDailyActivity(state, day);
      const reserve = strategy !== 'balanced' && week.fresh + week.seenQueued < 2 ? 1 : 0;
      assert(fresh <= reserve);
      if (!request) assert.equal(fresh, reserve);
    }
    if (scheduled && requestWait === undefined && turns.some(turn => turn.id === scheduled)) requestWait = index - 100;
    if (chronic && turns.some(turn => turn.id === chronic && turn.mode === 'reading')) {
      chronicGap = Math.max(chronicGap, index - previousChronic);
      previousChronic = index;
    }
    gap = fresh ? 0 : gap + 1;
    maxGap = Math.max(maxGap, gap);
    state.session = { id: index, day, kind: 'core', strategy, turns };
    while (currentTurn(state.session)) {
      const turn = currentTurn(state.session);
      turn.reveal = 'blank';
      gradeDaily(state, random() < recall && turn.id !== chronic ? 'remembered' : 'again', day, epoch + index * 86_400_000, materials.get(turn.id));
    }
    if (chronic) {
      const skill = dailySkill(state, chronic, 'reading');
      chronicDelay = Math.max(chronicDelay, (Date.parse(skill.due) - Date.parse(skill.lastDay)) / 86_400_000);
    }
    if (request && index === 100) {
      scheduled = [...materials.values()].find(material => material.type === 'grammar' && !state.cards[material.id]).id;
      changeDailyQueue(state, scheduled, day, true);
    }
  }
  const seenTriples = Object.keys(state.cards).filter(id => triples.has(id));
  const readTriples = seenTriples.filter(id => Object.values(state.cards[id].skills).some(skill => skill.mode === 'reading')).length;
  return {
    items: Object.keys(state.cards).length,
    lessons: new Set(Object.values(state.activity).flatMap(row => row.lessons)).size,
    readTriples, triples: seenTriples.length, peak, recentDue, maxGap, maxWeakWait,
    ...(request ? { requestWait } : {}), ...(chronic ? { chronicGap, chronicDelay } : {}),
    ...(strategy === 'intermediate' ? { intermediateIntroductions, foundationIntroductions } : {})
  };
}

const recall = Array.from({ length: 10 }, (_, index) => simulate(index + 1, .75, 'breadth', { request: true }));
const missed = simulate(1, 0);
const balanced = simulate(1, .75, 'balanced');
const isolated = simulate(1, .75, 'breadth', { chronic: 'y2-l21-v001' });
const intermediate = simulate(1, .75, 'intermediate');
console.log('75% recall, 10 breadth seeds:', JSON.stringify(recall));
console.log('All misses, breadth:', JSON.stringify(missed));
console.log('75% recall, balanced:', JSON.stringify(balanced));
console.log('75% recall with one chronically missed reading:', JSON.stringify(isolated));
console.log('75% recall, intermediate:', JSON.stringify(intermediate));
for (const sample of recall) {
  assert(sample.items >= 140, JSON.stringify(sample));
  assert.equal(sample.lessons, 62);
  assert(sample.readTriples / sample.triples >= .40, JSON.stringify(sample));
  assert(sample.maxGap <= 6, JSON.stringify(sample));
  assert(sample.peak < 50, JSON.stringify(sample));
  assert(sample.maxWeakWait < 25, JSON.stringify(sample));
  assert(sample.requestWait >= 1 && sample.requestWait <= 7, JSON.stringify(sample));
}
assert.equal(missed.lessons, 62);
assert(missed.peak < 80 && missed.recentDue < 65, JSON.stringify(missed));
assert(missed.maxGap <= 6, JSON.stringify(missed));
assert(missed.maxWeakWait < 25, JSON.stringify(missed));
assert(isolated.chronicDelay <= 7 && isolated.chronicGap <= 7, JSON.stringify(isolated));
assert(intermediate.intermediateIntroductions > intermediate.foundationIntroductions && intermediate.foundationIntroductions >= 30);
assert(intermediate.maxGap <= 6 && intermediate.peak < 50 && intermediate.maxWeakWait < 25, JSON.stringify(intermediate));
