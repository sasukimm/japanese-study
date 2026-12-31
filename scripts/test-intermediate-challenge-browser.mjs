import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { intermediateChallenges } from '../src/intermediate-challenge-content.mjs';
import { intermediateChallengeKey, newChallengeRound, readIntermediateChallenge, saveIntermediateChallenge,
  validIntermediateChallenge } from '../src/intermediate-challenge-store.mjs';
import { listeningReplayRanges } from '../src/listening-replay-ranges.mjs';
import { applyStudyRestore, exportStudyBackup, previewStudyRestore } from '../src/study-backup.mjs';
import { createLocalServer } from './serve-local.mjs';

function memory() {
  const data = new Map();
  return { get length() { return data.size; }, key:index => [...data.keys()][index] ?? null,
    getItem:key => data.get(key) ?? null, setItem:(key,value) => data.set(key,value), removeItem:key => data.delete(key) };
}
const device = memory();
const empty = readIntermediateChallenge(device, 'account-one');
const round = newChallengeRound('schedule', () => .25);
const writing = { ...empty, round };
assert.equal(await saveIntermediateChallenge(() => device, 'account-one', empty, writing, () => false), false);
assert.equal(await saveIntermediateChallenge(() => device, 'account-one', empty, writing, () => true), true);
assert.equal(await saveIntermediateChallenge(() => device, 'account-one', empty, writing, () => true), false);
assert.deepEqual(readIntermediateChallenge(device, 'account-two'), empty);
const file = exportStudyBackup(device, 'account-one');
const copy = memory();
assert.equal(await applyStudyRestore(copy, previewStudyRestore(copy, 'account-one', file), () => 'account-one'), true);
assert.deepEqual(readIntermediateChallenge(copy, 'account-one'), writing);
const invalid = JSON.parse(file);
invalid.records.intermediateChallenge.round.speakingDraft = 'Do not restore drafts';
assert.throws(() => previewStudyRestore(copy, 'account-one', JSON.stringify(invalid)), {code:'data'});
assert.throws(() => previewStudyRestore(copy, 'account-two', file), {code:'scope'});
const assessed = { ...newChallengeRound('route'), listen:0, read:1, rubric:true, checked:[true,false,false], languageAssessments:[true,null] };
assert.equal(validIntermediateChallenge({ ...empty, round:assessed }),true);
assert.equal(validIntermediateChallenge({ ...empty, round:{ ...assessed,languageAssessments:['met',null] } }),false);
assert.equal(validIntermediateChallenge({ ...empty, round:{ ...assessed,languageAssessments:[true] } }),false);
assert.equal(validIntermediateChallenge({ ...empty, round:{ ...assessed,checked:null } }),false);

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const privateRoot = process.env.JP_STUDY_PRIVATE_TEST_ROOT || (process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA,'JapaneseStudy','private'));
const server = await createLocalServer({ privateRoot, dialogueRoot:process.env.JP_STUDY_DIALOGUE_ROOT, port:0 });
const base = `http://127.0.0.1:${server.address().port}/`;
const route = `${base}#/courses?challenge=intermediate`;
const legacy = 'jp-study-listening-answers-v1:y4-intermediate-1-l05';
const lesson = `${base}#/lesson/y4-intermediate-1-l05/listening?mode=activities`;
const browser = await chromium.launch({headless:true, ...(process.env.PLAYWRIGHT_CHANNEL ? {channel:process.env.PLAYWRIGHT_CHANNEL} : {})});
const context = await browser.newContext({viewport:{width:320,height:740},serviceWorkers:'block'});
const errors = [];
await context.route('https://**/*', response => response.abort());
const catalog = await (await fetch(`${base}__local/catalog.json`)).json();
// A seekable silent browser fixture verifies playback without copying or requesting private audio.
const silence = Buffer.alloc(44 + 2_880_000);
silence.write('RIFF'); silence.writeUInt32LE(silence.length - 8, 4); silence.write('WAVEfmt ',8);
silence.writeUInt32LE(16,16); silence.writeUInt16LE(1,20); silence.writeUInt16LE(1,22);
silence.writeUInt32LE(8000,24); silence.writeUInt32LE(16000,28); silence.writeUInt16LE(2,32); silence.writeUInt16LE(16,34);
silence.write('data',36); silence.writeUInt32LE(silence.length - 44,40);
const ranges = {};
const assets = {};
const page = await context.newPage();
page.setDefaultTimeout(15000);
page.on('pageerror', error => errors.push(error.message));
const root = page.locator('[data-intermediate-challenge]');
const action = name => root.locator(`[data-challenge-action="${name}"]`);

try {
  for (const [id,item] of Object.entries(intermediateChallenges)) {
    const packet = await fetch(`${base}__local/dialogue/${item.lesson}.json`);
    assert.equal(packet.status,200,`authorised local script required for ${item.lesson}`);
    const data = await packet.json();
    const question = data.part2.sections.flatMap(section => section.questions).find(question => question.id === item.sourceQuestion);
    const [clip] = listeningReplayRanges(item.lesson,data,question);
    assert.ok(clip);
    const lines = data.scenes.flatMap(scene => scene.lines).filter(line => line.start >= clip.start && line.end <= clip.end);
    const required = id === 'route' ? ['l05-d07','l05-d11','l05-d15'] : ['l06-d14','l06-d15','l06-d16'];
    assert.ok(required.every(lineId => lines.some(line => line.id === lineId)), `${id} segment covers all requested facts`);
    ranges[id] = clip;
    assets[id] = `${base}__local/asset/${encodeURIComponent(catalog.lessons[item.lesson].dialogueAudioId)}`;
    await context.route(assets[id], request => request.fulfill({contentType:'audio/wav',body:silence}));
  }
  await page.goto(`${base}#/courses`);
  const link = page.locator('#courses-view a[href="#/courses?challenge=intermediate"]').first();
  await link.press('Enter');
  await page.waitForURL(route);
  await page.evaluate(key => localStorage.setItem(key, '{"q1":2}'),legacy);
  await action('start').press('Enter');
  await action('play').waitFor();
  assert.equal(await action('listen').count(),0);
  assert.equal(await root.locator('blockquote, [data-challenge-rubric]').count(),0);

  for (const [id, item] of Object.entries(intermediateChallenges)) {
    const getRecord = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)),intermediateChallengeKey(null));
    const stored = (await getRecord()).round;
    assert.equal(stored.id,id);
    await page.reload();
    await root.locator('[data-challenge-action="play"]:enabled').press('Enter');
    await page.waitForFunction(start => {
      const audio = document.querySelector('[data-challenge-audio-node] audio');
      return audio && !audio.paused && !audio.seeking && audio.currentTime >= start;
    },ranges[id].start);
    assert.equal(await root.getByRole('progressbar',{name:'片段播放進度'}).isVisible(),true);
    assert.equal(await action('listen').count(),0);
    await root.locator('audio').evaluate((audio, end) => { audio.currentTime = end - .1; },ranges[id].end);
    await action('listen').first().waitFor();
    assert.deepEqual(await action('listen').evaluateAll(buttons => buttons.map(button => Number(button.dataset.choice))),stored.listenOrder);
    await action('listen').filter({hasText:item.listening.choices[item.listening.answer]}).press('Enter');
    await root.getByText(item.reading.title,{exact:true}).waitFor();
    assert.equal(await root.getByText('原聲聆聽 · 已作答',{exact:true}).isVisible(),true);
    assert.equal(await root.getByText(item.listening.reason,{exact:true}).count(),0);
    await page.reload();
    await action('read').first().waitFor();
    assert.deepEqual(await action('read').evaluateAll(buttons => buttons.map(button => Number(button.dataset.choice))),stored.readOrder);
    const readingAnswer = id === 'route' ? (item.reading.answer + 1) % item.reading.choices.length : item.reading.answer;
    await action('read').filter({hasText:item.reading.choices[readingAnswer]}).press('Enter');
    await root.getByText(item.speaking.cue,{exact:true}).waitFor();
    assert.equal(await root.getByText('閱讀推論 · 已作答',{exact:true}).isVisible(),true);
    assert.equal(await root.getByText(item.speaking.model,{exact:true}).count(),0);
    assert.equal(await root.locator('[data-challenge-goal]').count(),0);
    assert.equal(await root.locator('[data-challenge-language]').count(),0);
    assert.equal(await root.getByText(item.speaking.roleShift.model,{exact:true}).count(),0);
    await action('reveal').press('Enter');
    await root.getByText(item.speaking.model,{exact:true}).waitFor();
    await page.reload();
    await root.locator('[data-challenge-goal]').first().check();
    const language = root.locator('[data-challenge-language]');
    assert.equal(await root.locator('[data-challenge-goal]').count(),3);
    assert.equal(await language.count(),item.speaking.languageChecks.length);
    await language.first().selectOption('met');
    await root.getByText('換個對象再說一次',{exact:true}).click();
    assert.equal(await root.getByText(item.speaking.roleShift.model,{exact:true}).count(),0);
    await action('role-model').press('Enter');
    assert.equal(await root.getByText(item.speaking.roleShift.model,{exact:true}).isVisible(),true);
    assert.equal(await root.locator('[data-challenge-goal]').first().isChecked(),true);
    assert.equal(await language.first().inputValue(),'met');
    await action('finish').press('Enter');
    await root.getByRole('heading',{name:/綜合挑戰結果/u}).waitFor();
    assert.equal(await root.getByRole('heading',{name:'聆聽 · 答對'}).isVisible(),true);
    assert.equal(await root.getByRole('heading',{name:id === 'route' ? '閱讀推論 · 待重練' : '閱讀推論 · 答對'}).isVisible(),true);
    assert.equal(await root.getByRole('heading',{name:'口說 · 自評達到 1／3 項'}).isVisible(),true);
    assert.equal(await root.getByText('情境口說 · 已自評',{exact:true}).isVisible(),true);
    assert.deepEqual((await getRecord()).round.languageAssessments,[true,null]);
    for (const width of [320,390,768]) {
      await page.setViewportSize({width,height:740});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    await page.reload();
    await root.getByRole('heading',{name:/綜合挑戰結果/u}).waitFor();
    await root.getByText('日語表達自評',{exact:true}).click();
    assert.equal(await root.getByText(`做到 · ${item.speaking.languageChecks[0][0]}`,{exact:true}).isVisible(),true);
    assert.equal(await root.getByText(`未自評 · ${item.speaking.languageChecks[1][0]}`,{exact:true}).isVisible(),true);
    assert.equal(await root.getByText(item.speaking.roleShift.model,{exact:true}).count(),0);
    await action('next').press('Enter');
    await action('play').waitFor();
  }
  assert.equal(await page.evaluate(key => localStorage.getItem(key),legacy),'{"q1":2}');

  const unavailable = await browser.newContext({ serviceWorkers:'block' });
  await unavailable.route('https://**/*', interception => interception.abort());
  await unavailable.route('**/__local/asset/*', interception => interception.abort());
  await unavailable.route('**/__local/dialogue/*', interception => interception.abort());
  const offline = await unavailable.newPage();
  await offline.goto(route);
  await offline.getByRole('button',{name:'開始挑戰'}).press('Enter');
  await offline.getByText('原聲暫時未能載入。可以略過聆聽，再做其餘兩部分。').waitFor();
  assert.equal(await offline.locator('[data-challenge-action="listen"]').count(),0);
  await offline.getByRole('button',{name:'略過聆聽'}).press('Enter');
  await offline.locator('[data-challenge-action="read"]').first().press('Enter');
  await offline.getByRole('button',{name:'我已說完，查看核對要點'}).press('Enter');
  await offline.getByRole('button',{name:'儲存自評並查看結果'}).press('Enter');
  await offline.getByRole('heading',{name:'聆聽 · 略過，未評估'}).waitFor();
  assert.equal(await offline.getByText(intermediateChallenges.route.listening.reason,{exact:true}).count(),0);
  await page.goto(lesson);
  await page.locator('[data-listen-pane="activities"] .jpy5-question-card').first().waitFor();
  assert.deepEqual(errors,[]);
  console.log('Intermediate challenge passed both variants, scoped resume/backup, source playback, hint-free production, and unavailable audio fallback.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
