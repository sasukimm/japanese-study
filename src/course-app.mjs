import { courseReview } from './course-review.mjs';
import { buildCatalog, courseUrl, lessonKey, lessonUrl, MODULES, moduleStatus, parseCourseRoute, readerBlocks, statusLabel } from './course-catalog.mjs';
import { buildQuestionBank, buildRemedialBank, confirmRemedialComparison, nextQuestion, sessionQuestion, startSession, submitAnswer, submitRecall } from './remedial.mjs';
import { createRemedialStore } from './remedial-storage.mjs';
import { escapeHtml as html, studyDetailsHtml, studyQuestionExampleHtml } from './study-content.mjs';
import { clarifiedSourceExample, questionExplanationText, questionOptionText, questionPromptText, sourcePattern, sourceReading, sourceSpelling } from './source-clarifications.mjs';
import { matchesStudyAnswer, normalizeTyped } from './study-answers.mjs';
import { readNavigation, recentLessonStore, saveNavigation } from './navigation-state.mjs';
import { renderReaderBlocks, renderReaderStudy, validateReaderStudy } from './lesson-reader.mjs';
import { initialiseIntermediateReader, textbookPractice } from './intermediate-reader.mjs';
import { renderIntermediateListening } from './intermediate-listening.mjs';
import { mountIntermediateChallenge } from './intermediate-challenge.mjs';
import { intermediateChallengeKey } from './intermediate-challenge-store.mjs';
import { listeningReplayRanges } from './listening-replay-ranges.mjs';
import { renderIntermediateStudy } from './intermediate-study.mjs';
import { lessonWorkbookStorageKey } from './lesson-workbook-storage.mjs';
import { renderUnifiedReading } from './unified-reading.mjs';
import { getY3IntermediateListeningMeta, isIntermediateBook as isIntermediateLesson, isY13Lesson, renderCoursesHome, renderY13Study, y13ModuleEntries as lessonModuleEntries } from './y13-study.mjs';
import { getIntermediateReadingLesson, isIntermediateReaderRoute } from './intermediate-reading-lessons.mjs';
import { renderReadingPractice, validateReadingPractice } from './reading-practice.mjs';
import { mountParagraphAudio } from './paragraph-audio.mjs';
import { updatePracticeGrammar, clearPracticeGrammar } from './practice-grammar.mjs';
import { createDailyReview } from './daily.mjs';
import { dailyStorageKey } from './daily-store.mjs';
import { addStudyDays, studyDay } from './daily-plan.mjs';
import { contrastScope, contrastStorageKey, createContrastReview, readContrastTransferQueue } from './discover-review.mjs';
import { contrastTrails } from './discover-trails.mjs';
import { contrastSummaryCues } from './discover-summary.mjs';
import { readSpeakingReviews, speakingStorageKey } from './listening-speaking-store.mjs';
import { listeningReviewKey, readListeningReview, requiresListeningRetry, weeklyListeningReview } from './listening-review-store.mjs';
import { bindLessonExerciseLaunches, lessonExerciseChoices } from './lesson-exercise-entry.mjs';

const PRIVATE_CACHE = 'jp-study-private-v1';
const META_URL = '/__local/catalog.json';
const assetUrl = id => `/__local/asset/${encodeURIComponent(id)}`;
const lessonLabel = lesson => `第 ${lesson.schoolYear} 學年 · ${lesson.book} · 第 ${lesson.lesson} 課`;
const badge = module => `<span class="module-status status-${moduleStatus(module)}">${statusLabel(module)}</span>`;
const backLink = '<a class="back-link" href="#/courses">← 課程目錄</a>';
const closeNote = '<p id="remedial-storage-status" role="status"></p>';
const explanationFor = question => question.contrastZh || questionExplanationText(question);
const feedbackExplanation = text => text ? `<p data-grammar-context="feedback">${html(text)}</p>` : '';
const NARRATION_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const NARRATION_RATE_KEY = 'jp-study-narration-rate-v1';
const moduleLabelFor = (lesson, type) => (!isIntermediateLesson(lesson) && type === 'listening' ? '會話' : MODULES[type]);

async function cachedPrivate(url) {
  try {
    return await caches.match(url, { cacheName: PRIVATE_CACHE });
  } catch {
    return undefined;
  }
}

async function privateFetch(url, type, signal) {
  try {
    const response = await fetch(url, { cache: 'no-store', signal });
    if (!response.ok || !response.headers.get('Content-Type')?.startsWith(type)) {
      throw new Error('私人教材未能載入');
    }
    try {
      const cache = await caches.open(PRIVATE_CACHE);
      if (!signal?.aborted) await cache.put(url, response.clone());
    } catch {
      // Optional media storage must not affect core app readiness.
    }
    return response;
  } catch (error) {
    signal?.throwIfAborted();
    const cached = await cachedPrivate(url);
    if (cached?.headers.get('Content-Type')?.startsWith(type)) return cached;
    throw error;
  }
}

function loadActivities(lessonKey, learningId, signal) {
  if (!learningId) return Promise.resolve(null);
  return privateFetch(assetUrl(learningId), 'application/json', signal).then(response => response.json())
    .then(value => value?.key === lessonKey && value.version === 1 ? value : null)
    .catch(() => null);
}

function accountTranslations(value, blocks) {
  let translations = value.translations;
  if (!translations && typeof value.translationsJson === 'string') {
    try { translations = JSON.parse(value.translationsJson); } catch { return []; }
  }
  if (!translations || typeof translations !== 'object') return [];
  if (Array.isArray(translations)) {
    if (translations.every(entry => typeof entry === 'string')) {
      if (translations.length !== blocks.length) return [];
      translations = Object.fromEntries(blocks.map((block, index) => [block.id, translations[index]]));
    } else {
      translations = Object.fromEntries(translations.filter(entry => entry && (entry.blockId || entry.id))
        .map(entry => [entry.blockId || entry.id, entry.zh ?? entry.text]));
    }
  }
  return blocks.flatMap(({ id }) => typeof translations[id] === 'string' && translations[id].trim()
    ? [[id, translations[id]]] : []);
}

export function prepareIntermediateReader(localPreview, getAccountId, onlineReader) {
  let metadata;
  const loadMetadata = () => {
    if (!localPreview) return undefined;
    metadata ??= privateFetch(META_URL, 'application/json').then(response => response.json()).catch(() => {
      metadata = undefined;
    });
    return metadata;
  };
  const getLesson = async key => (await loadMetadata())?.lessons?.[key];
  const reader = initialiseIntermediateReader({
    local: localPreview,
    async loadReader(lesson, signal) {
      if (!localPreview) {
        const uid = getAccountId();
        if (!uid || !onlineReader) return null;
        const data = await Promise.all(lesson.pages.map(page => onlineReader.load(uid, page.assetId)));
        if (signal?.aborted || getAccountId() !== uid) return null;
        const translations = [];
        const pages = data.flatMap((value, index) => {
          if (!value) return [];
          const page = lesson.pages[index];
          const blocks = value.version === 1 && readerBlocks(JSON.parse(value.readerJson), page);
          const study = blocks && validateReaderStudy(JSON.parse(value.studyJson), page, blocks);
          if (!study) throw new Error('Invalid account reader');
          translations.push(...accountTranslations(value, blocks));
          return { ...page, blocks, study };
        });
        return pages.length ? { pages, activities: { translations: Object.fromEntries(translations) } } : null;
      }

      const source = await getLesson(lesson.key);
      signal?.throwIfAborted();
      const reading = source?.reading;
      const localPages = lesson.pages.map(page => reading?.pages?.find(entry => entry.page === page.page));
      if (localPages.some(page => !page?.readerId)) return null;
      const [prepared, activities] = await Promise.all([
        Promise.all(localPages.map(page => fetchReaderPage(page, signal))),
        loadActivities(lesson.key, reading.learningId, signal)
      ]);
      const audioId = source.listening?.audioId;
      const pages = prepared.map(({ blocks, study }, index) => ({
        ...lesson.pages[index], blocks, study,
        ranges: audioId === lesson.recording.audioId ? paragraphRanges(activities?.audio, localPages[index], blocks, audioId) : []
      }));
      return { pages, activities };
    },
    async getAudio(lesson) {
      const audioId = (await getLesson(lesson.key))?.listening?.audioId;
      if (!audioId) return undefined;
      return { source: assetUrl(audioId), matchesRecording: audioId === lesson.recording.audioId };
    },
    mountSourceDetails(target, lesson) {
      if (localPreview && !lesson.publicReader) return mountPrivateReadingSources(target, getLesson(lesson.key));
    },
    applyRate(entry, audio) {
      audio.after(document.createRange().createContextualFragment(narrationRateControl('reader-narration-rate')));
      initialiseNarrationRate(entry, audio);
    },
    getRate: savedNarrationRate,
    getAccountId,
    signIn: onlineReader?.signIn
  });
  return { reader, loadMetadata };
}

function initialisePrivateTools(lessons) {
  const panel = document.querySelector('#private-tools');
  const hasMaterials = Object.values(lessons || {}).some(lesson => lesson.reading?.assetId || lesson.listening?.audioId);
  panel.hidden = !hasMaterials;
  const status = panel.querySelector('#private-cache-summary');
  const remove = panel.querySelector('#clear-private-cache');
  async function refresh() {
    try {
      const keys = (await caches.has(PRIVATE_CACHE)) ? await (await caches.open(PRIVATE_CACHE)).keys() : [];
      const count = keys.filter(key => /^\/__local\/(asset|dialogue)\//.test(new URL(key.url).pathname)).length;
      panel.hidden = !hasMaterials && count === 0;
      status.textContent = count ? `已儲存 ${count} 個私人教材檔案。` : '未有私人教材檔案下載。';
      remove.disabled = count === 0;
    } catch {
      status.textContent = '目前未能檢查私人教材副本。';
      remove.disabled = true;
    }
  }
  window.addEventListener('jp-study-tools-opened', refresh);
  remove.addEventListener('click', async () => {
    remove.disabled = true;
    try {
      await caches.delete(PRIVATE_CACHE);
      await refresh();
      status.textContent = '已移除私人教材副本。';
      const readingStatus = document.querySelector('#private-offline-status');
      if (readingStatus) readingStatus.textContent = '本課閱讀尚未準備離線副本。';
      const audioStatus = document.querySelector('#audio-status');
      if (audioStatus && document.querySelector('#private-audio audio')) audioStatus.textContent = '音訊已載入，已移除離線副本。';
    } catch {
      status.textContent = '未能移除私人教材副本，請重試。';
      remove.disabled = false;
    }
  });
  refresh();
}

function materialCard(item) {
  return `<article class="course-material" id="source-${html(item.id)}" tabindex="-1">
    <h3 lang="ja">${html(item.title || sourcePattern(item) || sourceSpelling(item) || sourceReading(item))}</h3>
    ${item.kanji && sourceReading(item) ? `<p lang="ja">${html(sourceReading(item))}</p>` : ''}
    ${item.meaningZh ? `<p>${html(item.meaningZh)}</p>` : ''}
    ${item.explanationZh ? `<p>${html(item.explanationZh)}</p>` : ''}
    ${studyDetailsHtml(item)}
    ${['vocabulary', 'grammar'].includes(item.type) ? `<button type="button" data-material-review="${html(item.id)}">溫習這張卡</button>` : ''}
  </article>`;
}

function readerLayout(page) {
  return `${page.readerId ? '<div id="reader-view"><p role="status">正在載入正文…</p></div>' : ''}
  <details class="reader-scan"><summary>原頁參考</summary>
    <div class="page-toolbar"><span>原書第 ${html(page.printedPage)} 頁 · <span lang="ja">${html(page.label)}</span></span></div>
    ${page.readerId ? `<div class="reader-switch" role="group" aria-label="閱讀顯示方式">
      <button type="button" id="show-reader" aria-pressed="true" aria-controls="reader-view">文字</button>
      <button type="button" id="show-page" aria-pressed="false" aria-controls="page-view">原頁</button>
    </div>` : ''}
    <div id="page-view" ${page.readerId ? 'hidden' : ''}>
      <div class="reader-controls" role="group" aria-label="原頁放大比例">
        <button type="button" id="page-zoom-out" aria-label="縮小原文頁">−</button>
        <button type="button" id="page-zoom-in" aria-label="放大原文頁">＋</button>
      </div>
      <div class="source-page-frame" id="source-page-frame" tabindex="0" aria-label="可捲動原文頁">
        <p role="status">正在載入原文頁…</p>
      </div>
    </div>
  </details>`;
}

async function fetchReaderPage(page, signal) {
  const response = await privateFetch(assetUrl(page.readerId), 'application/json', signal);
  const blocks = readerBlocks(await response.json(), page);
  if (!blocks) throw new Error('Invalid reader');
  let study;
  if (page.studyId) {
    try {
      const supplement = await privateFetch(assetUrl(page.studyId), 'application/json', signal);
      study = validateReaderStudy(await supplement.json(), page, blocks);
    } catch {
      // Keep the checked text available if the annotation sidecar is unavailable.
    }
  }
  return { blocks, study };
}

async function loadReader(root, page, isCurrent, extras, audioId, pageData, showScan) {
  const pageView = root.querySelector('#page-view');
  const readerView = root.querySelector('#reader-view');
  const showReader = root.querySelector('#show-reader');
  const showPage = root.querySelector('#show-page');
  const setMode = text => {
    if (!readerView) return;
    readerView.hidden = !text;
    pageView.hidden = text;
    if (!text) {
      readerView.querySelector('audio')?.pause();
      root.querySelector('.reader-scan').open = true;
      void showScan();
    }
    showReader.setAttribute('aria-pressed', String(text));
    showPage.setAttribute('aria-pressed', String(!text));
  };
  showReader?.addEventListener('click', () => setMode(true));
  showPage?.addEventListener('click', () => setMode(false));
  if (!readerView) return;

  try {
    const [{ blocks, study }, activities] = await Promise.all([pageData, extras]);
    if (!isCurrent()) return;
    renderReaderView(readerView, blocks, study, study
      ? '正文及註音已對照原頁。圖像及附註可在「原頁」查看。'
      : '此處顯示已核對的日文正文。註音、圖像及附註可在「原頁」查看。', activities);
    const ranges = paragraphRanges(activities?.audio, page, blocks, audioId);
    if (ranges.length) {
      mountParagraphAudio(readerView.querySelector('.reader-body'), ranges, assetUrl(audioId), savedNarrationRate);
    }
  } catch {
    if (!isCurrent()) return;
    setMode(false);
    showReader.disabled = true;
    root.querySelector('.reader-switch').insertAdjacentHTML('afterend',
      '<p class="content-origin" role="status">文字版暫未能載入，可查看原頁。</p>');
  }
}

function readerHeading(activities) {
  if (typeof activities?.title !== 'string' || !activities.title.trim()) return '';
  const tokens = activities.titleTokens;
  const useTokens = Array.isArray(tokens) && tokens.map(token => typeof token === 'string' ? token : token?.text).join('') === activities.title
    && tokens.every(token => typeof token === 'string' || (typeof token?.reading === 'string' && /^[ぁ-ゖー]+$/u.test(token.reading)));
  return `<h3 class="official-reader-title" lang="ja">${useTokens ? tokens.map(token => typeof token === 'string'
    ? html(token) : `<ruby>${html(token.text)}<rt>${html(token.reading)}</rt></ruby>`).join('') : html(activities.title)}</h3>
    ${typeof activities.guide === 'string' ? `<p class="official-reading-guide">${html(activities.guide)}</p>` : ''}`;
}

function paragraphRanges(audio, page, blocks, audioId) {
  if (!audioId || audio?.audioId !== audioId || !Number.isFinite(audio.duration)
    || !Array.isArray(audio.pages?.[page.assetId])) return [];
  const byBlock = new Map(blocks.map((block, index) => [block.id, index]));
  const ranges = audio.pages[page.assetId];
  return ranges.every((cue, index) => cue && byBlock.has(cue.id)
    && Number.isFinite(cue.start) && Number.isFinite(cue.end) && cue.start >= 0 && cue.end > cue.start
    && cue.end <= audio.duration
    && (index === 0 || (byBlock.get(ranges[index - 1].id) < byBlock.get(cue.id) && ranges[index - 1].end <= cue.start)))
    ? ranges : [];
}

function renderReaderView(view, blocks, study, note, activities) {
  view.innerHTML = `${readerHeading(activities)}<div class="reader-controls" role="group" aria-label="正文文字大小">
    <button type="button" id="reader-smaller" aria-label="縮小正文字體">A−</button>
    <button type="button" id="reader-larger" aria-label="放大正文字體">A＋</button>
  </div>
  <div class="reader-body" lang="ja"></div>
  <p class="content-origin">${html(note)}</p>`;
  if (study) renderReaderStudy(view, study);
  else renderReaderBlocks(view, blocks);
  let size = 1.2;
  const resize = increment => {
    size = Math.min(2.4, Math.max(1, size + increment));
    view.querySelector('.reader-body').style.fontSize = `${size}rem`;
  };
  view.querySelector('#reader-smaller').addEventListener('click', () => resize(-0.2));
  view.querySelector('#reader-larger').addEventListener('click', () => resize(0.2));
}

async function loadPageImage(root, page, media) {
  const frame = root.querySelector('#source-page-frame');
  let zoom = 100;
  const changeZoom = delta => {
    zoom = Math.max(50, Math.min(250, zoom + delta));
    const image = frame.querySelector('img');
    if (image) image.style.width = `${zoom}%`;
  };
  root.querySelector('#page-zoom-in').addEventListener('click', () => changeZoom(25));
  root.querySelector('#page-zoom-out').addEventListener('click', () => changeZoom(-25));
  try {
    const url = await media.load(page.assetId, 'image/');
    if (!url) return;
    const alt = `${page.label}原文，PDF 第 ${page.page} 頁，印刷頁 ${page.printedPage}`;
    frame.innerHTML = `<img src="${url}" alt="${html(alt)}" id="original-page-image">`;
    changeZoom(0);
  } catch {
    if (media.isCurrent()) frame.innerHTML = '<p>原頁尚未下載，請連線本機服務後重試。</p>';
  }
}

async function renderReading(content, lesson, media, pageId) {
  const module = lesson.modules.reading;
  if (!module.available) {
    content.innerHTML = '<div class="course-empty"><h3>未有閱讀資料</h3><p>可先使用本課生字、文法與原創練習。</p></div>';
    return;
  }
  const pages = module.pages || [];
  const requested = pages.find(entry => `p-${entry.page}` === pageId);
  const page = requested || pages[0];
  const pdf = assetUrl(module.assetId) + (page ? `#page=${encodeURIComponent(page.page)}` : '');
  const narration = lesson.modules.listening;
  const dialogue = module.kind === 'dialogue';
  const activities = loadActivities(lesson.key, module.learningId);
  const pageData = page?.readerId ? fetchReaderPage(page) : null;
  content.innerHTML = `<section class="original-section">
    <p class="content-origin">${dialogue ? '原課本會話' : '原課本'} · 私人本機來源</p>
    ${page && (narration.audioId || narration.online) ? `<details class="reading-narration"><summary>${dialogue ? '會話原聲' : '課文朗讀'}</summary><div class="narration-content"></div></details>` : ''}
    ${pages.length > 1 ? `<nav class="reader-pages" aria-label="本篇閱讀頁">
      ${pages.map(entry => `<a href="${lessonUrl(lesson.key, 'reading', `p-${entry.page}`)}"
        ${entry === page ? 'aria-current="page"' : ''}>原書第 ${html(entry.printedPage)} 頁</a>`).join('')}
      </nav>` : ''}
    ${pageId && !requested && page ? '<p class="course-note" role="status">找不到指定閱讀頁，已開啟本篇第一頁。</p>' : ''}
    ${page ? readerLayout(page) : '<p>原文尚待核對。</p>'}
    ${module.learningId ? '<details class="official-learning"><summary>課文繁中翻譯同理解練習</summary><div></div></details>' : ''}
    ${privateReadingDownloadControls}
    ${referenceLinks(lesson, pdf)}
  </section>`;
  const activityPanel = content.querySelector('.official-learning');
  activityPanel?.addEventListener('toggle', async () => {
    const root = activityPanel.querySelector('div');
    if (!activityPanel.open || root.hasChildNodes()) return;
    root.textContent = '正在載入課文練習…';
    try {
      const prepared = await Promise.all(pages.filter(entry => entry.readerId)
        .map(entry => entry === page ? pageData : fetchReaderPage(entry)));
      const practice = textbookPractice(await activities, prepared, lesson);
      if (!practice) throw new Error('Unavailable textbook practice');
      if (!media.isCurrent()) return;
      renderReadingPractice(root, practice, { official: true, mode: 'translation',
        vocabulary: media.vocabulary, accountId: media.getAccountId() });
    } catch {
      if (media.isCurrent()) root.textContent = '課文譯文及練習暫未能載入。';
    }
  });
  const narrationDetails = content.querySelector('.reading-narration');
  narrationDetails?.addEventListener('toggle', () => {
    if (!narrationDetails.open) {
      narrationDetails.querySelector('audio')?.pause();
      return;
    }
    const body = narrationDetails.querySelector('.narration-content');
    if (body.hasChildNodes()) return;
    if (narration.audioId) renderNarration(body, narration, media);
    else renderOnlineNarration(body, narration.online);
  });

  const required = [[module.assetId, 'application/pdf']];
  if (module.learningId) required.push([module.learningId, 'application/json']);
  if (module.learningId && narration.audioId) required.push([narration.audioId, 'audio/']);
  for (const entry of module.pages || []) {
    required.push([entry.assetId, 'image/']);
    if (entry.readerId) required.push([entry.readerId, 'application/json', entry]);
    if (entry.studyId) required.push([entry.studyId, 'application/json', entry]);
  }
  const refreshStatus = attachPrivateReadingDownload(content, required, media.isCurrent);
  if (page) {
    let imageRequest;
    const showScan = () => imageRequest ??= loadPageImage(content, page, media);
    const scan = content.querySelector('.reader-scan');
    scan.addEventListener('toggle', () => {
      if (!scan.open || page.readerId) return;
      void showScan();
    });
    await loadReader(content, page, media.isCurrent, activities, narration.audioId, pageData, showScan);
  }
  if (media.isCurrent()) await refreshStatus();
}

const privateReadingDownloadControls = `<div class="private-source-actions">
  <button type="button" id="download-private">準備本課閱讀離線副本</button></div>
  <p class="private-offline-status" id="private-offline-status" role="status">正在檢查閱讀離線副本…</p>`;

function attachPrivateReadingDownload(content, required, isCurrent) {
  const status = content.querySelector('#private-offline-status');
  const refreshStatus = async () => {
    const copies = await Promise.all(required.map(async ([id, type, sourcePage]) => {
      const response = await cachedPrivate(assetUrl(id));
      if (!response?.headers.get('Content-Type')?.startsWith(type)) return false;
      if (!sourcePage) return true;
      try {
        const value = await response.json();
        if (id !== sourcePage.studyId) return Boolean(readerBlocks(value, sourcePage));
        const original = await cachedPrivate(assetUrl(sourcePage.readerId));
        const blocks = original && readerBlocks(await original.json(), sourcePage);
        return Boolean(validateReaderStudy(value, sourcePage, blocks));
      } catch {
        return false;
      }
    }));
    if (!isCurrent()) return;
    status.textContent = copies.every(Boolean) ? '本課閱讀副本已可離線使用。'
      : copies.some(Boolean) ? '已儲存部分閱讀資料，整課閱讀副本尚未完成。'
        : '本課閱讀尚未準備離線副本。';
  };
  const button = content.querySelector('#download-private');
  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = '正在準備本課閱讀離線副本…';
    try {
      for (const [id, type] of required) await privateFetch(assetUrl(id), type);
      await refreshStatus();
    } catch {
      if (isCurrent()) status.textContent = '離線下載未完成，請保持本機服務連線後重試。';
    } finally {
      button.disabled = false;
    }
  });
  return refreshStatus;
}

function mountPrivateReadingSources(target, sourcePromise) {
  let active = true;
  const isCurrent = () => active && target.isConnected;
  void sourcePromise.then(source => {
    const reading = source?.reading;
    if (!isCurrent() || !reading?.pages?.length) return;
    const required = [];
    if (reading.learningId) required.push([reading.learningId, 'application/json']);
    if (source.listening?.audioId) required.push([source.listening.audioId, 'audio/']);
    for (const page of reading.pages) {
      if (page.readerId) required.push([page.readerId, 'application/json', page]);
      if (page.studyId) required.push([page.studyId, 'application/json', page]);
    }
    if (!required.length) return;
    target.innerHTML = privateReadingDownloadControls;
    void attachPrivateReadingDownload(target, required, isCurrent)();
  });
  return () => { active = false; };
}

function referenceLinks(lesson, original) {
  const guide = lesson.local.guide;
  if (!original && !guide) return '';
  return `<details class="course-references"><summary>資料來源</summary>
    <div class="private-source-actions">
      ${original ? `<a class="original-reference" href="${html(original)}" target="_blank" rel="noopener">課本原頁 ↗</a>` : ''}
      ${guide ? `<a href="${assetUrl(guide.assetId)}" target="_blank" rel="noopener">學習輔導用書 · 未核對 ↗</a>` : ''}
    </div>
  </details>`;
}

function savedNarrationRate() {
  let value = 1;
  try {
    const saved = Number(localStorage.getItem(NARRATION_RATE_KEY));
    if (NARRATION_RATES.includes(saved)) value = saved;
  } catch {}
  return value;
}

function initialiseNarrationRate(root, audio) {
  const rate = root.querySelector('.narration-rate select');
  const value = savedNarrationRate();
  rate.value = String(value);
  audio.defaultPlaybackRate = value;
  audio.playbackRate = value;
  audio.preservesPitch = true;
  rate.addEventListener('change', () => {
    const selected = Number(rate.value);
    audio.defaultPlaybackRate = selected;
    audio.playbackRate = selected;
    try { localStorage.setItem(NARRATION_RATE_KEY, String(selected)); } catch {}
  });
  audio.addEventListener('ratechange', () => {
    if (!NARRATION_RATES.includes(audio.playbackRate)) return;
    rate.value = String(audio.playbackRate);
    try { localStorage.setItem(NARRATION_RATE_KEY, rate.value); } catch {}
  });
}

function narrationControls(url, preload) {
  return `<audio controls preload="${preload}" src="${html(url)}">此瀏覽器未支援音訊播放。</audio>
    ${narrationRateControl()}`;
}

function narrationRateControl(id = 'narration-rate') {
  return `<label class="narration-rate" for="${id}">播放速度
      <select id="${id}">${NARRATION_RATES.map(rate => `<option value="${rate}">${rate}×</option>`).join('')}</select>
    </label>`;
}

function renderOnlineNarration(content, source) {
  const url = html(source.url);
  content.innerHTML = `<div class="online-narration">
    <p class="content-origin">課文朗讀 · 天天日文 · 需連線 · 未逐句核對</p>
    ${narrationControls(source.url, 'none')}
    <p class="course-note" role="status"></p>
    <a href="${url}" target="_blank" rel="noopener noreferrer">另開錄音 ↗</a>
  </div>`;
  const audio = content.querySelector('audio');
  initialiseNarrationRate(content, audio);
  const status = content.querySelector('[role="status"]');
  audio.addEventListener('error', () => {
    status.textContent = '暫時未能播放，請檢查網絡連線後再試，或另開錄音。';
  });
  audio.addEventListener('playing', () => { status.textContent = ''; });
}

async function renderNarration(content, module, media) {
  const label = module.kind === 'dialogue' ? '原課本會話原聲' : '原課本朗讀';
  content.innerHTML = `<p class="content-origin">${label} · 整段播放 · 未逐句核對</p>
    <p id="audio-status" role="status">正在載入音訊…</p><div id="private-audio"></div>`;
  const status = content.querySelector('#audio-status');
  try {
    const url = await media.load(module.audioId, 'audio/');
    if (!url) return;
    const player = content.querySelector('#private-audio');
    player.innerHTML = narrationControls(url, 'metadata');
    const audio = player.querySelector('audio');
    initialiseNarrationRate(player, audio);
    const showPlaybackError = () => {
      if (media.isCurrent()) status.textContent = '此錄音暫未能播放。';
    };
    audio.addEventListener('error', showPlaybackError, { once: true });
    const stored = await cachedPrivate(assetUrl(module.audioId));
    if (audio.error) showPlaybackError();
    else if (media.isCurrent()) status.textContent = stored ? '朗讀副本已可離線播放。' : '朗讀已載入，尚未儲存離線副本。';
  } catch {
    if (!media.isCurrent()) return;
    status.textContent = '音訊尚未下載，請連線本機服務後重試。';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = '重新載入錄音';
    retry.addEventListener('click', () => renderNarration(content, module, media), { once: true });
    status.after(retry);
  }
}

async function renderListening(content, module, media) {
  if (!module.audioId && module.online) {
    content.innerHTML = '<section class="original-section online-material"></section>';
    renderOnlineNarration(content.firstElementChild, module.online);
    return;
  }
  if (!module.audioId) {
    content.innerHTML = '<div class="course-empty"><h3>未有可確認的聽力音訊</h3><p>可先閱讀本課教材。</p></div>';
    return;
  }
  await renderNarration(content, module, media);
}

export function paintEarlyCourses(manifest, { year, lesson, getAccountId } = {}) {
  const panel = document.querySelector('#courses-view');
  if (!panel || !Array.isArray(manifest?.lessons)) return;
  const catalog = buildCatalog(manifest, [], null);
  const byKey = new Map(catalog.map(lesson => [lesson.key, lesson]));
  const recent = recentLessonStore(getAccountId || (() => ''));
  renderCoursesHome(panel, { catalog, byKey, recentEntries: recent.read(), year, lesson });
}

export async function initialiseCourseApp({ manifest, items, references, switchView, openReview,
  getReviewProgress, getDailyFlashcards, getFlashcardToday, getAccountId, isWorkbookScopeReady, restoreLibrary,
  localPreview, speak, getReading, intermediateReader, mountDiscovery }) {
  const coursesPanel = document.querySelector('#courses-view');
  const lessonPanel = document.querySelector('#lesson-view');
  const lessonHeading = document.querySelector('#lesson-route-heading');
  const lessonContent = document.querySelector('#lesson-route-content');
  const reviewRecovery = document.querySelector('#review-recovery');
  reviewRecovery?.insertAdjacentHTML('afterend', '<div data-review-listening-record></div>');
  const reviewListening = reviewRecovery?.nextElementSibling;
  const { reader, loadMetadata } = intermediateReader;
  const vocabulary = key => items.filter(item => item.type === 'vocabulary' && lessonKey(item) === key);
  reader.useCourse({ vocabulary, getReading });
  let practiceController;
  let listeningController;
  let challengeController;
  let unifiedReadingController;
  let studyController;
  let workbookScopeVersion = 0;
  const activeWorkbook = () => studyController && ['vocabulary', 'grammar'].includes(activeRoute?.module);
  lessonPanel.addEventListener('play', event => {
    if (event.target.tagName !== 'AUDIO') return;
    practiceController?.stop();
    for (const audio of lessonPanel.querySelectorAll('audio')) if (audio !== event.target) audio.pause();
  }, true);
  const remedialPanel = document.querySelector('#remedial-view');
  const metadata = await loadMetadata();
  if (localPreview) initialisePrivateTools(metadata?.lessons);
  const catalog = buildCatalog(manifest, items, metadata?.lessons);
  const byKey = new Map(catalog.map(lesson => [lesson.key, lesson]));
  const lessonIndex = new Map(catalog.map((lesson, index) => [lesson.key, index]));
  const recent = recentLessonStore(getAccountId);
  const remedial = createRemedialStore(getAccountId);
  const listeningReviewLessons = () => isWorkbookScopeReady?.() === false
    ? {} : readListeningReview(() => window.localStorage, getAccountId());
  const daily = createDailyReview({
    catalog, items, getReading, getAccountId, getDailyFlashcards, getFlashcardToday, speak,
    getRecentYear: () => byKey.get(recent.read()[0]?.key)?.schoolYear,
    getCorrections: () => remedial.read().state.correctedCards,
    isChallengeScopeReady:isWorkbookScopeReady,
    getListeningRevisitCount: day => weeklyListeningReview(listeningReviewLessons(), day)
  });
  let bank = null;
  let questionsById = null;
  function ensureBank() {
    if (bank) return bank;
    const legacy = buildQuestionBank(catalog, items);
    bank = buildRemedialBank(catalog, items, legacy);
    questionsById = new Map(bank.map(question => [question.id, question]));
    const byLesson = new Map();
    for (const q of bank) {
      if (!byLesson.has(q.lessonKey)) byLesson.set(q.lessonKey, []);
      byLesson.get(q.lessonKey).push(q);
    }
    for (const lesson of catalog) {
      const questions = byLesson.get(lesson.key) || [];
      const count = questions.length;
      Object.assign(lesson.modules.exercises, {
        available: count >= 5, count, review: count >= 5 ? 'unverified' : 'missing',
        evidence: '原創練習（AI 輔助），依據本課的學校詞彙、文法與例句編製。',
        ...(questions.some(question => question.exerciseType === 'context-cloze')
          ? {} : courseReview(lesson.key, 'exercises', questions))
      });
    }
    return bank;
  }
  for (const lesson of catalog) {
    const approx = lesson.modules.vocabulary.count + lesson.modules.grammar.count;
    Object.assign(lesson.modules.exercises, {
      available: approx >= 5, count: approx, review: approx >= 5 ? 'unverified' : 'missing',
      evidence: '原創練習（AI 輔助），依據本課的學校詞彙、文法與例句編製。'
    });
  }
  let objectUrls = [];
  let renderToken = 0;
  let activeRoute;
  let activeUrl;
  let contrastReturn;
  let resumeReaderPosition;
  let scrollFrame;

  function readerPosition() {
    const body = [...lessonPanel.querySelectorAll('.reader-body')].find(node => node.getClientRects().length);
    if (body?.getClientRects().length && body.getBoundingClientRect().top < window.innerHeight) {
      const selector = body.querySelector('[data-sentence-id]') ? '[data-sentence-id]' : '[data-block-id]';
      const target = [...body.querySelectorAll(selector)].find(node => node.getBoundingClientRect().bottom > 100);
      if (target) return target.dataset.sentenceId || target.dataset.blockId;
    }
    const paragraph = [...lessonPanel.querySelectorAll('[data-reading-position]')].find(node => {
      const bounds = node.getBoundingClientRect();
      return bounds.top < window.innerHeight && bounds.bottom > 100;
    });
    return paragraph?.dataset.readingPosition || null;
  }

  function rememberLesson(route, position = null) {
    if (!byKey.has(route.key) || route.module === 'reading' && route.mode === 'extension') return;
    recent.remember({ key: route.key, module: route.module, itemId: route.itemId, readerPosition: position });
  }

  function saveCoursePosition(link) {
    if (activeUrl !== location.href) return;
    if (activeRoute.view === 'courses') {
      const previous = readNavigation('courses');
      saveNavigation('courses', {
        scroll: window.scrollY,
        year: Number(coursesPanel.querySelector('[data-active-year]')?.dataset.activeYear),
        picked: coursesPanel.querySelector('[data-y13-home-select]')?.value,
        link: link?.getAttribute('href') || previous?.link,
        linkSection: link ? link.closest('[data-course-nav]')?.dataset.courseNav : previous?.linkSection,
        linkKind: link ? link.dataset.courseFocus : previous?.linkKind
      });
    }
    if (activeRoute.view === 'lesson') {
      const position = activeRoute.module === 'reading' ? readerPosition() : null;
      const previous = readNavigation('lesson');
      const exerciseFocus = activeRoute.module === 'exercises'
        ? link?.dataset.lessonExerciseLaunch || previous?.exerciseFocus : undefined;
      let grammarFocus = previous?.grammarFocus;
      if (activeRoute.module === 'grammar' && link) {
        const card = link.closest('article[id^="source-"]');
        grammarFocus = card && link.hasAttribute('data-lesson-grammar-link') ? {
          card: card.id,
          link: [...card.querySelectorAll('[data-lesson-grammar-link]')].indexOf(link),
          top: link.getBoundingClientRect().top
        } : undefined;
      }
      saveNavigation('lesson', { scroll: window.scrollY, readerPosition: position, exerciseFocus, grammarFocus });
      if (position && recent.read()[0]?.readerPosition !== position) rememberLesson(activeRoute, position);
    }
  }

  coursesPanel.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    resumeReaderPosition = link.dataset.resumeReader || null;
    saveCoursePosition(link);
  });
  document.addEventListener('click', event => {
    const link = event.target.closest('[data-review-trail-link]');
    if (!link || event.button !== 0 || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    contrastReturn = { url: location.href, href: link.href, scroll: scrollY, account: getAccountId() };
  });
  lessonPanel.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#/"]');
    if (link && !event.defaultPrevented && event.button === 0 && !event.ctrlKey
      && !event.metaKey && !event.shiftKey && !event.altKey) saveCoursePosition(link);
  });
  window.addEventListener('scroll', () => {
    clearTimeout(scrollFrame);
    const url = location.href;
    scrollFrame = setTimeout(() => { if (url === location.href) saveCoursePosition(); }, 100);
  }, { passive: true });
  const accountReaderActive = () => {
    const lesson = getIntermediateReadingLesson(activeRoute?.key);
    return !localPreview && lesson && !lesson.publicReader && activeRoute.module === 'reading'
      && activeRoute.mode !== 'extension';
  };
  window.addEventListener('pagehide', () => {
    saveCoursePosition();
    practiceController?.stop();
    listeningController?.dispose();
    listeningController = undefined;
    challengeController?.dispose();
    challengeController = undefined;
    unifiedReadingController?.dispose();
    unifiedReadingController = undefined;
    studyController?.dispose();
    studyController = undefined;
    reader.stop();
    if (accountReaderActive()) {
      ++renderToken;
      reader.show({ view: 'courses' });
    }
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted && activeRoute?.challenge) void navigate();
    if (event.persisted && activeRoute?.view === 'remedial') renderRemedial();
    if (event.persisted && activeRoute?.view === 'review') refreshDiagnosisRecovery();
    if (event.persisted && activeWorkbook()) studyController.refreshWorkbook?.();
    if (event.persisted && (accountReaderActive()
      || activeRoute?.module === 'reading' && activeRoute.mode === 'extension')) void navigate();
  });
  window.addEventListener('jp-study-account-changed', () => {
    workbookScopeVersion++;
    if (activeRoute?.view === 'courses') renderCourses(activeRoute);
    if (activeRoute?.view === 'review') { renderListeningReviews(); refreshDiagnosisRecovery(); }
    if (activeRoute?.view === 'remedial') renderRemedial();
    if (activeWorkbook() || listeningController || accountReaderActive() || (!localPreview && !isIntermediateReaderRoute(activeRoute)
        && ['reading', 'listening'].includes(activeRoute?.module))) void navigate();
  });
  window.addEventListener('jp-study-backup-scope-ready', () => {
    if (activeRoute?.challenge) { renderCourses(activeRoute); return; }
    if (activeWorkbook()) void navigate();
    if (['courses', 'review'].includes(activeRoute?.view)) renderListeningReviews();
    if (['review', 'remedial'].includes(activeRoute?.view)) refreshDiagnosisRecovery();
    if (activeRoute?.module === 'listening' && activeRoute.mode === 'retry' && listeningController) void navigate();
  });
  window.addEventListener('jp-study-backup-restored', () => {
    workbookScopeVersion++;
    if (activeRoute?.challenge) { renderCourses(activeRoute); return; }
    if (['courses', 'review'].includes(activeRoute?.view)) renderListeningReviews();
    if (['review', 'remedial'].includes(activeRoute?.view)) refreshDiagnosisRecovery();
    if (activeRoute?.module === 'listening' && activeRoute.mode === 'retry' && listeningController) void navigate();
  });
  window.addEventListener('jp-study-listening-review-changed', () => {
    if (['courses', 'review'].includes(activeRoute?.view)) renderListeningReviews();
  });
  window.addEventListener('storage', event => {
    if (activeRoute?.challenge && (event.key === null || event.key === intermediateChallengeKey(getAccountId()))) renderCourses(activeRoute);
    if ((event.key === null || event.key === listeningReviewKey(getAccountId()))
      && ['courses', 'review'].includes(activeRoute?.view)) renderListeningReviews();
    if ((event.key === null || event.key === remedial.key()) && activeRoute?.view === 'remedial') renderRemedial();
    else if ((event.key === null || [dailyStorageKey(getAccountId()), contrastStorageKey(getAccountId())].includes(event.key))
      && ['review', 'remedial'].includes(activeRoute?.view)) refreshDiagnosisRecovery();
    else if ((event.key === null || event.key === speakingStorageKey(getAccountId())) && activeRoute?.view === 'courses') renderSpeakingReviews();
    else if ((event.key === null || event.key === lessonWorkbookStorageKey(getAccountId())) && activeWorkbook()) studyController.refreshWorkbook?.();
  });
  window.addEventListener('jp-study-daily-materials-ready', () => {
    if (['review', 'remedial'].includes(activeRoute?.view)) refreshDiagnosisRecovery();
  });
  window.addEventListener('jp-study-contrast-transfer-changed', ({ detail }) => {
    if ((detail?.account || null) === (getAccountId() || null) && ['review', 'remedial'].includes(activeRoute?.view)) refreshDiagnosisRecovery();
  });
  window.addEventListener('focus', () => {
    if (['review', 'remedial'].includes(activeRoute?.view)) refreshDiagnosisRecovery();
  });
  window.addEventListener('jp-study-reference-loaded', event => {
    if (activeRoute?.module !== 'grammar' || activeRoute.key !== event.detail) return;
    const section = lessonPanel.querySelector('.lesson-references');
    if (!section) return;
    showReferences(section, activeRoute.key);
    const notice = lessonPanel.querySelector('[data-missing-source]');
    const source = notice && document.getElementById(`source-${activeRoute.itemId}`);
    if (source && section.contains(source)) {
      notice.remove();
      source.focus();
    }
  });

  function remedialReviewCards() {
    return getDailyFlashcards ? getDailyFlashcards() ?? {} : getReviewProgress().cards;
  }

  async function getChallengeAudio(challenge, signal) {
    const lesson = byKey.get(challenge.lesson);
    const metadata = getIntermediateReadingLesson(challenge.lesson)?.listening;
    if (!lesson || !metadata) return null;
    const request = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
    const valid = data => data?.version === 1 && (data.lessonKey ?? data.key) === lesson.key && data.trackLabel === metadata.trackLabel;
    let data;
    const dialogueId = lesson.modules.listening.dialogueId || lesson.local?.listening?.dialogueId;
    if (dialogueId) {
      data = await privateFetch(assetUrl(dialogueId), 'application/json', request).then(response => response.json()).catch(() => null);
    }
    if (!valid(data) && localPreview && !request.aborted) {
      data = await privateFetch(`/__local/dialogue/${lesson.key}.json`, 'application/json', request).then(response => response.json()).catch(() => null);
    }
    if (!valid(data) && metadata.publicListening && !request.aborted) {
      data = await fetch(metadata.publicListening, { cache:'no-cache', mode:'cors', credentials:'omit', signal:request })
        .then(response => response.ok ? response.json() : null).catch(() => null);
    }
    if (!valid(data) || request.aborted) return null;
    const question = data.part2?.sections?.flatMap(section => section.questions).find(item => item.id === challenge.sourceQuestion);
    const [range] = listeningReplayRanges(lesson.key, data, question);
    if (!range) return null;
    const audioId = localPreview && lesson.local?.dialogueAudioId;
    if (audioId) {
      const response = await privateFetch(assetUrl(audioId), 'audio/', request).catch(() => null);
      if (response && !request.aborted) return { range, url:URL.createObjectURL(await response.blob()) };
    }
    return metadata.url && !request.aborted ? { range, url:metadata.url } : null;
  }

  function renderCourses(route, position) {
    daily.unmount();
    challengeController?.dispose();
    challengeController = undefined;
    if (route.challenge) {
      challengeController = mountIntermediateChallenge(coursesPanel, {
        getAccountId, isReady:() => isWorkbookScopeReady?.() !== false, getAudio:getChallengeAudio
      });
      return;
    }
    renderCoursesHome(coursesPanel, {
      catalog, byKey, recentEntries: recent.read(),
      year: route.year || position?.year,
      lesson: position?.picked || route.lesson,
      showDiscover: !route.year
    });
    daily.mount(coursesPanel.querySelector('[data-daily]'));
    mountDiscovery?.(coursesPanel, { daily });
    if (!route.year) {
      coursesPanel.querySelector('[data-daily]')?.insertAdjacentHTML('afterend', '<div data-listening-reviews></div><div data-speaking-reviews></div>');
      renderListeningReviews();
      renderSpeakingReviews();
    }
  }

  function renderListeningReviews() {
    const container = coursesPanel.querySelector('[data-listening-reviews]');
    if (isWorkbookScopeReady?.() === false) {
      container?.replaceChildren();
      reviewListening?.replaceChildren();
      return;
    }
    const records = listeningReviewLessons();
    const weekly = weeklyListeningReview(records);
    const weeklyText = `近 7 日聽力重訪 ${weekly.visited} 課${weekly.retried ? `，其中 ${weekly.retried} 課重聽重答` : ''}`;
    const lessons = Object.entries(records)
      .filter(([key, record]) => byKey.has(key) && Object.keys(record.questions).length)
      .sort(([, a], [, b]) => b.updated - a.updated);
    const row = ([key, record]) => {
      const lesson = byKey.get(key);
      const metadata = getIntermediateReadingLesson(key)?.listening || getY3IntermediateListeningMeta(key)?.listening;
      const results = Object.values(record.questions);
      const correct = results.filter(result => result === 'correct').length;
      const reviewed = results.filter(result => result === 'retried').length;
      const pending = results.filter(requiresListeningRetry).length;
      const date = studyDay(new Date(record.updated));
      const url = lessonUrl(key, 'listening');
      return `<li><a href="${url}${pending ? '?mode=retry' : '?mode=activities'}"${pending ? ' data-listening-home-retry' : ''}>
        ${html(lessonLabel(lesson))}${metadata?.title ? ` · <span lang="ja">${html(metadata.title)}</span>` : ''}${pending ? ' · 開始重聽' : ' · 查看課本活動'}</a>
        <span><time datetime="${html(date)}">${html(date)}</time> · 課本活動已答 ${results.length} 題，答對 ${correct} 題${reviewed ? `，重聽後答對 ${reviewed} 題` : ''}，${pending} 題待重聽</span></li>`;
    };
    const expanded = container?.querySelector('details')?.open;
    if (container) container.innerHTML = lessons.length ? `<section class="speaking-review-home" aria-label="課堂聽力紀錄">
      <h2>課堂聽力紀錄</h2><p>${html(weeklyText)}</p><ul>${lessons.slice(0, 3).map(row).join('')}</ul>
      ${lessons.length > 3 ? `<details${expanded ? ' open' : ''}><summary>較早的聽力紀錄（${lessons.length - 3} 課）</summary><ul>${lessons.slice(3).map(row).join('')}</ul></details>` : ''}
    </section>` : '';
    if (reviewListening) {
      const open = reviewListening.querySelector('details')?.open;
      const pending = lessons.reduce((total, [, record]) => total + Object.values(record.questions).filter(requiresListeningRetry).length, 0);
      reviewListening.innerHTML = lessons.length ? `<details class="speaking-review-home"${open ? ' open' : ''}>
        <summary>課堂聽力紀錄 · ${pending ? `${pending} 題待重聽` : `${lessons.length} 課已有紀錄`}</summary>
        <p>${html(weeklyText)}</p>
        <ul>${lessons.map(row).join('')}</ul>
      </details>` : '';
    }
  }

  function renderSpeakingReviews() {
    const container = coursesPanel.querySelector('[data-speaking-reviews]');
    if (!container) return;
    const today = studyDay();
    const lessons = Object.entries(readSpeakingReviews(() => window.localStorage, getAccountId()))
      .filter(([key]) => byKey.has(key)).sort(([, a], [, b]) => a.due.localeCompare(b.due));
    container.innerHTML = lessons.length ? `<section class="speaking-review-home" aria-label="口說重練">
      <h2>口說重練</h2><ul>${lessons.map(([key, review]) => {
        const lesson = byKey.get(key);
        const title = getIntermediateReadingLesson(key)?.listening?.title;
        return `<li><a href="${lessonUrl(key, 'listening')}?mode=application">重練第 ${lesson.lesson} 課${title ? ` · <span lang="ja">${html(title)}</span>` : ''}</a>
          <span>${review.due <= today ? '可重練' : '已安排'} <time datetime="${html(review.due)}">${html(review.due)}</time> · ${review.missed.length} 個要點</span></li>`;
      }).join('')}</ul></section>` : '';
  }

  async function start(options = {}, expected) {
    const account = getAccountId();
    const result = await remedial.update(state => startSession(state, ensureBank(), {
      mode: 'practice', ...options, reviewCards: remedialReviewCards()
    }), expected);
    if (!result.applied || account !== getAccountId()) {
      if (activeRoute?.view === 'remedial') renderRemedial();
      return;
    }
    if (parseCourseRoute(location.hash).view !== 'remedial') {
      location.hash = '/remedial';
    } else {
      renderRemedial();
      remedialPanel.querySelector('#question-prompt')?.focus();
    }
  }

  function showReferences(section, key) {
    const related = references.filter(item => lessonKey(item) === key);
    section.innerHTML = related.length ? `<h3>學校補充資料</h3>
      <div class="course-material-list">${related.map(materialCard).join('')}</div>` : '';
  }

  async function renderLesson(route) {
    const lesson = byKey.get(route.key);
    const type = route.module;
    if (!lesson) {
      lessonHeading.replaceChildren();
      lessonContent.innerHTML = `<h1>找不到這課</h1>${backLink}`;
      return;
    }
    const lessonQuestions = type === 'exercises' ? ensureBank().filter(q => q.lessonKey === lesson.key && !q.exerciseType) : [];
    const startLessonExercises = (mode, trigger) => {
      saveCoursePosition(trigger);
      return start({ lessonKey: lesson.key, mode });
    };
    if (isIntermediateReaderRoute(route) && type === 'reading') {
      lessonHeading.replaceChildren();
      lessonContent.replaceChildren();
      return reader.documentTitle;
    }
    const intermediateLesson = getIntermediateReadingLesson(lesson.key);
    if (intermediateLesson && type === 'listening') {
      lessonHeading.replaceChildren();
      listeningController = renderIntermediateListening(lessonContent, {
        localPreview,
        lesson,
        metadata: intermediateLesson,
        module: lesson.modules.listening,
        getAccountId,
        isListeningScopeReady: isWorkbookScopeReady,
        initialTab: route.mode,
        assetUrl,
        privateFetch,
        openTools: () => document.querySelector('#open-tools-btn, [data-open-tools]')?.click() || document.querySelector('#tools-dialog')?.showModal?.(),
        applyRate: audio => {
          try {
            const saved = Number(localStorage.getItem(NARRATION_RATE_KEY));
            if (saved >= 0.5 && saved <= 2) audio.playbackRate = saved;
          } catch {}
        },
        getRate: () => {
          try { return Number(localStorage.getItem(NARRATION_RATE_KEY)) || 1; } catch { return 1; }
        }
      });
      return listeningController.focusTarget;
    }
    if (intermediateLesson && ['vocabulary', 'grammar', 'exercises'].includes(type)) {
      lessonHeading.replaceChildren();
      const records = type === 'exercises' ? [] : items.filter(item => item.type === type && lessonKey(item) === lesson.key);
      const grammarRecords = type === 'exercises' ? items.filter(item => item.type === 'grammar' && lessonKey(item) === lesson.key) : [];
      const relatedRefs = type === 'grammar' ? references.filter(item => lessonKey(item) === lesson.key) : [];
      studyController = renderIntermediateStudy(lessonContent, {
        lesson,
        metadata: intermediateLesson,
        type,
        records,
        grammarRecords,
        references: relatedRefs,
        lessonQuestions,
        reviewProgress: getReviewProgress(),
        itemId: route.itemId,
        getAccountId,
        isWorkbookScopeReady,
        getWorkbookScopeVersion: () => workbookScopeVersion,
        queueLessonCards: {
          read: id => daily.queueStatus(id, getAccountId()),
          key: () => dailyStorageKey(getAccountId()),
          add: (id, stillCurrent) => daily.setQueued(id, getAccountId(), true, stillCurrent)
        },
        openReview,
        startLessonExercises,
        openTools: () => document.querySelector('#open-tools-btn, [data-open-tools]')?.click() || document.querySelector('#tools-dialog')?.showModal?.(),
        savePosition: () => saveCoursePosition(),
        speak
      });
      return studyController.focusTarget;
    }
    if (type === 'reading') {
      lessonHeading.replaceChildren();
      const index = lessonIndex.get(lesson.key);
      unifiedReadingController = renderUnifiedReading(lessonContent, {
        lesson,
        catalog,
        extension: route.mode === 'extension',
        previousLesson: catalog[index - 1] || null,
        nextLesson: catalog[index + 1] || null,
        assetUrl,
        privateFetch,
        fetchPublicReading: async key => {
          const cached = getReading?.(`./data/reading/${key}.json`);
          if (cached?.key === key) return cached;
          const response = await fetch(`data/reading/${encodeURIComponent(key)}.json`);
          return response.ok ? response.json() : null;
        },
        openTools: () => document.querySelector('#open-tools-btn, [data-open-tools]')?.click() || document.querySelector('#tools-dialog')?.showModal?.(),
        getVocabulary: key => vocabulary(key),
        getAccountId,
        getRate: () => savedNarrationRate(),
        setRate: rate => {
          try { localStorage.setItem(NARRATION_RATE_KEY, String(rate)); } catch {}
        }
      });
      return unifiedReadingController.focusTarget;
    }
    if (isY13Lesson(lesson) && type === 'listening') {
      const y3ListeningMeta = getY3IntermediateListeningMeta(lesson.key);
      if (y3ListeningMeta) {
        lessonHeading.replaceChildren();
        listeningController = renderIntermediateListening(lessonContent, {
          localPreview,
          lesson,
          metadata: y3ListeningMeta,
          module: lesson.modules.listening,
          useY13Header: true,
          catalog,
          getAccountId,
          isListeningScopeReady: isWorkbookScopeReady,
          initialTab: route.mode,
          assetUrl,
          privateFetch,
          openTools: () => document.querySelector('#open-tools-btn, [data-open-tools]')?.click() || document.querySelector('#tools-dialog')?.showModal?.(),
          applyRate: audio => {
            try {
              const saved = Number(localStorage.getItem(NARRATION_RATE_KEY));
              if (saved >= 0.5 && saved <= 2) audio.playbackRate = saved;
            } catch {}
          },
          getRate: () => {
            try { return Number(localStorage.getItem(NARRATION_RATE_KEY)) || 1; } catch { return 1; }
          }
        });
        return listeningController.focusTarget;
      }
    }
    if (isY13Lesson(lesson) && ['vocabulary', 'grammar', 'listening', 'exercises'].includes(type)) {
      lessonHeading.replaceChildren();
      const index = lessonIndex.get(lesson.key);
      const records = (type === 'vocabulary' || type === 'grammar')
        ? items.filter(item => item.type === type && lessonKey(item) === lesson.key)
        : [];
      const relatedRefs = type === 'grammar' ? references.filter(item => lessonKey(item) === lesson.key) : [];
      const module = lesson.modules[type];
      const mountListening = type === 'listening' ? async content => {
        const token = renderToken;
        const media = {
          isCurrent: () => token === renderToken,
          getAccountId,
          vocabulary: vocabulary(lesson.key),
          async load(id, mediaType) {
            const response = await privateFetch(assetUrl(id), mediaType);
            const blob = await response.blob();
            if (!media.isCurrent()) return null;
            const url = URL.createObjectURL(blob);
            objectUrls.push(url);
            return url;
          }
        };
        if (module.online?.shared) {
          if (media.isCurrent()) content.insertAdjacentHTML('beforeend',
            `<p><a class="y13-link-btn" href="${lessonUrl(lesson.key, 'reading')}">睇課文及播放本段 →</a></p>`);
          return;
        }
        if (!lesson.reading) {
          await renderListening(content, module, media);
          return;
        }
        const dialogue = lesson.local.reading?.kind === 'dialogue'
          && lesson.local.reading.pages.some(page => page.readerId);
        const original = isIntermediateLesson(lesson) && Boolean(module.audioId || module.online || dialogue);
        const practicePlaceholder = '<div class="lesson-reading-practice"><p role="status">正在載入本課練習…</p></div>';
        content.innerHTML = `${original ? '<div class="lesson-original"></div>' : ''}${practicePlaceholder}`;
        const originalView = content.querySelector('.lesson-original');
        const practiceView = content.querySelector('.lesson-reading-practice');
        const loadPractice = async () => {
          try {
            let practice = validateReadingPractice(getReading?.(lesson.reading), lesson.key);
            if (!practice) {
              const response = await fetch(lesson.reading, { cache: 'no-cache' });
              if (!response.ok) throw new Error('Missing reading lesson');
              practice = validateReadingPractice(await response.json(), lesson.key);
            }
            if (!practice) throw new Error('Invalid reading lesson');
            if (!media.isCurrent()) return;
            practiceController = renderReadingPractice(practiceView, practice, {
              mode: route.mode,
              listening: true,
              vocabulary: media.vocabulary,
              accountId: getAccountId(),
              speak: speak && (text => {
                content.querySelectorAll('audio').forEach(audio => audio.pause());
                return speak(text);
              })
            });
          } catch {
            if (media.isCurrent()) practiceView.innerHTML = '<p class="course-note" role="status">暫時未能載入本課練習。</p>';
          }
        };
        await Promise.all([
          loadPractice(),
          originalView && (dialogue ? renderReading(originalView, lesson, media, route.itemId)
            : renderListening(originalView, module, media))
        ]);
      } : undefined;

      studyController = renderY13Study(lessonContent, {
        lesson,
        catalog,
        previousLesson: catalog[index - 1] || null,
        nextLesson: catalog[index + 1] || null,
        type,
        records,
        references: relatedRefs,
        itemId: route.itemId,
        openReview,
        openTools: () => document.querySelector('#open-tools-btn, [data-open-tools]')?.click() || document.querySelector('#tools-dialog')?.showModal?.(),
        savePosition: () => saveCoursePosition(),
        speak,
        startLessonExercises,
        originalExerciseCount: lessonQuestions.length,
        localPreview,
        assetUrl,
        privateFetch,
        mountListening
      });
      return studyController.focusTarget;
    }
    const module = lesson.modules[type];
    const index = lessonIndex.get(lesson.key);
    const neighbour = (other, label) => other ? `<a href="${lessonUrl(other.key, type)}">${label}<small>${html(lessonLabel(other))}</small></a>` : '';
    lessonHeading.innerHTML = `<a class="back-link" href="${courseUrl(lesson.schoolYear, lesson.key)}">← 第 ${lesson.schoolYear} 學年</a>
      <header class="course-heading"><p class="eyebrow">${html(lesson.book)} · 第 ${lesson.schoolYear} 學年</p>
      <h1>第 ${lesson.lesson} 課</h1></header>
    <nav class="lesson-modules" aria-label="本課學習活動">
      ${lessonModuleEntries(lesson).map(([key, name]) => `<a href="${lessonUrl(lesson.key, key)}" ${key === type ? 'aria-current="page"' : ''}>
        ${name}</a>`).join('')}
    </nav>
    <div class="module-heading"><h2>${html(module.title || moduleLabelFor(lesson, type))}</h2></div>
    ${module.evidence ? `<p class="course-note">${html(module.evidence)}</p>` : ''}`;
    lessonContent.innerHTML = `<div id="lesson-module-content"></div>
    <footer class="lesson-footer">
      ${type !== 'exercises' && lesson.modules.exercises.available ? `<a href="${lessonUrl(lesson.key, 'exercises')}">用五題重溫這課 →</a>` : ''}
      <button type="button" id="open-lesson-cards">本課溫習卡</button>
    </footer>
    <nav class="lesson-neighbours" aria-label="按教材次序轉課">
      ${neighbour(catalog[index - 1], '← 上一課')}${neighbour(catalog[index + 1], '下一課 →')}
    </nav>`;
    lessonPanel.querySelector('#open-lesson-cards').addEventListener('click', () => openReview(lesson, type));
    const content = lessonPanel.querySelector('#lesson-module-content');
    if (type === 'vocabulary' || type === 'grammar') {
      const records = items.filter(item => item.type === type && lessonKey(item) === lesson.key);
      content.innerHTML = `<p class="content-origin">學校教材 · ${module.count} 項</p>
        <div class="course-material-list">${records.map(materialCard).join('')}</div>
        ${type === 'grammar' ? '<div class="lesson-references"></div>' : ''}`;
      if (type === 'grammar') showReferences(content.querySelector('.lesson-references'), lesson.key);
      content.addEventListener('click', event => {
        const button = event.target.closest('[data-material-review]');
        if (!button) return;
        saveCoursePosition();
        openReview(lesson, type, button.dataset.materialReview);
      });
      if (route.itemId) {
        const source = document.getElementById(`source-${route.itemId}`);
        if (source && content.contains(source)) return source;
        content.insertAdjacentHTML('afterbegin', '<p class="course-note" role="status" data-missing-source>這課暫未找到指定項目，可查看下方教材。</p>');
      }
      return;
    }
    if (type === 'exercises') {
      content.innerHTML = lessonExerciseChoices({ available: module.available, originalCount: lessonQuestions.length })
        + (isIntermediateLesson(lesson) && lesson.reading ? `<p><a href="${lessonUrl(lesson.key, 'reading')}?mode=questions">做本課閱讀理解 →</a></p>` : '');
      bindLessonExerciseLaunches(content, startLessonExercises);
      return;
    }

    const token = renderToken;
    const media = {
      isCurrent: () => token === renderToken,
      getAccountId,
      vocabulary: vocabulary(lesson.key),
      async load(id, mediaType) {
        const response = await privateFetch(assetUrl(id), mediaType);
        const blob = await response.blob();
        if (!media.isCurrent()) return null;
        const url = URL.createObjectURL(blob);
        objectUrls.push(url);
        return url;
      }
    };
    if (type === 'listening' && module.online?.shared) {
      if (media.isCurrent()) content.insertAdjacentHTML('beforeend',
        `<p><a href="${lessonUrl(lesson.key, 'reading')}">睇課文及播放本段 →</a></p>`);
      return;
    }
    if (!lesson.reading) {
      if (type === 'reading') await renderReading(content, lesson, media, route.itemId);
      if (type === 'listening') await renderListening(content, module, media);
      return;
    }
    const dialogue = type === 'listening' && lesson.local.reading?.kind === 'dialogue'
      && lesson.local.reading.pages.some(page => page.readerId);
    const original = type === 'reading'
      ? Boolean(module.pages?.some(page => page.readerId))
      : Boolean(module.audioId || module.online || dialogue);
    const practicePlaceholder = '<div class="lesson-reading-practice"><p role="status">正在載入本課練習…</p></div>';
    content.innerHTML = `${original ? '<div class="lesson-original"></div>' : ''}
      ${practicePlaceholder}
      ${type === 'reading' && !original
        ? referenceLinks(lesson, module.assetId && assetUrl(module.assetId)) : ''}`;
    const originalView = content.querySelector('.lesson-original');
    const practiceView = content.querySelector('.lesson-reading-practice');
    const loadPractice = async () => {
      try {
        let practice = validateReadingPractice(getReading?.(lesson.reading), lesson.key);
        if (!practice) {
          const response = await fetch(lesson.reading, { cache: 'no-cache' });
          if (!response.ok) throw new Error('Missing reading lesson');
          practice = validateReadingPractice(await response.json(), lesson.key);
        }
        if (!practice) throw new Error('Invalid reading lesson');
        if (!media.isCurrent()) return;
        practiceController = renderReadingPractice(practiceView, practice, {
          mode: route.mode,
          listening: type === 'listening',
          vocabulary: media.vocabulary,
          accountId: getAccountId(),
          speak: speak && (text => {
            content.querySelectorAll('audio').forEach(audio => audio.pause());
            return speak(text);
          })
        });
      } catch {
        if (media.isCurrent()) practiceView.innerHTML = '<p class="course-note" role="status">暫時未能載入本課練習。</p>';
      }
    };
    await Promise.all([
      loadPractice(),
      originalView && (type === 'reading' || dialogue ? renderReading(originalView, lesson, media, route.itemId)
        : renderListening(originalView, module, media))
    ]);
  }

  const remedialGradeText = answer => ({
    recall: '獨立答中',
    recognition: '看選項後答中',
    incorrect: '選項答錯'
  })[answer.kind] ?? (answer.correct ? '答對了' : '答錯');

  const remedialMeaningOnly = (question, attempt) => question.id === 'context-v1-y4-l5-g005'
    && matchesStudyAnswer(attempt, ['行きの', 'いきの', 'ゆきの', '香港行きの便']);

  const remedialMeaningNote = '<p class="course-note"><b>意思相符、未用指定形式</b>「香港行きの便」是自然說法。這題練用表示方向的助詞加「の」，下次仍可重試這個形式。</p>';

  function questionFeedback(question, answer, index, attempt) {
    const lesson = byKey.get(question.lessonKey);
    const source = lessonUrl(question.lessonKey, question.module, question.sourceId);
    const example = lessonUrl(question.lessonKey, question.exampleModule, question.exampleSourceId);
    const model = questionOptionText(question, question.options.find(option => option.id === question.answerId));
    const explanation = explanationFor(question);
    const transfer = question.exerciseType ? `<p>${html(question.transfer
      || `換一個人物或場合，用${question.module === 'grammar' ? '同一個句型' : '這個詞'}說一句自己的日文。`)}</p>` : '';
    const evidence = `<blockquote class="feedback-example">${studyQuestionExampleHtml(question)}</blockquote>
      ${transfer}<div class="feedback-links"><a href="${source}">回看 ${html(lessonLabel(lesson))} · ${MODULES[question.module]} →</a>
      ${example === source ? '' : `<a href="${example}">查看教材例句 →</a>`}</div>`;
    const next = `<button type="button" class="course-primary" id="next-question">${index === 4 ? '查看五題結果' : '下一題'}</button>`;
    const selfCheck = '<button type="button" id="remedial-compare">我的原答意思相同</button>';
    const selfChecked = '<p>已記下你的自評：原先的答案意思相同。</p>';
    const typedAnswer = attempt ? `<p>你看選項前的答案：${html(attempt)}</p>` : '';
    const meaningOnly = remedialMeaningOnly(question, attempt);
    if (answer.kind === 'recall' || answer.kind === 'recognition') {
      const recalled = answer.kind === 'recall';
      const brief = explanation.match(/^.+?[。！？](?![」』])/u)?.[0] ?? explanation;
      const rest = explanation.slice(brief.length).trim();
      const difference = attempt && normalizeTyped(attempt) !== normalizeTyped(model);
      return `<div class="question-feedback remedial-compact-feedback ${recalled ? 'remedial-recalled' : 'remedial-recognized'}">
        <h3 id="question-feedback-title" tabindex="-1">${remedialGradeText(answer)} · <span data-grammar-context="answer">${html(recalled ? attempt || model : model)}</span></h3>
        ${recalled ? '' : `${typedAnswer}${meaningOnly ? remedialMeaningNote : '<p class="course-note">待重試 · 下次先試獨立作答。</p>'}`}
        ${feedbackExplanation(brief)}
        <div class="remedial-feedback-actions">${next}${!recalled && attempt && !answer.selfChecked && !meaningOnly ? selfCheck : ''}</div>
        ${!recalled && answer.selfChecked ? selfChecked : ''}
        <details class="remedial-evidence"><summary>查看完整例句及教材來源</summary>
          ${recalled && difference ? `<p>參考寫法：<span data-grammar-context="answer">${html(model)}</span></p>` : ''}
          ${feedbackExplanation(rest)}${evidence}
        </details>
      </div>`;
    }
    return `<div class="question-feedback" ${answer.correct ? '' : 'data-incorrect'}>
      <h3 id="question-feedback-title" tabindex="-1">${remedialGradeText(answer)}</h3>
      <p>參考答案：<span data-grammar-context="answer">${html(model)}</span></p>
      ${typedAnswer}
      ${answer.kind && answer.kind !== 'recall' ? `<p>這題會留在補弱名單，下次再試獨立作答。</p>
        ${attempt ? (meaningOnly ? remedialMeaningNote : answer.selfChecked ? selfChecked
          : `<p>如果你的答案只是寫法不同，請對照意思，再記下自評。</p>${selfCheck}`) : ''}` : ''}
      ${feedbackExplanation(explanation)}${evidence}${next}
    </div>`;
  }

  function renderContrastRecovery() {
    if (isWorkbookScopeReady?.() === false) return '';
    const account = getAccountId();
    const today = studyDay();
    const tomorrow = addStudyDays(today, 1);
    const records = createContrastReview(contrastScope(account)).pending();
    const dates = date => date <= today ? '今日可重練' : date === tomorrow ? '明日重練'
      : `${Number(date.slice(5, 7))} 月 ${Number(date.slice(8))} 日重練`;
    const entries = contrastTrails.flatMap(trail => {
      const questions = trail.questions.flatMap(({ id }, index) => {
        const due = records[trail.id]?.[id];
        return due ? [{ due, label: `${trail.forms} · 第 ${index + 1} 題`,
          href: `#/courses?trail=${trail.id}&question=${encodeURIComponent(id)}` }] : [];
      });
      if (!questions.length) return [];
      questions.sort((a, b) => a.due.localeCompare(b.due));
      const { due, href } = questions[0];
      return [{ due, href, label: trail.forms, action: questions.length > 1 ? '先練 1 題' : '再辨析',
        scope: [...new Set(contrastSummaryCues[trail.id]?.map(([, label]) => label))].sort().join('、'),
        timing: `${dates(due)} ${questions.filter(question => question.due === due || due <= today && question.due <= today).length} 題`, more: questions }];
    });
    const transfers = readContrastTransferQueue(account).map(({ due, href, label }) => ({
      due, href, label: 'たら · 情境試答', detailLabel: label, action: '再試說法', timing: dates(due), more: []
    }));
    const pending = [...entries, ...transfers].sort((a, b) => a.due.localeCompare(b.due));
    if (!pending.length) return '';
    const first = pending[0];
    const other = [...first.more.slice(1), ...pending.slice(1).flatMap(entry => entry.more.length ? entry.more : [entry])];
    const otherLabel = `其他 ${other.length} ${other.some(entry => entry.detailLabel) ? '項' : '題'}`;
    const link = (href, copy, extra = '') => `<a href="${html(href)}" data-review-trail-link ${extra}>${copy}</a>`;
    return `<div class="review-contrast-pending">${link(first.href,
      `<span><strong>${html(first.label)}</strong><small>${html(first.timing)}</small></span><b>${first.action} <span aria-hidden="true">→</span></b>`,
      'class="review-recovery-link"')}${other.length ? `<details><summary>${otherLabel}</summary><ul>
        ${first.scope ? `<li class="review-contrast-scope">辨析範圍：${html(first.scope)}</li>` : ''}${other.map(entry =>
        `<li>${link(entry.href, `<b>${html(entry.detailLabel || entry.label)}</b><small>${html(dates(entry.due))}</small>`)}</li>`).join('')}</ul></details>` : ''}</div>`;
  }

  function refreshDiagnosisRecovery() {
    const inReview = activeRoute?.view === 'review';
    const region = inReview ? reviewRecovery : remedialPanel.querySelector('[data-remedial-recovery]');
    if (!region) return;
    const recovery = daily.diagnosisRecovery(getAccountId());
    const href = '#/courses?daily=diagnosis-recovery';
    let output = '';
    if (recovery) {
      const status = `${recovery.count} 項${recovery.resume ? '未完成' : '待重練'}`;
      const title = recovery.formOnly ? '程度檢查 · 指定句型' : '程度檢查錯題';
      if (inReview) output = `<a id="review-diagnosis-recovery" class="review-recovery-link" data-review-daily-link href="${href}">
        <span><strong>${title}</strong><small>${status}</small></span><b>${recovery.resume ? '繼續重練' : recovery.formOnly ? '重練句型' : '重練抽查題'} <span aria-hidden="true">→</span></b></a>`;
      else {
        output = `<section class="remedial-recovery-list" aria-labelledby="remedial-recovery-title">
          <h2 id="remedial-recovery-title">${title} <small>${status}</small></h2>
          <ul>${recovery.items.map(({ skill, lesson }) => `<li><b>${html(skill)}</b>${lesson ? `<small>${html(lesson)}</small>` : ''}</li>`).join('')}</ul>
          <a id="remedial-diagnosis-recovery" data-remedial-daily-link class="course-primary" href="${href}">${recovery.actionLabel} <span aria-hidden="true">→</span></a></section>`;
      }
    }
    output += renderContrastRecovery();
    region.hidden = !output;
    if (region.innerHTML !== output) region.innerHTML = output;
  }

  function renderRemedial() {
    ensureBank();
    const snapshot = remedial.read();
    const session = snapshot.state;
    const active = session.session?.ids.every(id => questionsById.has(id)) ? session.session : null;
    const heading = `<div class="pillar-switcher" role="navigation" aria-label="溫習功能切換">
      <button type="button" data-sub-view="review">閃卡溫習</button>
      <button type="button" class="active" data-sub-view="remedial" aria-current="page">五題補弱</button>
    </div><header class="course-heading"><p class="eyebrow">原創練習 · AI 輔助</p>
      <h1 tabindex="-1">五題快速補弱</h1></header>`;
    const wrongCount = Object.keys(session.wrong).filter(id => questionsById.has(id)).length;
    const reviewCards = remedialReviewCards();
    const hasReviewFault = bank.some(({ sourceId }) => reviewCards[sourceId]?.status === 'incorrect'
      && session.correctedCards[sourceId] !== (reviewCards[sourceId].lastReviewed || ''));
    if (!active || active.finished) {
      const grades = Object.values(active?.answers ?? {});
      const count = kind => grades.filter(grade => grade.kind === kind).length;
      const tracked = grades.filter(grade => grade.kind).length;
      const previousGrades = grades.length - tracked;
      const results = active?.finished ? `<article class="remedial-result"><h2 tabindex="-1">完成五題</h2>
        ${tracked ? `<p><b>獨立答中 ${count('recall')} 題</b> · 看選項後答中 ${count('recognition')} 題 · 選項答錯 ${count('incorrect')} 題${previousGrades ? ` · 舊記錄 ${previousGrades} 題` : ''}</p>`
          : `<p><b>${grades.filter(answer => answer.correct).length} / 5</b> 答對</p>`}
        ${active.lessonKey && grades.some(grade => grade.kind && grade.kind !== 'recall')
          ? '<button type="button" id="retry-lesson-recall">重試本課未能獨立答中的題目</button>' : ''}
        <ol>${active.ids.map(id => {
          const question = sessionQuestion(questionsById.get(id), active);
          const grade = active.answers[id];
          const meaningOnly = remedialMeaningOnly(question, active.attempts?.[id]);
          return `<li data-grammar-lesson-key="${question.lessonKey}" data-grammar-source-id="${html(question.sourceId)}">${remedialGradeText(grade)}${meaningOnly ? '（意思相符、指定形式待重試）' : grade.selfChecked ? '（自評原答意思相同）' : ''} · <span data-grammar-context="question">${html(questionPromptText(question))}</span>
          <p>正確答案 · <span data-grammar-context="answer">${html(questionOptionText(question, question.options.find(option => option.id === question.answerId)))}</span></p>
          ${feedbackExplanation(explanationFor(question))}
          ${studyQuestionExampleHtml(question)}
          <a href="${lessonUrl(question.lessonKey, question.module, question.sourceId)}">${html(lessonLabel(byKey.get(question.lessonKey)))}</a></li>`;
        }).join('')}</ol></article>` : '';
      remedialPanel.innerHTML = `${heading}${active?.lessonKey ? '' : '<div data-remedial-recovery hidden></div>'}${results}<div class="remedial-start">
        <h2>選擇練習方式</h2>
        <button type="button" class="course-primary" id="start-quick">開始跨學年五題</button>
        ${wrongCount || hasReviewFault ? '<button type="button" id="start-wrong">跨學年補弱題優先</button>' : ''}
        <button type="button" id="start-original">用原有選擇題練習${active?.lessonKey ? '（本課）' : ''}</button>
        <p>五題補弱錯題 ${wrongCount} 題 · 已完成 ${session.completed} 組</p>
        <p class="course-note">補弱會優先重試未能獨立答中的題目，亦會參考答錯的溫習卡。少於五題時會加上補充溫習。</p>
      </div>${closeNote}`;
      if (active?.finished) updatePracticeGrammar(remedialPanel, null, '[data-grammar-context]', {
        keyFor: element => element.closest('[data-grammar-lesson-key]')?.dataset.grammarLessonKey,
        toggleHost: remedialPanel.querySelector('.remedial-result')
      });
      else clearPracticeGrammar(remedialPanel);
      remedialPanel.querySelector('#start-quick').addEventListener('click', () => start({}, snapshot));
      remedialPanel.querySelector('#start-wrong')?.addEventListener('click', () => start({ wrongOnly: true }, snapshot));
      remedialPanel.querySelector('#retry-lesson-recall')?.addEventListener('click',
        () => start({ wrongOnly: true, lessonKey: active.lessonKey }, snapshot));
      remedialPanel.querySelector('#start-original').addEventListener('click',
        () => start({ mode: 'original', lessonKey: active?.lessonKey }, snapshot));
    } else {
      const question = sessionQuestion(questionsById.get(active.ids[active.index]), active);
      const answer = active.answers[question.id];
      const lesson = byKey.get(question.lessonKey);
      const revealed = answer || active.mode !== 'practice' || Object.hasOwn(active.attempts, question.id);
      const contextual = Boolean(question.exerciseType);
      const kind = active.supplementIds.includes(question.id) ? '補充溫習' : active.wrongOnly ? '錯題重試' : '原創題';
      remedialPanel.innerHTML = `${heading}<article class="remedial-card">
        <div class="remedial-meta"><b>第 ${active.index + 1} / 5 題</b><span>${kind}</span></div>
        <p>${html(lessonLabel(lesson))} · ${MODULES[question.module]}</p>
        <h2 id="question-prompt" tabindex="-1" data-grammar-context="question"${contextual ? ' lang="ja"' : ''}>${html(contextual ? question.sentence : questionPromptText(question))}</h2>
        ${contextual ? `<p>${html(question.cue)}</p>` : ''}
        ${revealed ? (answer?.kind === 'recall' || answer?.kind === 'recognition' ? '' : `${answer ? '' : remedialMeaningOnly(question, active.attempts?.[question.id])
          ? remedialMeaningNote : '<p class="course-note">現在看選項作答。答中後，這題仍會留待獨立重試。</p>'}
        <div class="question-options" role="group" aria-labelledby="question-prompt">${question.options.map(option => {
          const type = !answer ? '' : option.id === question.answerId ? 'option-correct' : option.id === answer.answerId ? 'option-wrong' : '';
          if (answer && isIntermediateLesson(lesson)) {
            return `<div class="question-option-reviewed ${type}"><span data-grammar-context="answer">${html(questionOptionText(question, option))}</span>
              ${type === 'option-correct' ? ' ✓' : ''}</div>`;
          }
          return `<button type="button" data-answer="${option.id}" ${answer ? 'disabled' : ''} class="${type}">${html(questionOptionText(question, option))}
            ${type === 'option-correct' ? ' ✓' : ''}</button>`;
        }).join('')}</div>`) : `<form id="remedial-attempt">
          <p><label for="remedial-recall">${contextual ? '先寫出空格應填的日文。' : '先寫下答案。'}${question.blankCount > 1 ? '不同答案可用斜線或空格分開。' : ''}</label></p>
          <textarea id="remedial-recall" rows="2" maxlength="300" spellcheck="false"></textarea>
          <button type="submit" class="course-primary" id="check-remedial-recall">核對答案</button>
          <button type="submit" id="reveal-remedial-options">顯示選項</button>
          <p class="course-note">寫法符合參考答案會計作獨立答中。其他寫法可在解說中對照意思。</p>
        </form>`}
        ${answer ? questionFeedback(question, answer, active.index, active.attempts?.[question.id]) : ''}
      </article>
      <button type="button" id="new-remedial-session">另開一組跨年五題</button>${closeNote}`;
      if (answer) updatePracticeGrammar(remedialPanel, question.lessonKey, '[data-grammar-context]', {
        toggleHost: remedialPanel.querySelector('.remedial-card'), sourceId: question.sourceId
      });
      else clearPracticeGrammar(remedialPanel);
      const practiceAccount = getAccountId();
      function gradeAndRender(result, focus) {
        const grade = result.state.session?.answers[question.id];
        if (result.applied && grade && practiceAccount === getAccountId()) {
          window.dispatchEvent(new CustomEvent('jp-study-remedial-attempt', {
            detail: { account: practiceAccount, sourceId: question.sourceId, questionId: question.id, at: Date.now() }
          }));
        }
        if (result.applied && grade && practiceAccount === getAccountId()
          && (grade.kind !== 'recognition' || active.mode === 'practice')) {
          window.dispatchEvent(new CustomEvent('jp-study-daily-remedial-grade', {
            detail: { account: practiceAccount, sourceId: question.sourceId, questionId: question.id, correct: grade.kind === 'recall', at: Date.now(),
              hint: clarifiedSourceExample(question.exampleSourceId, question.example)?.ja }
          }));
        }
        if (activeRoute?.view !== 'remedial' || practiceAccount !== getAccountId()) return;
        renderRemedial();
        if (result.applied) remedialPanel.querySelector(grade ? '#question-feedback-title' : focus)?.focus();
        if (result.applied && (grade?.kind === 'recall' || grade?.kind === 'recognition')) {
          remedialPanel.querySelector('#next-question')?.scrollIntoView({ block: 'nearest' });
        }
      }
      remedialPanel.querySelector('#remedial-attempt')?.addEventListener('submit', async event => {
        event.preventDefault();
        const input = event.target.querySelector('#remedial-recall');
        if (!input.value.trim() && event.submitter?.id === 'check-remedial-recall') return input.focus();
        const result = await remedial.update(state => submitRecall(state, ensureBank(), input.value, remedialReviewCards()), snapshot);
        gradeAndRender(result, '[data-answer]');
      });
      remedialPanel.querySelectorAll('[data-answer]').forEach(button => button.addEventListener('click', async () => {
        const result = await remedial.update(state => submitAnswer(state, ensureBank(), button.dataset.answer,
          remedialReviewCards(), { recallRequired: true }), snapshot);
        gradeAndRender(result);
      }));
      remedialPanel.querySelector('#remedial-compare')?.addEventListener('click', async () => {
        const result = await remedial.update(confirmRemedialComparison, snapshot);
        if (activeRoute?.view !== 'remedial' || practiceAccount !== getAccountId()) return;
        renderRemedial();
        if (result.applied) remedialPanel.querySelector('#question-feedback-title')?.focus();
      });
      remedialPanel.querySelector('#next-question')?.addEventListener('click', async () => {
        const result = await remedial.update(nextQuestion, snapshot);
        if (activeRoute?.view !== 'remedial' || practiceAccount !== getAccountId()) return;
        renderRemedial();
        if (result.applied) remedialPanel.querySelector('#question-prompt, .remedial-result h2')?.focus();
      });
      remedialPanel.querySelector('#new-remedial-session').addEventListener('click', () => start({}, snapshot));
    }
    refreshDiagnosisRecovery();
    remedialPanel.querySelector('#remedial-storage-status').textContent = snapshot.available
      ? '補弱練習進度儲存在此瀏覽器。' : '瀏覽器未能儲存補弱進度，重新載入後可能遺失。';
  }

  async function navigate() {
    clearPracticeGrammar(remedialPanel);
    const route = parseCourseRoute(location.hash);
    if (route.view === 'courses') route.challenge = new URLSearchParams(location.hash.split('?')[1]).get('challenge') === 'intermediate';
    if (route.view !== 'courses') daily.unmount();
    const previous = activeRoute;
    const token = ++renderToken;
    practiceController?.stop();
    practiceController = undefined;
    listeningController?.dispose();
    listeningController = undefined;
    challengeController?.dispose();
    challengeController = undefined;
    unifiedReadingController?.dispose();
    unifiedReadingController = undefined;
    studyController?.dispose();
    studyController = undefined;
    activeRoute = route;
    activeUrl = location.href;
    const position = readNavigation(route.view);
    const resume = resumeReaderPosition;
    resumeReaderPosition = null;
    const preserveEarlyReader = !previous && reader.root && !reader.root.hidden
      && isIntermediateReaderRoute(route) && route.module === 'reading';
    const readerReady = reader.show(route);
    lessonPanel.querySelectorAll('audio').forEach(audio => {
      if (!reader.root?.contains(audio)) audio.pause();
    });
    objectUrls.forEach(url => URL.revokeObjectURL(url));
    objectUrls = [];
    const view = route.view === 'missing' ? 'lesson' : route.view;
    switchView(view, { route: false, lesson: byKey.get(route.key), preserveScroll: preserveEarlyReader });
    if (view === 'courses') {
      renderCourses(route, position);
      if (position && !route.challenge) {
        const link = [...coursesPanel.querySelectorAll('a')].find(link => link.getAttribute('href') === position.link
          && link.closest('[data-course-nav]')?.dataset.courseNav === position.linkSection
          && link.dataset.courseFocus === position.linkKind);
        const details = link?.closest('details');
        if (details) details.open = true;
        link?.focus({ preventScroll: true });
        window.scrollTo(0, position.scroll);
      } else if (route.lesson) {
        const row = [...coursesPanel.querySelectorAll('[data-lesson-key]')]
          .find(link => link.dataset.lessonKey === route.lesson);
        row?.focus();
      } else if (route.year && previous?.view === 'courses') {
        coursesPanel.querySelector('.course-year-card[aria-expanded="true"]')?.focus({ preventScroll: true });
      }
    }
    if (view === 'library') restoreLibrary(route, position);
    if (view === 'review') { renderListeningReviews(); refreshDiagnosisRecovery(); }
    if (view === 'remedial') renderRemedial();
    if (contrastReturn?.url === location.href) {
      const { href, account, scroll } = contrastReturn;
      contrastReturn = undefined;
      if (account === getAccountId()) requestAnimationFrame(() => {
        if (token !== renderToken || account !== getAccountId()) return;
        const panel = view === 'review' ? reviewRecovery : remedialPanel;
        const target = [...(panel?.querySelectorAll('[data-review-trail-link]') || [])].find(link => link.href === href);
        const details = target?.closest('details');
        if (details) details.open = true;
        window.scrollTo(0, scroll);
        (target || document.querySelector(`#${view}-view [aria-current="page"]`))?.focus({ preventScroll: true });
      });
    }
    if (route.view === 'lesson') {
      const pageAnchor = route.module === 'reading' && getIntermediateReadingLesson(route.key)?.pages
        .some(page => `p-${page.page}` === route.itemId) ? route.itemId : null;
      const extensionAnchor = route.module === 'reading' && route.mode === 'extension'
        && /^paragraph\d+$/.test(route.itemId) ? route.itemId : null;
      const anchor = resume || extensionAnchor || position?.readerPosition || pageAnchor;
      rememberLesson(route, anchor || null);
      const target = await renderLesson(route);
      if (extensionAnchor) await unifiedReadingController?.ready;
      else if (anchor) await readerReady;
      if (token !== renderToken) return;
      if (preserveEarlyReader && !position && !anchor) return;
      if (anchor) {
        const readerTarget = [...lessonPanel.querySelectorAll('[data-sentence-id], [data-block-id], [data-reading-position]')]
          .find(node => node.getClientRects().length
            && (node.dataset.sentenceId === anchor || node.dataset.blockId === anchor || node.dataset.readingPosition === anchor));
        if (readerTarget) {
          if (extensionAnchor) readerTarget.focus({ preventScroll: true });
          readerTarget.scrollIntoView({ block: 'start' });
        }
        else if (position) window.scrollTo(0, position.scroll);
      } else if (position) {
        const exercise = position.exerciseFocus
          ? [...lessonPanel.querySelectorAll('[data-lesson-exercise-launch]')].find(button => button.dataset.lessonExerciseLaunch === position.exerciseFocus)
          : null;
        const grammarFocus = position.grammarFocus;
        const grammarLink = grammarFocus && document.getElementById(grammarFocus.card)
          ?.querySelectorAll('[data-lesson-grammar-link]')[grammarFocus.link];
        const setup = exercise?.closest('details');
        if (setup) setup.open = true;
        (exercise || grammarLink || target)?.focus({ preventScroll: true });
        if (grammarLink && Number.isFinite(grammarFocus.top)) {
          const bounds = grammarLink.getBoundingClientRect();
          const bottomSpace = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 16;
          const toolBar = lessonPanel.querySelector('.jpy5-grammar-tools');
          const topSpace = toolBar && getComputedStyle(toolBar).position === 'sticky' ? toolBar.offsetHeight + 8 : 8;
          const top = Math.max(topSpace, Math.min(grammarFocus.top, innerHeight - bounds.height - bottomSpace));
          window.scrollTo({ top: window.scrollY + bounds.top - top, behavior: 'instant' });
        } else window.scrollTo(0, position.scroll);
      } else if (route.module === 'grammar' && route.itemId && target?.id === `source-${route.itemId}`) {
        if (!studyController?.focusGrammarItem?.(target.id)) {
          target.focus({ preventScroll: true });
          target.scrollIntoView({ block: 'start', behavior: 'instant' });
        }
      } else target?.focus();
    }
    if (route.view === 'missing') {
      lessonHeading.replaceChildren();
      lessonContent.innerHTML = `<h1>找不到這個頁面</h1>${backLink}`;
    }
  }
  // Hash routes restore their own positions after rendering the destination.
  history.scrollRestoration = 'manual';
  window.addEventListener('hashchange', navigate);
  await navigate();
}
