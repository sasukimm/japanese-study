import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { lessonKey, MODULES } from '../src/course-catalog.mjs';
import { getIntermediateReadingLesson } from '../src/intermediate-reading-lessons.mjs';
import { getY3IntermediateListeningMeta } from '../src/y13-study.mjs';
import { createLocalServer } from './serve-local.mjs';

// Run with node scripts/responsive-routes.mjs. For WebKit in PowerShell, set
// $env:ROUTE_ENGINE = 'webkit' first. PLAYWRIGHT_MODULE can point to an installed copy.
const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const engine = process.env.ROUTE_ENGINE || 'chromium';
const manifest = JSON.parse(await readFile(new URL('../data/manifest.json', import.meta.url), 'utf8'));
const widths = [320, 768, 1280];
const modules = Object.keys(MODULES);
const browser = await playwright[engine].launch({ headless: true });
let server;

function entrySelector(key, module) {
  const intermediate = getIntermediateReadingLesson(key);
  if (module === 'reading') return intermediate ? '#intermediate-reader-entry' : '#unified-reading-entry';
  if (module === 'listening' && intermediate?.sharedListening) return '#intermediate-reader-entry';
  if (module === 'listening' && (intermediate || getY3IntermediateListeningMeta(key))) return '#intermediate-listening-entry';
  if (intermediate) return `#intermediate-study-entry[data-view="${module}"]`;
  return `#y13-study-entry[data-module="${module}"]`;
}

try {
  server = await createLocalServer({ port: 0 });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(12000);
  await page.goto(`${origin}/#/courses`);
  await page.locator('#year-select option').first().waitFor({ state: 'attached' });
  console.log(`${engine} ${browser.version()}`);

  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    for (const lesson of manifest.lessons) {
      const key = lessonKey(lesson);
      for (const module of modules) {
        await page.goto(`${origin}/#/lesson/${key}/${module}`);
        const entry = page.locator(`#lesson-view ${entrySelector(key, module)}[data-lesson-key="${key}"]`);
        await entry.waitFor();
        const pageWidth = await entry.evaluate(async () => {
          await new Promise(resolve => requestAnimationFrame(resolve));
          return document.documentElement.scrollWidth;
        });
        assert.ok(pageWidth <= width + 1, `${key}/${module} occupies ${pageWidth}px at ${width}px`);
      }
    }
    console.log(`${width}px: ${manifest.lessons.length * modules.length} lesson routes passed`);
  }
  assert.deepEqual(errors, []);
  console.log(`${widths.length * manifest.lessons.length * modules.length} route checks passed with no page errors.`);
} finally {
  await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
}
