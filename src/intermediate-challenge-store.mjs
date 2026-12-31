import { challengeTransfers, intermediateChallenges } from './intermediate-challenge-content.mjs';
import { addStudyDays, studyDay } from './daily-plan.mjs';

export const intermediateChallengeKey = account => `jp-study-intermediate-challenge-v1:${account == null ? 'guest' : `account:${encodeURIComponent(account)}`}`;
const object = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const known = id => Object.hasOwn(intermediateChallenges, id);
const exact = (value, keys) => object(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value,key));
const choice = (value, count) => Number.isInteger(value) && value >= 0 && value < count;
const order = (value,count) => Array.isArray(value) && value.length === count && new Set(value).size === count
  && value.every(index => choice(index,count));
const validRound = round => {
  const hasLanguage = object(round) && Object.hasOwn(round,'languageAssessments');
  const fields = ['id','listen','read','rubric','checked','listenOrder','readOrder'];
  if (hasLanguage) fields.push('languageAssessments');
  if (!exact(round,fields) || !known(round.id) || typeof round.rubric !== 'boolean') return false;
  const data = intermediateChallenges[round.id];
  const listen = round.listen === 'skipped' || choice(round.listen, data.listening.choices.length);
  const read = choice(round.read, data.reading.choices.length);
  return order(round.listenOrder, data.listening.choices.length) && order(round.readOrder, data.reading.choices.length)
    && (listen || round.listen === null) && (read || round.read === null) && (!read || listen)
    && (!hasLanguage || round.checked !== null && Array.isArray(round.languageAssessments)
      && round.languageAssessments.length === data.speaking.languageChecks.length
      && round.languageAssessments.some(value => value !== null)
      && round.languageAssessments.every(value => value === null || typeof value === 'boolean'))
    && (!round.rubric || read) && (round.checked === null || round.rubric && Array.isArray(round.checked)
      && round.checked.length === data.speaking.checks.length && round.checked.every(value => typeof value === 'boolean'));
};
const complete = round => round.checked !== null;
const stamp = value => Number.isSafeInteger(value) && value >= 0 && value <= Date.UTC(9998,11,31);
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && addStudyDays(value,0) === value;
const followupKey = (id, skill) => `${id}-${skill}`;
const skills = ['listening','reading','speaking'];
const followupIds = Object.keys(intermediateChallenges).flatMap(id => skills.slice(1).map(skill => followupKey(id,skill)));
const partsFor = key => followupIds.includes(key) ? key.split('-') : [];
const reviewFields = ['listeningReview','readingReview','speakingReview'];
const validGoals = (goals,count) => Array.isArray(goals) && goals.length > 0 && new Set(goals).size === goals.length
  && goals.every(goal => choice(goal,count));

function validReview(id, skill, review) {
  if (!object(review) || !stamp(review.at)) return false;
  if (skill === 'listeningReview') return exact(review,['answer','at']) && choice(review.answer,intermediateChallenges[id].listening.choices.length);
  if (!choice(review.variant,challengeTransfers[id].length)) return false;
  if (skill === 'readingReview') return exact(review,['answer','variant','at']) && choice(review.answer,challengeTransfers[id][review.variant].choices.length);
  return exact(review,['goals','checked','variant','at']) && validGoals(review.goals,intermediateChallenges[id].speaking.checks.length)
    && Array.isArray(review.checked) && review.checked.length === review.goals.length && review.checked.every(checked => typeof checked === 'boolean');
}

function validHistory(id, row) {
  if (!object(row) || !known(id)) return false;
  const reviews = reviewFields.filter(field => Object.hasOwn(row,field));
  return exact(row,['round','at',...reviews]) && validRound(row.round) && row.round.id === id
    && complete(row.round) && stamp(row.at) && reviews.every(field => validReview(id,field,row[field]));
}

function validFollowup(id, entry) {
  const [scene,skill] = partsFor(id);
  if (!scene) return false;
  const speaking = skill === 'speaking';
  return exact(entry, speaking ? ['due','variant','missed'] : ['due','variant']) && validDay(entry.due)
    && choice(entry.variant, challengeTransfers[scene].length) && (!speaking || validGoals(entry.missed,intermediateChallenges[scene].speaking.checks.length));
}

export function validIntermediateChallenge(value) {
  if (!object(value)) return false;
  const activity = Object.hasOwn(value, 'activity');
  const followups = Object.hasOwn(value, 'followups');
  const attempts = Object.hasOwn(value, 'followupActivity');
  const fields = ['version','round','history',...(activity ? ['activity'] : []),...(followups ? ['followups'] : []),...(attempts ? ['followupActivity'] : [])];
  return exact(value,fields) && value.version === 1 && object(value.history)
    && (validRound(value.round) || value.round === null && Object.keys(value.history).length === 0)
    && Object.entries(value.history).every(([id,row]) => validHistory(id,row))
    && (!activity || object(value.activity) && Object.keys(value.activity).length <= 180
      && Object.entries(value.activity).every(([day,count]) => validDay(day) && Number.isSafeInteger(count) && count > 0))
    && (!followups || object(value.followups) && Object.entries(value.followups).every(([id,entry]) =>
      validFollowup(id,entry) && Object.hasOwn(value.history,partsFor(id)[0])))
    && (!attempts || object(value.followupActivity) && Object.keys(value.followupActivity).length <= 180
      && Object.entries(value.followupActivity).every(([day,row]) => validDay(day) && object(row) && Object.entries(row).every(([skill,counts]) =>
        skills.includes(skill) && Array.isArray(counts) && counts.length === 2 && counts.every(Number.isSafeInteger)
        && counts[0] > 0 && counts[1] >= 0 && counts[1] <= counts[0])));
}

function shuffleChoices(values, random) {
  const order = values.map((_, index) => index);
  for (let index = order.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [order[index], order[other]] = [order[other], order[index]];
  }
  return order;
}

export function newChallengeRound(id, random = Math.random) {
  const data = intermediateChallenges[id];
  return { id, listen:null, read:null, rubric:false, checked:null,
    listenOrder:shuffleChoices(data.listening.choices, random), readOrder:shuffleChoices(data.reading.choices, random) };
}
const empty = () => ({ version:1, round:null, history:{}, activity:{}, followups:{}, followupActivity:{} });

function datedRecord(records, day, value) {
  const recent = Object.entries(records).filter(([date]) => date !== day)
    .sort(([a],[b]) => b.localeCompare(a)).slice(0,179);
  return Object.fromEntries([[day,value], ...recent]);
}

function recordFollowup(state, day, skill, correct) {
  const row = state.followupActivity[day] || {};
  const [attempted,completed] = row[skill] || [0,0];
  state.followupActivity = datedRecord(state.followupActivity, day, { ...row,
    [skill]:[attempted + 1,completed + (correct ? 1 : 0)] });
}

function pickTransfer(scene, ...excluded) {
  return challengeTransfers[scene].findIndex((_,index) => !excluded.includes(index));
}

function scheduleTransfers(followups, round, day, previous = {}) {
  const data = intermediateChallenges[round.id];
  const due = addStudyDays(day,1);
  const missed = round.checked.flatMap((checked,index) => checked ? [] : [index]);
  const read = followupKey(round.id,'reading');
  const speak = followupKey(round.id,'speaking');
  if (round.read !== data.reading.answer) followups[read] ??= {
    due, variant:pickTransfer(round.id,followups[speak]?.variant,previous.readingReview?.variant) };
  if (missed.length) {
    const pending = followups[speak];
    followups[speak] = pending ? { ...pending, missed:[...new Set([...pending.missed,...missed])].sort() }
      : { due, variant:pickTransfer(round.id,followups[read]?.variant,previous.speakingReview?.variant), missed };
  }
}

function legacyProgress(history) {
  const state = { activity:{}, followups:{}, followupActivity:{} };
  for (const {round,at,listeningReview} of Object.values(history)) {
    const day = studyDay(at);
    state.activity[day] = (state.activity[day] || 0) + 1;
    scheduleTransfers(state.followups, round, day);
    if (listeningReview) recordFollowup(state, studyDay(listeningReview.at), 'listening',
      listeningReview.answer === intermediateChallenges[round.id].listening.answer);
  }
  return state;
}

export function readIntermediateChallenge(storage, account) {
  const raw = storage.getItem(intermediateChallengeKey(account));
  if (raw === null) return empty();
  const state = JSON.parse(raw);
  if (!validIntermediateChallenge(state)) throw new Error('Invalid intermediate challenge record');
  return ['activity','followups','followupActivity'].every(key => Object.hasOwn(state,key)) ? state : { ...legacyProgress(state.history), ...state };
}

export function completeIntermediateChallenge(state, checked, at = Date.now()) {
  if (!state.round || complete(state.round)) return false;
  state.round.checked = checked;
  const previous = state.history[state.round.id];
  state.history[state.round.id] = { ...previous, round:state.round, at };
  const day = studyDay(at);
  state.activity = datedRecord(state.activity,day,(state.activity[day] || 0) + 1);
  scheduleTransfers(state.followups,state.round,day,previous);
  return true;
}

const href = '#/courses?challenge=intermediate';
const result = (answer,correct) => answer === 'skipped' ? 'skipped' : answer === correct ? 'correct' : 'wrong';

export const currentListeningReview = row => row?.listeningReview?.at >= row?.at ? row.listeningReview : null;

function lastResults(state) {
  return Object.entries(state.history).sort(([,a],[,b]) => b.at - a.at);
}

export function challengeFollowup(state, id) {
  if (Object.hasOwn(state.followups,id)) {
    const [scene,skill] = partsFor(id);
    const pending = state.followups[id];
    const transfer = challengeTransfers[scene][pending.variant];
    return { id, scene, skill, reason:skill === 'reading' ? 'inference' : 'speaking-goals', title:transfer.title,
      dueDay:pending.due, href:`${href}&followup=${id}`, transfer, missed:pending.missed };
  }
  const listening = Object.keys(intermediateChallenges).find(scene => followupKey(scene,'listening') === id);
  const row = listening && state.history[listening];
  if (!row) return null;
  const data = intermediateChallenges[listening];
  const status = result(row.round.listen,data.listening.answer);
  if (status === 'correct' || currentListeningReview(row)?.answer === data.listening.answer) return null;
  return { id, scene:listening, skill:'listening', reason:status === 'skipped' ? 'audio-skipped' : 'audio-missed',
    title:data.title, dueDay:studyDay(row.at), href:`${href}&followup=${id}` };
}

export function submitChallengeFollowup(state, id, submission, at = Date.now()) {
  const followup = challengeFollowup(state,id);
  const day = studyDay(at);
  if (!followup || followup.dueDay > day) return null;
  if (followup.skill === 'listening') {
    const data = intermediateChallenges[followup.scene];
    if (!choice(submission,data.listening.choices.length)) return null;
    state.history[followup.scene].listeningReview = { answer:submission, at };
    const correct = submission === data.listening.answer;
    recordFollowup(state,day,followup.skill,correct);
    return { correct };
  }
  const pending = state.followups[id];
  if (followup.skill === 'reading' && !choice(submission,followup.transfer.choices.length)) return null;
  if (followup.skill === 'speaking' && (!Array.isArray(submission) || submission.length !== pending.missed.length
    || submission.some(checked => typeof checked !== 'boolean'))) return null;
  const missed = followup.skill === 'speaking' ? pending.missed.filter((_,index) => !submission[index]) : [];
  const correct = followup.skill === 'reading' ? submission === followup.transfer.answer : !missed.length;
  const history = state.history[followup.scene];
  if (!history) return null;
  if (followup.skill === 'reading') history.readingReview = { answer:submission, variant:pending.variant, at };
  else history.speakingReview = { goals:pending.missed, checked:submission, variant:pending.variant, at };
  if (correct) delete state.followups[id];
  else {
    pending.due = addStudyDays(day,1);
    const other = followup.skill === 'reading' ? 'speaking' : 'reading';
    const sibling = state.followups[followupKey(followup.scene,other)];
    const next = pickTransfer(followup.scene,pending.variant,sibling?.variant);
    if (next >= 0) pending.variant = next;
    if (followup.skill === 'speaking') pending.missed = missed;
  }
  recordFollowup(state,day,followup.skill,correct);
  return { correct, nextDueDay:correct ? null : pending.due };
}

export function savedChallengeFollowup(state, id) {
  if (typeof id !== 'string') return null;
  const [scene,skill] = id.split('-');
  if (!skills.includes(skill) || id !== followupKey(scene,skill) || !known(scene)) return null;
  const data = intermediateChallenges[scene];
  const review = state.history[scene]?.[`${skill}Review`];
  if (!review) return null;
  const transfer = skill === 'listening' ? data.listening : challengeTransfers[scene][review.variant];
  const correct = skill === 'speaking' ? review.checked.every(Boolean) : review.answer === transfer.answer;
  return { followup:{ id, scene, skill, title:transfer.title || data.title, transfer },
    feedback:{ correct, day:studyDay(review.at), answer:review.answer }, review };
}

export function challengeSceneOutcome(state, id) {
  const row = state.history[id] || { round:state.round, at:0 };
  const data = intermediateChallenges[id];
  const currentListening = currentListeningReview(row);
  const recentReading = row.readingReview?.at >= row.at;
  const recentSpeaking = row.speakingReview?.at >= row.at;
  const readingPending = state.followups[followupKey(id,'reading')];
  const speakingPending = state.followups[followupKey(id,'speaking')];
  const readingCorrect = recentReading && row.readingReview.answer === challengeTransfers[id][row.readingReview.variant].answer;
  const speakingCorrect = recentSpeaking && row.speakingReview.checked.every(Boolean);
  const initially = {
    listening:row.round.listen === 'skipped' ? '略過，未評估' : row.round.listen === data.listening.answer ? '答對' : '答錯',
    reading:row.round.read === data.reading.answer ? '答對' : '答錯',
    speaking:`自評達到 ${row.round.checked.filter(Boolean).length}／${row.round.checked.length} 項`
  };
  const listening = currentListening ? (currentListening.answer === data.listening.answer ? '補聽答對' : '補聽仍未答對')
    : initially.listening === '答錯' ? '待重練' : initially.listening;
  const reading = readingCorrect && !readingPending ? '補練答對' : initially.reading === '答錯' ? '待重練'
    : readingPending ? '答對，另有補練待完成' : initially.reading;
  const speaking = recentSpeaking && speakingPending ? `尚有 ${speakingPending.missed.length} 項待補練`
    : speakingCorrect ? '補練已做到指定要點' : initially.speaking;
  return { listening, reading, speaking, initially, currentListening, readingPending, speakingPending };
}

export function readIntermediateChallengeOverview(storage, account, day = studyDay()) {
  let state;
  try { state = readIntermediateChallenge(storage, account); }
  catch { state = empty(); }
  const since = addStudyDays(day,-6);
  const lastSevenCompleted = Object.entries(state.activity).filter(([date]) => date >= since && date <= day)
    .reduce((total,[,count]) => total + count,0);
  const recentFollowupDays = Object.entries(state.followupActivity).filter(([date]) => date >= since && date <= day)
    .sort(([a],[b]) => b.localeCompare(a)).map(([day,skills]) => ({day,skills}));
  const followupsBySkill = Object.fromEntries(skills.map(skill => [skill,{attempted:0,completed:0}]));
  for (const {skills:rows} of recentFollowupDays) {
    for (const [skill,[attempted,completed]] of Object.entries(rows)) {
      followupsBySkill[skill].attempted += attempted;
      followupsBySkill[skill].completed += completed;
    }
  }
  const pending = [...followupIds,...Object.keys(intermediateChallenges).map(id => followupKey(id,'listening'))]
    .map(id => challengeFollowup(state,id)).filter(Boolean).sort((a,b) => a.dueDay.localeCompare(b.dueDay));
  const links = pending.map(({id,skill,reason,title,dueDay,href}) => ({id,skill,reason,title,dueDay,href}));
  const upcoming = links.filter(({dueDay}) => dueDay > day);
  const round = state.round;
  const latest = lastResults(state)[0];
  const active = round && !complete(round) ? { id:round.id, title:intermediateChallenges[round.id].title, href,
    stage:round.listen === null ? 'listening' : round.read === null ? 'reading' : 'speaking',
    audio:round.listen === null ? 'pending' : round.listen === 'skipped' ? 'skipped' : 'answered' } : null;
  let recent = null;
  if (latest) {
    const [id,row] = latest;
    const data = intermediateChallenges[id];
    const {listening,reading,speaking} = challengeSceneOutcome(state,id);
    recent = { id, title:data.title, day:studyDay(row.at), href:`${href}&results=${id}`,
      listening:result(row.round.listen,data.listening.answer), reading:result(row.round.read,data.reading.answer),
      speaking:{ achieved:row.round.checked.filter(Boolean).length, total:row.round.checked.length },
      makeUp:currentListeningReview(row) ? result(row.listeningReview.answer,data.listening.answer) : null,
      current:{listening,reading,speaking} };
  }
  return { todayCompleted:state.activity[day] || 0, lastSevenCompleted, active, latest:recent,
    todayFollowups:Object.values(state.followupActivity[day] || {}).reduce((total,[count]) => total + count,0),
    lastSevenFollowups:Object.values(followupsBySkill).reduce((total,{attempted}) => total + attempted,0), followupsBySkill,
    recentFollowupDays,
    due:links.filter(({dueDay}) => dueDay <= day), upcoming, nextDueDay:upcoming[0]?.dueDay ?? null,
    skippedListening:links.filter(({reason}) => reason === 'audio-skipped').length };
}

export async function saveIntermediateChallenge(storage, account, previous, next, isCurrent, locks = globalThis.navigator?.locks) {
  const key = intermediateChallengeKey(account);
  function save() {
    if (!isCurrent() || !validIntermediateChallenge(next)) return false;
    const device = storage();
    if (JSON.stringify(readIntermediateChallenge(device, account)) !== JSON.stringify(previous)) return false;
    device.setItem(key, JSON.stringify(next));
    return true;
  }
  try { return locks?.request ? await locks.request(key, save) : save(); }
  catch { return false; }
}
