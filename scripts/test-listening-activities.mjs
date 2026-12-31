import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { normaliseListening } from '../src/intermediate-listening.mjs';
import { listeningApplication } from '../src/listening-applications.mjs';
import { balancedListeningOrders, createListeningOrder } from '../src/listening-order.mjs';
import { speakingAdvice, speakingGoals } from '../src/listening-speaking-goals.mjs';
import { speakingStorageKey } from '../src/listening-speaking-store.mjs';
import { createLocalServer } from './serve-local.mjs';

const privateRoot = process.env.JP_STUDY_PRIVATE_TEST_ROOT ||
  (process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'JapaneseStudy', 'private'));
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = await createLocalServer({privateRoot, dialogueRoot:process.env.JP_STUDY_DIALOGUE_ROOT, port:0});
const base = `http://127.0.0.1:${server.address().port}`;
const keys = Array.from({length:12}, (_, offset) => `y${offset < 4 ? 3 : 4}-intermediate-1-l${String(offset + 1).padStart(2, '0')}`);
const orderKey = lesson => `jp-study-listening-option-order-v1:${lesson}`;
const answersKey = lesson => `jp-study-listening-answers-v1:${lesson}`;

function assertBalanced(questions, orders) {
  const counts = new Map();
  for (const question of questions) {
    const order = orders[question.id];
    assert.deepEqual([...order].sort(), question.options.map((_, index) => index), question.id);
    const size = order.length;
    if (!counts.has(size)) counts.set(size, Array(size).fill(0));
    counts.get(size)[order.indexOf(question.answer)] += 1;
  }
  for (const values of counts.values()) assert.ok(Math.max(...values) - Math.min(...values) <= 1, values.join(','));
}

const fixtures = new Map();
let browser;
try {
  for (const key of keys) {
    const response = await fetch(`${base}/__local/dialogue/${key}.json`);
    assert.equal(response.status, 200, `Missing authorised local listening fixture: ${key}`);
    const raw = await response.json();
    const snapshot = JSON.stringify(raw);
    const data = normaliseListening(raw);
    const questions = data.part2.sections.flatMap(section => section.questions);
    const application = listeningApplication(key, data);
    assert.equal(Boolean(application), key.startsWith('y4'));
    if (application) {
      assert.ok(application.evidence.every(id => data.scenes.some(scene => scene.lines.some(line => line.id === id))));
      assert.ok(application.turns.length === 2 && application.retell.length === 2 && application.rubric.length >= 3);
      const goals = speakingGoals(key);
      assert.deepEqual([...new Set(goals.map(goal => goal.stage))], [0, 1, 2]);
      assert.equal(goals.length, new Set(goals.map(goal => goal.id)).size);
      assert.ok(goals.every(goal => data.scenes.some(scene => scene.lines.some(line => line.id === goal.evidence))), key);
      assert.equal(speakingAdvice(key, [...application.turns.map(turn => turn[2]), application.retell[1]]).size, 0, key);
      if (key === 'y4-intermediate-1-l12') {
        assert.match(application.rubric[1], /九點半前.*你提出.*九點是其中一個選擇/u);
        assert.match(application.rubric[2], /例如改在翌晨/u);
        assert.match(application.rubric[3], /按你提出的方案.*最遲完成時間和加班日的安排/u);
        assert.match(application.turns[1][2], /九時までに.*翌朝/u);
        assert.match(application.retell[1], /九時までに.*翌朝/u);
      }
    }
    const shapes = new Set();
    for (let round = 0; round < 30; round++) {
      let seed = round + 152;
      const random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 0x100000000);
      const orders = balancedListeningOrders(questions, random);
      assertBalanced(questions, orders);
      shapes.add(JSON.stringify(orders));
    }
    assert.ok(shapes.size > 8, `fresh draws vary for ${key}`);
    assert.equal(JSON.stringify(raw), snapshot, 'raw questions, evidence and order stay intact');
    fixtures.set(key, {questions, application});
  }

  const synthetic = [2, 3, 4, 2, 3, 4, 3].map((count, index) => ({
    id:`mixed-${index}`, answer:index % count, options:Array.from({length:count}, (_, position) => `${index}-${position}`)
  }));
  assertBalanced(synthetic, balancedListeningOrders(synthetic));
  const storage = new Map();
  const config = {storage:() => ({getItem:key => storage.get(key), setItem:(key,value) => storage.set(key,value)})};
  const partial = new Map([[synthetic[1].id, 1]]);
  const legacy = createListeningOrder('mixed', config);
  legacy.load(synthetic, partial);
  assert.deepEqual(legacy.choices(synthetic[1]).map(option => option.index), [0,1,2]);
  assert.equal(storage.size, 0, 'legacy in-progress cards retain source order');
  legacy.reset(synthetic);
  const reopened = createListeningOrder('mixed', config);
  reopened.load(synthetic, partial);
  assert.deepEqual(reopened.choices(synthetic[1]), legacy.choices(synthetic[1]));

  const directionLesson = 'y4-intermediate-1-l05';
  assert.deepEqual([...speakingAdvice(directionLesson, ['駅どこ？', '橋を渡って右、郵便局の角を左です。']).keys()],
    ['destination', 'stranger', 'turns']);
  assert.deepEqual([...speakingAdvice(directionLesson, ['', '橋を右、郵便局を左ですね', '橋を右に曲がって、郵便局を左です。']).keys()],
    ['turns', 'retell']);
  for (const valid of ['橋を左、郵便局を右ですね。', '橋を右に見ながら進みます。郵便局は左手にあります。',
    '橋を右に曲がらず、郵便局を右に曲がってください。', '橋の右に広場があって、郵便局の左に看板があります。',
    '「橋を右、郵便局を左」と言われたけれど、橋を左、郵便局を右ですね。', '橋を右、郵便局を左と思ったけど、逆ですね。']) {
    assert.equal(speakingAdvice(directionLesson, ['', valid, valid]).size, 0, valid);
  }
  assert.equal(speakingAdvice(directionLesson, ['図書館までの道を教えていただけますか。', '橋の先は左で、郵便局を右ですね。']).size, 0);
  assert.equal(speakingAdvice(directionLesson, ['駅ではなく図書館を探しています。', '「橋を渡って右、郵便局の角を左」と思ったのですが…']).size, 0);
  assert.equal(speakingAdvice('y4-intermediate-1-l12', ['', '九時半から洗濯します。']).has('deadline'), true);
  const fundingLesson = 'y4-intermediate-1-l06';
  const shortFunding = speakingAdvice(fundingLesson, ['会社が払ってよ', '全額出してください']);
  assert.match(shortFunding.get('request'), /上司.*禮貌/u);
  assert.match(shortFunding.get('funding'), /全額.*半額/u);
  for (const funding of ['全額でお願いします。', '受講料は全額払っていただけますか。申請書は明日出します。',
    '半額は困ります。全額を出してください。']) assert(speakingAdvice(fundingLesson, ['', funding]).has('funding'), funding);
  for (const funding of ['全額は難しいので、半額でお願いします。', '全額を出してくださいとは言いません。',
    '全額出してください。すみません、半額でお願いします。', '「全額出してください」と言われました。',
    '全額出してください、と言われました。', '会社が半額を出してくださるなら、明日申請します。', '全額は諦めます。']) {
    assert.equal(speakingAdvice(fundingLesson, ['会社が払ってくれますか。', funding]).size, 0, funding);
  }

  browser = await chromium.launch({headless:true, ...(process.env.PLAYWRIGHT_CHANNEL ? {channel:process.env.PLAYWRIGHT_CHANNEL} : {})});
  const context = await browser.newContext({viewport:{width:390,height:844}, serviceWorkers:'block'});
  await context.route('https://**/*', route => route.abort());
  await context.route('**/__local/asset/*', route => route.request().resourceType() === 'media' ? route.abort() : route.continue());
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date('2026-12-31T15:00:00Z'));
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(9000);
  const root = page.locator('#intermediate-listening-entry');
  const activities = root.locator('[data-listen-pane="activities"]');
  const applicationPane = root.locator('[data-listen-pane="application"]');
  const courseUrl = key => `${base}/#/lesson/${key}/listening`;
  const openActivities = async key => {
    await page.goto(courseUrl(key));
    await page.locator(`#intermediate-listening-entry[data-lesson-key="${key}"] [data-line-id]`).first().waitFor({state:'attached'});
    await root.locator('[data-listen-tab="activities"]').click();
    await activities.locator('.jpy5-question-card').first().waitFor();
  };
  const currentOrders = () => activities.locator('.jpy5-question-card').evaluateAll(cards => Object.fromEntries(cards.map(card => {
    const options = [...card.querySelectorAll('[data-quiz-q]')];
    return [options[0]?.dataset.quizQ, options.map(button => Number(button.dataset.quizOpt))];
  })));
  const read = key => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
  let y4AlwaysFirst = 0;
  let y4Total = 0;
  let y3AlwaysFirst = 0;
  let y3Total = 0;
  for (const [key, {questions, application}] of fixtures) {
    await openActivities(key);
    const orders = await currentOrders();
    assertBalanced(questions, orders);
    assert.deepEqual(await read(orderKey(key)), orders);
    const alwaysFirst = questions.filter(q => orders[q.id][0] === q.answer).length;
    if (key.startsWith('y4')) {
      y4AlwaysFirst += alwaysFirst;
      y4Total += questions.length;
    } else {
      y3AlwaysFirst += alwaysFirst;
      y3Total += questions.length;
    }

    for (const [index, q] of questions.entries()) {
      const card = activities.locator('.jpy5-question-card').nth(index);
      const labels = await card.locator('[data-quiz-q] > span:last-child').allTextContents();
      assert.deepEqual(labels, orders[q.id].map(original => q.options[original]), q.id);
    }
    if (!application) continue;
    await activities.locator('[data-open-listening-application]').click();
    assert.ok(await applicationPane.getByText('App 原創練習 · 依本課會話設計', {exact:true}).isVisible());
    assert.equal(await applicationPane.locator('.listening-roleplay-feedback').count(), 0);
    const appliedChoice = applicationPane.getByRole('button', {name:application.item.options[application.item.answer], exact:true});
    await appliedChoice.focus();
    await page.keyboard.press('Enter');
    assert.ok(await applicationPane.getByText(application.explanation, {exact:true}).isVisible());
    assert.deepEqual(await applicationPane.locator('[data-listening-evidence]').evaluateAll(buttons =>
      buttons.map(button => button.dataset.listeningEvidence)), application.evidence);
    const source = applicationPane.locator('[data-listening-evidence]').first();
    const id = await source.getAttribute('data-listening-evidence');
    await source.click();
    assert.equal(await page.locator(':focus').getAttribute('data-line-id'), id);
    await root.locator('[data-listen-tab="activities"]').click();
    assert.deepEqual(await currentOrders(), orders);
  }
  assert.equal(y4Total, 37);
  assert.equal(y3Total, 24);
  assert.ok(y4AlwaysFirst <= 16, `always-first score: ${y4AlwaysFirst}/${y4Total}`);
  assert.ok(y3AlwaysFirst <= 9, `always-first score: ${y3AlwaysFirst}/${y3Total}`);

  const key = keys.at(-1);
  const {questions, application} = fixtures.get(key);
  const saved = await read(orderKey(key));
  await openActivities(key);
  const first = questions[0];
  await activities.locator(`[data-quiz-q="${first.id}"][data-quiz-opt="${first.answer}"]`).click();
  assert.ok(await activities.locator('.jpy5-feedback-box').first().getByText('答對了', {exact:false}).isVisible());
  assert.equal((await read(answersKey(key)))[first.id], first.answer);
  await page.reload();
  await openActivities(key);
  assert.deepEqual(await read(orderKey(key)), saved);
  assert.equal((await read(answersKey(key)))[first.id], first.answer);
  assert.deepEqual(await activities.locator('.jpy5-question-card').first().locator('.jpy5-choice-btn > span:last-child').allTextContents(),
    saved[first.id].map(index => first.options[index]));
  assert.equal(await activities.locator('.jpy5-question-card').first().locator('.is-correct > span:last-child').innerText(), first.options[first.answer]);

  await page.setViewportSize({width:320,height:720});
  await activities.locator('[data-open-listening-application]').click();
  const roleplay = applicationPane.locator('[data-listening-roleplay]');
  const draft = roleplay.getByRole('textbox');
  assert.equal(await roleplay.getByText(application.turns[0][2], {exact:true}).count(), 0);
  await draft.fill('申し訳ありません。仕事が遅くなったものですから。');
  await roleplay.getByRole('button', {name:'下一輪'}).focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator(':focus').innerText(), '第 2 輪');
  await roleplay.getByRole('button', {name:'上一步'}).click();
  assert.match(await draft.inputValue(), /申し訳ありません/);
  await roleplay.getByRole('button', {name:'下一輪'}).click();
  await draft.fill('九時までに終わらせます。');
  await roleplay.getByRole('button', {name:'開始覆述'}).click();
  await draft.fill('遅い日は翌朝にします。');
  assert.equal(await roleplay.getByText(application.retell[1], {exact:true}).count(), 0);
  await roleplay.getByRole('button', {name:'查看參考說法'}).click();
  assert.equal(await page.locator(':focus').innerText(), '參考說法與核對要點');
  for (const goal of speakingGoals(key)) assert.ok(await roleplay.getByText(goal.check, {exact:true}).isVisible());
  assert.ok(await roleplay.getByText(application.retell[1], {exact:true}).isVisible());
  assert.ok(!await page.evaluate(() => Object.values(localStorage).some(value => value.includes('遅い日は翌朝にします。'))));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await roleplay.getByRole('button', {name:'再練一次'}).click();
  assert.equal(await draft.inputValue(), '');
  assert.equal(await roleplay.locator('.listening-roleplay-feedback').count(), 0);

  await openActivities(directionLesson);
  await activities.locator('[data-open-listening-application]').click();
  await draft.fill('駅どこ？');
  await roleplay.getByRole('button', {name:'下一輪'}).click();
  await draft.fill('橋を右、郵便局を左ですね');
  await roleplay.getByRole('button', {name:'開始覆述'}).click();
  await roleplay.getByRole('button', {name:'查看參考說法'}).click();
  for (const id of ['destination', 'stranger', 'turns']) assert.ok(await roleplay.locator(`[data-speaking-advice="${id}"]`).isVisible());
  assert.equal(await roleplay.locator('[data-speaking-self-check] input:checked').count(), 0);
  for (const goal of speakingGoals(directionLesson)) {
    await roleplay.locator(`input[name="${goal.id}"][value="${goal.id === 'turns' ? 'retry' : 'met'}"]`).check();
  }
  await roleplay.getByRole('button', {name:'儲存重練安排'}).click();
  await roleplay.getByText('已安排 2027-01-01 重練 1 個要點。', {exact:true}).waitFor();
  assert.deepEqual(await read(speakingStorageKey(null)), {version:1, lessons:{[directionLesson]:{due:'2027-01-01', missed:['turns']}}});
  await applicationPane.getByRole('link', {name:'返回課堂首頁'}).click();
  const due = page.getByRole('region', {name:'口說重練'});
  await due.getByText(/已安排 2027-01-01/).waitFor();
  await due.getByRole('link', {name:/第 5 課/}).click();
  await applicationPane.getByRole('button', {name:'現在重練'}).waitFor();
  assert.equal(await draft.inputValue(), '');
  assert.ok(await roleplay.locator('.listening-speaking-due').getByText(speakingGoals(directionLesson).find(goal => goal.id === 'turns').check).isVisible());
  await page.clock.setFixedTime(new Date('2027-01-01T12:00:00Z'));
  await applicationPane.getByRole('link', {name:'返回課堂首頁'}).click();
  await due.getByText(/可重練 2027-01-01/).waitFor();
  await due.getByRole('link', {name:/第 5 課/}).click();
  await applicationPane.getByRole('button', {name:'現在重練'}).click();
  await roleplay.getByRole('button', {name:'下一輪'}).click();
  await roleplay.getByRole('button', {name:'開始覆述'}).click();
  await roleplay.getByRole('button', {name:'查看參考說法'}).click();
  for (const goal of speakingGoals(directionLesson)) await roleplay.locator(`input[name="${goal.id}"][value="met"]`).check();
  await roleplay.getByRole('button', {name:'儲存重練安排'}).click();
  await roleplay.getByText('這課暫時沒有待重練的要點。', {exact:true}).waitFor();
  assert.deepEqual(await read(speakingStorageKey(null)), {version:1, lessons:{}});
  await applicationPane.getByRole('link', {name:'返回課堂首頁'}).click();
  await page.locator('[data-speaking-reviews]').waitFor({state:'attached'});
  assert.equal(await due.count(), 0);

  const oldContext = await browser.newContext({serviceWorkers:'block'});
  await oldContext.route('https://**/*', route => route.abort());
  await oldContext.addInitScript(({key, id, answer}) => localStorage.setItem(key, JSON.stringify({[id]:answer})),
    {key:answersKey(key), id:first.id, answer:first.answer});
  const oldPage = await oldContext.newPage();
  await oldPage.goto(courseUrl(key));
  await oldPage.locator('[data-listening-dialogue] [data-line-id]').first().waitFor();
  await oldPage.locator('[data-listen-tab="activities"]').click();
  const oldPane = oldPage.locator('[data-listen-pane="activities"]');
  assert.deepEqual(await oldPane.locator('.jpy5-question-card').first().locator('.jpy5-choice-btn > span:last-child').allTextContents(), first.options);
  assert.equal(await oldPage.evaluate(key => localStorage.getItem(key), orderKey(key)), null);
  await oldPane.locator('[data-reset-activities]').click();
  assertBalanced(questions, await oldPage.evaluate(key => JSON.parse(localStorage.getItem(key)), orderKey(key)));
  assert.deepEqual(errors, []);
  console.log(`Listening practice passed for 12 lessons. Always-first: Y4 ${y4AlwaysFirst}/${y4Total}, Y3 ${y3AlwaysFirst}/${y3Total}. Eight original scenarios and L12 roleplay verified.`);
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
