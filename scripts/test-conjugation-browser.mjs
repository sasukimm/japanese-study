import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createLocalServer } from './serve-local.mjs';
import { dailyStorageKey } from '../src/daily-store.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = await createLocalServer({ port: 0 });
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const errors = [];

async function isolated(width = 390) {
  const context = await browser.newContext({ viewport: { width, height: 680 }, serviceWorkers: 'block' });
  await context.route('https://**/*', route => route.abort());
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(9000);
  return { context, page };
}

try {
  const { context, page } = await isolated(320);
  await page.goto(base + '#/conjugation');
  const view = page.locator('#conjugation-view.active');
  const search = view.getByRole('searchbox', { name: '搜尋動詞' });
  await view.locator('[data-course-verb]').first().waitFor();
  assert.equal(await view.locator('[data-course-verb]').count(), 12);
  await view.getByRole('button', { name: '再顯示 12 個動詞' }).click();
  assert.equal(await view.locator('[data-course-verb]').count(), 24);
  await view.locator('[data-conjugation-form="te"]').click();
  const card = id => view.locator(`[data-course-verb="${id}"]`);
  const entering = card('y1-l14-v004');
  for (const query of ['入る', 'はいります', 'ハイッテ', '入った', 'はいらない']) {
    await search.fill(query);
    await entering.waitFor();
    assert.equal(await view.locator('[data-course-verb]').first().getAttribute('data-course-verb'), 'y1-l14-v004', query);
  }
  assert.match(await entering.innerText(), /入ります.*App 補充詞形/su);
  assert.equal(await entering.getByRole('link', { name: /查看原課/ }).getAttribute('href'), '#/lesson/y1-beginner-1-l14/vocabulary?item=y1-l14-v004');
  assert.equal(await entering.getByText('入って', { exact: true }).count(), 0);
  await entering.getByRole('button', { name: '輸入變化' }).click();
  const input = view.locator('#verb-transform-input');
  const feedback = view.locator('#verb-transform-feedback');
  for (const draft of ['入りて', 'はいりて']) {
    await input.fill(draft);
    await view.getByRole('button', { name: '核對', exact: true }).click();
    assert.match(await feedback.innerText(), /保留.*第 I 組.*「り」換成「って」/su);
    assert.equal(await input.inputValue(), draft);
  }
  await view.getByRole('button', { name: '查看參考' }).click();
  assert.match(await view.locator('#verb-transform-model').innerText(), /App 補充解說.*入って.*はいって/su);
  await view.getByRole('button', { name: '收起參考' }).click();
  assert.equal(await view.locator('#verb-transform-model').isVisible(), false);
  await input.fill('はいって');
  await input.press('Enter');
  assert.match(await feedback.innerText(), /詞形吻合/u);

  await search.fill('きる');
  const cutting = card('y1-l07-v001');
  const wearing = card('y2-l22-v001');
  assert.match(await cutting.innerText(), /I組.*切ります/su);
  assert.match(await wearing.innerText(), /II組.*着ます/su);
  await view.locator('[data-conjugation-group="II"]').click();
  assert.equal(await cutting.count(), 0);
  await wearing.waitFor();
  await view.locator('[data-conjugation-group="ALL"]').click();
  await search.fill('帰る');
  await card('y1-l05-v002').waitFor();
  await view.getByRole('button', { name: '顯示答案', exact: true }).click();
  assert.equal(await card('y1-l05-v002').getByText('帰って', { exact: true }).count(), 1);
  await search.fill('見る');
  assert.equal(await card('y1-l06-v004').getByText('見て', { exact: true }).count(), 1);
  await search.fill('行く');
  assert.equal(await card('y1-l05-v001').getByText('行って', { exact: true }).count(), 1);

  await view.locator('[data-conjugation-form="masu"]').click();
  await search.fill('入る');
  assert.match(await view.locator('#conjugation-rule-card').innerText(), /App 補充解說/u);
  assert.equal(await entering.getByText('入る', { exact: true }).count(), 1);
  assert.equal(await entering.getByText('入ります', { exact: true }).count(), 1);
  await view.locator('[data-conjugation-form="conditional"]').click();
  assert.equal(await entering.getByRole('button', { name: '轉練て形' }).count(), 1);
  await search.fill('');
  assert.equal(await view.locator('[data-course-verb]').count(), 8, 'advanced course rows are preserved');
  await view.locator('[data-conjugation-form="causativePassive"]').click();
  assert.match(await view.locator('#conjugation-rule-card').innerText(), /App 補充解說.*「す」.*話させられる/su);
  await search.fill('話す');
  const speaking = card('y1-l14-v017');
  await speaking.getByRole('button', { name: '輸入變化' }).click();
  await input.fill('はなさされる');
  await view.getByRole('button', { name: '核對', exact: true }).click();
  assert.match(await view.locator('#verb-transform-feedback').innerText(), /「す」結尾.*せられる/u);
  assert.equal(await view.locator('#verb-transform-model').isVisible(), false);
  await input.fill('話させられる');
  await view.getByRole('button', { name: '核對', exact: true }).click();
  assert.match(await view.locator('#verb-transform-feedback').innerText(), /詞形吻合/u);
  await view.getByRole('button', { name: '查看參考', exact: true }).click();
  assert.match(await view.locator('#verb-transform-model').innerText(), /App 補充解說.*みんなの前で話させられました/su);
  assert.equal(await view.locator('#verb-transform-model a').getAttribute('href'), '#/lesson/y3-intermediate-1-l04/grammar?item=y3-l4-g004');
  await search.fill('よまされる');
  const reading = card('y1-l06-v006');
  await reading.getByRole('button', { name: '輸入變化' }).click();
  await input.fill('よまされる');
  await view.getByRole('button', { name: '核對', exact: true }).click();
  assert.match(await view.locator('#verb-transform-feedback').innerText(), /詞形吻合.*口語縮短形/u);
  for (const [form, id, target, draft, response] of [
    ['causativePassive', 'y1-l06-v007', '書く', '書かされる', /詞形吻合.*口語縮短形/u],
    ['causativePassive', 'y1-l05-v001', '行く', 'いかせられる', /詞形吻合/u],
    ['potential', 'y1-l05-v001', '行く', '行ける', /詞形吻合/u],
    ['passive', 'y1-l06-v004', '見る', '見られる', /詞形吻合.*情境區分/u],
    ['causative', 'y1-l05-v003', '来る', 'こさせる', /詞形吻合.*「こ」/u]
  ]) {
    await view.locator(`[data-conjugation-form="${form}"]`).click();
    await search.fill(target);
    await card(id).getByRole('button', { name: '輸入變化' }).click();
    await input.fill(draft);
    await view.getByRole('button', { name: '核對', exact: true }).click();
    assert.match(await view.locator('#verb-transform-feedback').innerText(), response);
  }
  await view.getByRole('button', { name: '敬語', exact: true }).click();
  await view.getByRole('heading', { name: '尊敬語', exact: true }).waitFor();
  await view.getByRole('button', { name: '基本詞形', exact: true }).click();
  await view.locator('[data-conjugation-form="te"]').click();
  await search.fill('入る');
  await entering.getByRole('button', { name: '輸入變化' }).click();
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 720 });
    assert(await view.evaluate(element => element.scrollWidth <= window.innerWidth), `no page overflow at ${width}px`);
    assert(await input.isVisible(), `practice input stays visible at ${width}px`);
  }
  await context.close();

  for (const draft of ['入りて', 'はいりて']) {
    const { context, page } = await isolated(390);
    const day = '2026-12-31';
    await page.clock.setFixedTime(new Date('2026-12-31T15:00:00Z'));
    await context.addInitScript(({ key, day }) => {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, JSON.stringify({ version: 1, session: { day, id: 9,
        turns: [{ id: 'y1-l15-g002', mode: 'gap' }] } }));
    }, { key: dailyStorageKey(null), day });
    await page.goto(base + '#/courses');
    await page.locator('[data-daily-open]').click();
    const daily = page.locator('.daily-dialog');
    await daily.locator('#daily-answer').fill(draft);
    await daily.getByRole('button', { name: '查看答案', exact: true }).click();
    assert.match(await daily.locator('.daily-mistake').innerText(), /第 I 組.*「り」換成「って」/u);
    assert.equal(await daily.locator('[data-daily-grade="remembered"]').count(), 0);
    await daily.getByRole('link', { name: '練習「入る」的て形' }).click();
    const destination = page.locator('#conjugation-view.active');
    await destination.locator('#verb-transform-input').waitFor();
    assert.equal(await destination.locator('#conjugation-search').inputValue(), '入る');
    assert.equal(await destination.locator('.conjugation-selector .active > b').innerText(), 'て形');
    await destination.locator('#verb-transform-input').fill('入って');
    await destination.getByRole('button', { name: '核對', exact: true }).click();
    assert.match(await destination.locator('#verb-transform-feedback').innerText(), /詞形吻合/u);
    await page.goBack();
    await daily.locator('.daily-mistake').waitFor();
    assert.match(await daily.locator('.daily-cue').innerText(), /教室に＿＿もいいです/u);
    assert.match(await daily.locator('.daily-mistake').innerText(), /第 I 組.*「り」換成「って」/u);
    assert.equal(await daily.locator('[data-daily-grade="remembered"]').count(), 0);
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log('Course verb search and typed feedback passed at 320 px, 768 px, and desktop, including both Daily entrance mistakes.');
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
