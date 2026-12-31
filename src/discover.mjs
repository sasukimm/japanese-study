import { materialUrl } from './course-catalog.mjs';
import { createDiscoveryIndex, discoveryRecordRows, discoveryTypes, indexDiscoveryContext, normalizeDiscovery, searchDiscovery } from './discover-search.mjs';
import { contrastTrailById, contrastTrails, contrastTransfer, trailYears } from './discover-trails.mjs';
import { contrastSummaryCues } from './discover-summary.mjs';
import { taraTransfer, taraTransferCues, transferOutcomes } from './discover-transfer.mjs';
import { contrastScope, createContrastReview } from './discover-review.mjs';
import { dailyStorageKey } from './daily-store.mjs';
import { escapeHtml as html } from './study-content.mjs';

const initialLimit = 10;
const resumeKey = 'jp-study-discovery-resume-v1';
const resumeWindow = 2 * 60 * 60 * 1000;
const resumeEntries = 8;
const featured = ['tara', 'sou', 'experience'].map(id => contrastTrailById.get(id));
const arrow = '<span aria-hidden="true">→</span>';
const closeIcon = '<svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
const searchIcon = '<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><circle cx="10.75" cy="10.75" r="5.75" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="m15 15 4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
const trailYearLabel = trail => '第 ' + trailYears(trail).join('、') + ' 學年';

function selectedTrail(hash = location.hash) {
  const [path, query] = hash.slice(1).split('?');
  const id = new URLSearchParams(query).get('trail');
  return path === '/courses' && contrastTrailById.has(id) ? id : '';
}

function clearPositions() {
  try { sessionStorage.removeItem(resumeKey); } catch { /* Storage can be blocked. */ }
}

function readPositions(scope) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(resumeKey));
    if (!saved) return [];
    if (saved.scope !== scope || !Array.isArray(saved.entries)) {
      clearPositions();
      return [];
    }
    const now = Date.now();
    const recent = saved.entries.filter(entry => entry?.id && entry.position
      && Number.isFinite(entry.at) && entry.at <= now && now - entry.at < resumeWindow).slice(0, resumeEntries);
    if (recent.length !== saved.entries.length) {
      if (recent.length) sessionStorage.setItem(resumeKey, JSON.stringify({ scope, entries: recent }));
      else clearPositions();
    }
    return recent;
  } catch {
    clearPositions();
    return [];
  }
}

function readPosition(scope) {
  const pointer = history.state?.jpDiscovery;
  if (pointer?.url !== location.href || !pointer.id) return null;
  return readPositions(scope).find(entry => entry.id === pointer.id) || null;
}

function savePosition(scope, position, at) {
  if (!Number.isFinite(at) || Date.now() - at >= resumeWindow) return;
  try {
    let pointer = history.state?.jpDiscovery;
    if (!pointer?.id || pointer.url !== location.href) {
      pointer = { id: crypto.randomUUID(), url: location.href };
      history.replaceState({ ...history.state, jpDiscovery: pointer }, '');
    }
    const entries = readPositions(scope).filter(entry => entry.id !== pointer.id);
    entries.unshift({ id: pointer.id, position, at });
    sessionStorage.setItem(resumeKey, JSON.stringify({ scope, entries: entries.slice(0, resumeEntries) }));
  } catch {
    // Search and trails still work if navigation state is unavailable.
  }
}

function trailCard(trail) {
  return `<button type="button" class="discover-trail-card" data-trail-open="${html(trail.id)}">
    <span class="discover-trail-year">${html(trailYearLabel(trail))}</span>
    <strong>${html(trail.title)}</strong>
    <span class="discover-trail-description">${html(trail.description)}</span>
    ${arrow}
  </button>`;
}

function useUnmodifiedClick(event) {
  return event.button === 0 && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey;
}

function answerFeedback(question, response, id = '') {
  const choice = index => `<strong${question.sentence.includes('＿＿') ? ' lang="ja"' : ''}>${html(question.choices[index])}</strong>`;
  const correct = response === question.answer;
  return `<p${id ? ` id="${id}"` : ''} class="discover-answer-feedback">你選了「${choice(response)}」${correct
    ? '，答對了。' : `。正確答案是「${choice(question.answer)}」。`}</p>`;
}

function queueButton(id, title, status) {
  if (!status) return '';
  return `<button class="discover-daily-queue" type="button" data-discover-queue="${html(id)}"
    aria-pressed="${Boolean(status.day)}" aria-label="排入練習 · ${html(title)}">${status.day ? '已排入練習' : '排入練習'}</button>`;
}

function resultCard(row, queue) {
  const { id, title, lang, kind, meaning, reading, context, metadata, correction, href } = row;
  const tag = kind === 'trail' ? 'button' : 'a';
  const properties = kind === 'trail' ? `type="button" data-trail-open="${html(id)}"` : `href="${html(href)}"`;
  return `<li><${tag} class="discover-result" ${properties} data-discover-result="${html(id)}" data-discover-kind="${kind}">
    <span class="discover-result-kind">${html(discoveryTypes[kind])}</span>
    <span class="discover-result-copy">
      <strong${lang ? ` lang="${lang}"` : ''}>${html(title)}</strong>
      ${reading ? `<span class="discover-result-reading" lang="ja">${html(reading)}</span>` : ''}
      ${context || meaning ? `<span class="discover-result-meaning" lang="${html(row.contextLang || 'zh-HK')}">${html(context || meaning)}</span>` : ''}
      ${correction ? `<small class="discover-correction">${html(correction)}</small>` : ''}
      <small>${html(metadata)} · <span class="discover-match">相符：${html(row.matchLabel)}</span></small>
    </span>
    ${arrow}
  </${tag}>${queueButton(id, title, queue)}</li>`;
}

function markup() {
  return `<section class="discover-search" aria-labelledby="discover-search-title" data-course-nav="discover">
    <h2 id="discover-search-title">跨年搜尋</h2>
    <form role="search" aria-labelledby="discover-search-title" data-discover-form>
      <div class="discover-search-box">
        ${searchIcon}
        <label for="discover-query" class="discover-sr">搜尋日文、假名、中文或課名</label>
        <input id="discover-query" type="search" maxlength="100" placeholder="日文・中文・課名" autocomplete="off" spellcheck="false" aria-controls="discover-results">
        <button type="button" data-discover-clear aria-label="清除搜尋" hidden>${closeIcon}</button>
      </div>
      <label class="discover-sr" for="discover-filter">篩選搜尋類別</label>
      <select id="discover-filter">${Object.entries(discoveryTypes).map(([kind, label]) =>
        `<option value="${kind}">${label}</option>`).join('')}</select>
    </form>
    <div class="discover-suggestions" data-discover-suggestions>
      ${['たら', 'てある', '聽說', '地図'].map(query => `<button type="button" data-discover-query="${query}">${query}</button>`).join('')}
    </div>
    <div id="discover-results" data-discover-results hidden>
      <p class="discover-result-count" data-discover-status role="status" aria-atomic="true"></p>
      <p class="discover-queue-status" data-discover-queue-status role="status" aria-atomic="true"></p>
      <ul data-discover-list></ul>
      <button type="button" class="discover-more" data-discover-more hidden>顯示更多結果</button>
    </div>
    <p class="discover-resume-note" data-discover-resume-note hidden>搜尋及辨析暫存在本分頁，兩小時內可繼續。 <button type="button" data-discover-reset>清除暫存</button></p>
  </section>
  <section class="discover-trails" aria-labelledby="discover-trails-title">
    <header><h2 id="discover-trails-title">句型辨析</h2>
      <button type="button" class="discover-all" data-trail-open="index">全部 ${contrastTrails.length} 組 ${arrow}</button>
    </header>
    <div class="discover-due" data-trail-due hidden></div>
    <div class="discover-trail-grid">${featured.map(trailCard).join('')}</div>
  </section>
  <dialog class="discover-dialog" aria-labelledby="discover-dialog-title" data-discover-dialog>
    <button type="button" class="discover-close" aria-label="關閉句型辨析" data-trail-close>${closeIcon}</button>
    <div data-trail-body></div>
    <p class="discover-resume-note">這輪只在本分頁暫存，兩小時內可繼續。 <button type="button" data-discover-reset>清除暫存</button></p>
  </dialog>`;
}

export function createDiscovery({ getLessons, getRecords, getAccountId = () => null, isScopeReady = () => true,
  onIndexReady, onSourceOpen }) {
  let index, indexLessons, indexItems, indexReferences, indexReferenceCount, active;
  let populateIndex;
  let indexingContext = false;
  let dailyApi;
  let libraryTrailVisit;
  let confirmedScope;
  const pendingGrades = [];
  const emitGrade = detail => window.dispatchEvent(new CustomEvent('jp-study-daily-trail-grade', { detail }));

  function prepareContext(rows) {
    const pending = rows.filter(row => row.contextRecord);
    let offset = 0;
    indexingContext = Boolean(pending.length);
    if (!indexingContext) return;
    const step = () => {
      if (index !== rows) return;
      const started = performance.now();
      do { indexDiscoveryContext(pending[offset++]); }
      while (offset < pending.length && performance.now() - started < 6);
      if (offset < pending.length) setTimeout(step, 8);
      else {
        indexingContext = false;
        active?.refresh();
        onIndexReady?.();
      }
    };
    setTimeout(step, 0);
  }

  function prepareRows(rows, lessons, items, references) {
    const pending = discoveryRecordRows(items, references, { deferContext: true });
    let offset = lessons.length;
    let next = pending.next();
    indexingContext = !next.done;
    if (next.done) return;
    const step = (finish = false) => {
      if (index !== rows || populateIndex !== step) return;
      const started = performance.now();
      const batch = [];
      do {
        batch.push(next.value);
        next = pending.next();
      } while (!next.done && (finish || performance.now() - started < 6));
      rows.splice(offset, 0, ...batch);
      offset += batch.length;
      if (next.done) {
        populateIndex = null;
        prepareContext(rows);
      } else setTimeout(step, 8);
    };
    setTimeout(step, 0);
    return step;
  }

  function recordsIndex(searching = false) {
    const lessons = getLessons();
    const { items, references } = getRecords();
    if (!index || indexLessons !== lessons || indexItems !== items
        || indexReferences !== references || indexReferenceCount !== references.length) {
      index = createDiscoveryIndex(lessons, []);
      indexLessons = lessons;
      indexItems = items;
      indexReferences = references;
      indexReferenceCount = references.length;
      populateIndex = prepareRows(index, lessons, items, references);
    }
    if (searching) populateIndex?.(true);
    return index;
  }

  function searchMaterials(query, { kind = 'all', limit, accepts } = {}) {
    const rows = recordsIndex(true);
    return { ...searchDiscovery(rows, query, kind, limit, accepts), pending: indexingContext };
  }

  function prewarm() {
    if ('requestIdleCallback' in window) window.requestIdleCallback(() => recordsIndex());
    else setTimeout(() => recordsIndex(), 100);
  }

  window.addEventListener('jp-study-reference-loaded', () => active?.refresh());
  window.addEventListener('jp-study-daily-materials-ready', () => active?.showQueueControls());
  function refreshScope() {
    if (!isScopeReady()) return;
    const scope = contrastScope(getAccountId());
    if (confirmedScope && confirmedScope !== scope) {
      clearPositions();
      pendingGrades.length = 0;
      libraryTrailVisit = null;
    }
    confirmedScope = scope;
    readPositions(scope);
    if (active?.host.isConnected && active.url === location.href) mountDiscovery(active.host, { ready: active.ready });
  }
  window.addEventListener('jp-study-account-changed', refreshScope);
  window.addEventListener('jp-study-backup-scope-ready', () => queueMicrotask(refreshScope));
  document.addEventListener('click', event => {
    const trailOrigin = '[data-daily-history-trail], [data-lesson-grammar-trail], [data-review-trail-link], a[href^="#/courses?trail=tara&transfer="]';
    const link = event.target.closest('#library-view a[href^="#/courses?trail="], ' + trailOrigin);
    if (!link || !useUnmodifiedClick(event) || !selectedTrail(link.hash)) return;
    const fromLibrary = /^#\/library(?:\?|$)/.test(location.hash);
    if (!fromLibrary && !link.matches(trailOrigin)) return;
    libraryTrailVisit = { from: location.href, to: link.href, scope: contrastScope(getAccountId()) };
  }, true);
  window.addEventListener('hashchange', event => {
    const visit = libraryTrailVisit;
    libraryTrailVisit = null;
    if (visit?.from === event.oldURL && visit.to === event.newURL) {
      // Keep the return path on this entry through Back, Forward and reload.
      // Pasted and separately opened trail URLs have no originating entry.
      try { history.replaceState({ ...history.state, jpLibraryTrailVisit: visit }, ''); }
      catch { /* The trail can still close normally. */ }
    }
    if (active && active.url !== location.href) {
      active.dispose();
      active = null;
    }
  });

  function mountDiscovery(root, { ready = true, daily } = {}) {
    const host = root.matches('[data-discover]') ? root : root.querySelector('[data-discover]');
    if (!host) return;
    dailyApi = daily || dailyApi;
    const account = getAccountId() || null;
    const scope = contrastScope(account);
    const resumeReady = isScopeReady();
    if (resumeReady && !confirmedScope) confirmedScope = scope;
    if (ready) {
      for (const grade of pendingGrades.splice(0)) if (grade.account === account) emitGrade(grade);
      prewarm();
    }
    if (active?.host === host && active.url === location.href && active.scope === scope
      && active.resumeReady === resumeReady && !active.followingLink) {
      if (ready && !active.ready) active.finishBoot();
      return;
    }

    const sameMount = active?.url === location.href && active.scope === scope && !active.followingLink;
    const live = sameMount && active.touchedAt && Date.now() - active.touchedAt < resumeWindow;
    const saved = live ? { position: active.snapshot(), at: active.touchedAt }
      : resumeReady ? readPosition(scope) : null;
    const restored = saved?.position;
    active?.dispose();
    host.innerHTML = markup();
    const review = createContrastReview(scope);
    const controller = new AbortController();

    const form = host.querySelector('[data-discover-form]');
    const input = host.querySelector('#discover-query');
    const select = host.querySelector('#discover-filter');
    const clear = host.querySelector('[data-discover-clear]');
    const suggestions = host.querySelector('[data-discover-suggestions]');
    const results = host.querySelector('[data-discover-results]');
    const status = host.querySelector('[data-discover-status]');
    const queueNotice = host.querySelector('[data-discover-queue-status]');
    const list = host.querySelector('[data-discover-list]');
    const more = host.querySelector('[data-discover-more]');
    const resumeNote = host.querySelector('[data-discover-resume-note]');
    const dialog = host.querySelector('[data-discover-dialog]');
    const dialogBody = host.querySelector('[data-trail-body]');
    const dueShelf = host.querySelector('[data-trail-due]');
    let lastQueueNotice;
    let searchRevision = 0;

    input.value = typeof restored?.query === 'string' ? restored.query.slice(0, input.maxLength) : '';
    select.value = Object.hasOwn(discoveryTypes, restored?.kind) ? restored.kind : 'all';

    let composing = false;
    let limit = Math.min(1000, Math.max(initialLimit, Number(restored?.limit) || 0));
    let currentTrail = null;
    let questions = [];
    let asked = 0;
    let answers = [];
    let choiceRevealed = false;
    let transferView = null;
    let transfer = null;
    let transferDraft = '';
    let retryMode = null;
    let dialogReturn = null;
    let suppressDialogRestore = false;
    let trailDismissed = Boolean(restored?.trailDismissed);
    let touchedAt = saved?.at;
    let pendingFocus = restored?.focus;
    let pendingSource;
    const mountUrl = location.href;
    const resultLinks = () => [...list.querySelectorAll('[data-discover-result]')];

    function snapshot(focus, focusSource) {
      const focused = document.activeElement;
      const fallbackFocus = focused === input ? 'search' : focused === select ? 'filter' : focused?.dataset.discoverResult;
      const trigger = dialogReturn?.dataset;
      return {
        query: committedQuery, kind: select.value, limit, focus: focus || fallbackFocus || trigger?.discoverResult,
        scroll: window.scrollY,
        trail: dialog.open ? { id: currentTrail?.id || 'index', questions: questions.map(question => question.id), asked,
          answers: [...answers], focusSource: focusSource || focused?.dataset.trailSource,
          choiceRevealed, transferView, transfer, retryMode, scroll: dialog.scrollTop,
          recapOpen: Boolean(dialogBody.querySelector('.discover-recap-details[open]')),
          dueTrigger: trigger?.trailDueOpen, trailTrigger: trigger?.trailOpen } : null,
        trailDismissed
      };
    }

    let committedQuery = input.value;
    function persist({ touch = false, focus, focusSource } = {}) {
      if (touch) touchedAt = Date.now();
      resumeNote.hidden = !touchedAt;
      if (resumeReady && mountUrl === location.href && contrastScope(getAccountId()) === scope) {
        savePosition(scope, snapshot(focus, focusSource), touchedAt);
      }
    }

    function renderDue() {
      const due = contrastTrails.map(trail => ({ trail, count: review.due(trail).length })).filter(entry => entry.count);
      const transfers = review.transferQueue();
      dueShelf.hidden = !due.length && !transfers.length;
      dueShelf.innerHTML = (due.length ? `<p>上次答錯，今天可重練</p><div>${due.map(({ trail, count }) =>
        `<button type="button" data-trail-due-open="${html(trail.id)}">${html(trail.title)} · ${count} 題 ${arrow}</button>`).join('')}</div>` : '')
        + (transfers.length ? `<p>待換境重練</p><div>${transfers.map(task =>
          `<a class="discover-more" href="${html(task.href)}">${html(task.label)} ${arrow}</a>`).join('')}</div>` : '');
    }

    function startTransfer(cue) {
      const pending = currentTrail.id === 'tara' ? review.transferQueue() : [];
      const cues = currentTrail.id !== 'tara' ? ['general'] : cue ? [cue] : taraTransferCues;
      transfer = { tasks: cues.map(cue => ({ cue, variant: pending.find(task => task.cue === cue)?.variant || 0 })),
        index: 0, checks: [], outcome: null };
      transferDraft = '';
      transferView = 'prompt';
    }

    function currentTransfer() {
      const task = transfer?.tasks[transfer.index];
      const material = task && taraTransfer[task.cue];
      const sample = material?.scenarios[task.variant] || contrastTransfer[currentTrail.id];
      return { task, label: material?.label, source: material?.source || sample[3], sample,
        checks: material?.checks || ['有用到題目要求的句型。', '有保留情境的重點。', '語氣配合對象和場合。'] };
    }

    function updateSelfCheck() {
      const all = [0, 1, 2].every(index => transfer.checks.includes(index));
      const done = dialogBody.querySelector('[data-trail-rate="done"]');
      const refine = dialogBody.querySelector('[data-trail-rate="refine"]');
      if (done) done.disabled = transfer.attempted === false || !all;
      if (refine) refine.disabled = transfer.attempted === false || all || !transfer.checks.includes(1);
    }

    function transferHtml() {
      const { label, source, sample: [scenario, example, explanation], checks } = currentTransfer();
      const outcome = transfer.outcome;
      const last = transfer.index === transfer.tasks.length - 1;
      return `<section class="discover-question discover-transfer">
        <h3 tabindex="-1" data-trail-focus>換個情境試答</h3>
        ${label ? `<small>${transfer.index + 1}／${transfer.tasks.length}${transferView === 'prompt' ? '' : ` · ${html(label)}`}</small>` : ''}
        <p>${html(scenario)}</p>
        ${transferView === 'prompt' ? `<p>先開口說一次，或把日文寫下，再看參考說法。</p>
          <label for="discover-transfer-draft">你的日文（可選填）</label>
          <textarea id="discover-transfer-draft" data-trail-draft maxlength="240" rows="2" lang="ja">${html(transferDraft)}</textarea>
          <div class="discover-dialog-actions"><button type="button" data-trail-model>已試說或寫，對照答案</button>
            <button type="button" data-trail-model-missing>說不出，先看參考</button></div>` : `<div class="discover-transfer-answer">
          <h3 tabindex="-1" data-trail-feedback>參考說法</h3>
          ${transferDraft ? `<p>你的作答</p><p lang="ja">${html(transferDraft)}</p>` : ''}
          <p class="discover-sentence" lang="ja">${html(example)}</p><p>${html(explanation)}</p>
          ${outcome ? `<p class="discover-transfer-result" role="status" tabindex="-1">${html(transferOutcomes[outcome])}${transfer.saved === false ? ' · 未能儲存' : outcome !== 'done' && label ? ' · 已安排另一個情境重練' : ''}</p>
            ${sourceLink(source, '回原課')}` : `<fieldset class="discover-transfer-checks"${transfer.attempted === false ? ' disabled' : ''}><legend>${transfer.attempted === false ? '留意下次要做到的三點' : '逐項對照你剛才的作答'}</legend>
              ${checks.map((check, index) => `<label><input type="checkbox" data-trail-check="${index}"${transfer.checks.includes(index) ? ' checked' : ''}>${html(check)}</label>`).join('')}
            </fieldset>
            <div class="discover-dialog-actions">${Object.entries(transferOutcomes).map(([id, text]) =>
              `<button type="button" data-trail-rate="${id}"${id === 'again' ? '' : ' disabled'}>${html(text)}</button>`).join('')}</div>`}
        </div>`}
      </section><div class="discover-dialog-actions">
        ${outcome && !last ? '<button type="button" data-trail-transfer-next>下一題換境</button>' : ''}
        <button type="button" data-trail-summary>返回總結</button></div>`;
    }

    function renderSearch() {
      const query = input.value.trim();
      const term = normalizeDiscovery(query);
      clear.hidden = !input.value;
      results.hidden = !query;
      suggestions.hidden = Boolean(query);
      if (!query) {
        list.replaceChildren();
        status.textContent = '';
        queueNotice.textContent = '';
        lastQueueNotice = undefined;
        more.hidden = true;
        return;
      }
      if (!term) {
        list.replaceChildren();
        status.textContent = '請輸入日文、假名、中文或課名。';
        more.hidden = true;
        return;
      }

      const { total, results: matches } = searchMaterials(query, { kind: select.value, limit });
      const loading = !getRecords().items.length;
      status.textContent = total
        ? `找到 ${total} 項${loading ? '，其他教材載入中…' : (indexingContext ? '，搜尋例句中…' : '')}`
        : loading ? '教材載入中…' : indexingContext ? '搜尋例句中…'
        : '找不到相符項目。試試較短的詞或另一種寫法。';
      const focusedQueue = list.contains(document.activeElement) ? document.activeElement.dataset.discoverQueue : '';
      list.innerHTML = matches.map(row => resultCard(row, ready && ['vocabulary', 'grammar'].includes(row.kind)
        ? dailyApi?.queueStatus(row.id, account) : null)).join('');
      if (focusedQueue) [...list.querySelectorAll('[data-discover-queue]')]
        .find(button => button.dataset.discoverQueue === focusedQueue)?.focus({ preventScroll: true });
      more.hidden = total <= limit;
    }

    function refreshQueue(id) {
      if (!host.isConnected || mountUrl !== location.href || (getAccountId() || null) !== account) return;
      for (const button of list.querySelectorAll('[data-discover-queue]')) {
        const sourceId = button.dataset.discoverQueue;
        if (id && id !== sourceId) continue;
        const queued = Boolean(dailyApi?.queueStatus(sourceId, account)?.day);
        button.setAttribute('aria-pressed', String(queued));
        button.textContent = queued ? '已排入練習' : '排入練習';
      }
      if (lastQueueNotice && dailyApi?.queueStatus(lastQueueNotice.id, account)?.day !== lastQueueNotice.day) {
        queueNotice.textContent = '';
        lastQueueNotice = undefined;
      }
    }

    function showQueueControls() {
      if (!ready || !host.isConnected || mountUrl !== location.href || (getAccountId() || null) !== account) return;
      // The queue has finished preparing. Keep the search links connected and
      // focused while the independent queue buttons are attached to each row.
      for (const link of resultLinks()) {
        const id = link.dataset.discoverResult;
        if (!['vocabulary', 'grammar'].includes(link.dataset.discoverKind) || link.nextElementSibling) continue;
        link.insertAdjacentHTML('afterend', queueButton(id, link.querySelector('strong').textContent, dailyApi?.queueStatus(id, account)));
      }
    }

    window.addEventListener('jp-study-daily-queue-changed', ({ detail }) => {
      if (detail?.account === account) refreshQueue(detail.id);
    }, { signal: controller.signal });
    window.addEventListener('storage', event => {
      if (event.key === null || event.key === dailyStorageKey(account)) refreshQueue();
    }, { signal: controller.signal });

    function sourceLink(source, caption) {
      const record = getRecords().items.find(item => item.id === source);
      if (!record) return '';
      const label = caption || `${record.book} 第 ${record.lesson} 課`;
      return `<a class="discover-source" href="${html(materialUrl(record))}" data-trail-source="${html(source)}">
        ${html(label)} ${arrow}</a>`;
    }

    function dialogTitle(title, meta) {
      return `<div class="discover-dialog-head"><small>${html(meta)}</small>
        <h2 id="discover-dialog-title" tabindex="-1">${html(title)}</h2></div>`;
    }

    function renderDialog(focus = 'title') {
      if (!currentTrail) {
        dialogBody.innerHTML = dialogTitle('句型辨析', 'AI 補充說明')
          + `<div class="discover-trail-grid">${contrastTrails.map(trailCard).join('')}</div>`;
      } else {
        const { title, id } = currentTrail;
        const question = questions[asked];
        const reason = retryMode === 'scheduled' ? '上次答錯 · 隔日重練' : retryMode === 'immediate' ? '即時重練' : '';
        const heading = dialogTitle(title, [trailYearLabel(currentTrail), reason, 'AI 補充說明'].filter(Boolean).join(' · '));
        if (transferView) {
          dialogBody.innerHTML = heading + transferHtml();
          updateSelfCheck();
        } else if (!question) {
          const score = questions.filter((entry, index) => answers[index] === entry.answer).length;
          dialogBody.innerHTML = `${heading}
            <h3 class="discover-complete" tabindex="-1" data-trail-focus>答對 ${score}／${questions.length} 題</h3>
            <ul class="discover-comparison" aria-label="句型線索對照">${questions.map((entry, index) => {
              const originalIndex = currentTrail.questions.indexOf(entry);
              const [cue, meaning] = contrastSummaryCues[id]?.[originalIndex] || [fillBlank(entry), entry.choices[entry.answer]];
              const missed = answers[index] !== entry.answer;
              return `<li${missed ? ' data-outcome="wrong"' : ''}>
                <strong lang="ja">${html(cue)}</strong><span>${html(meaning)}</span>${missed ? '<small>答錯</small>' : ''}
              </li>`;
            }).join('')}</ul>
            <div class="discover-dialog-actions discover-summary-actions">
              ${score < questions.length ? '<button type="button" data-trail-retry>重練答錯的題目</button>' : ''}
              <button type="button" data-trail-transfer>換個情境試答 ${arrow}</button>
            </div>
            <details class="discover-recap-details"><summary>逐題答案與解說</summary>
              <ol class="discover-recap">${questions.map((entry, index) => `<li>
                <p lang="ja">${html(fillBlank(entry))}</p>
                ${answerFeedback(entry, answers[index])}
                <p>${html(entry.explanation)}</p>${sourceLink(entry.source)}
              </li>`).join('')}</ol>
            </details>
            <div class="discover-dialog-actions discover-summary-secondary">
              <button type="button" data-trail-restart>再做一次</button>
              <button type="button" data-trail-open="index">其他辨析 ${arrow}</button></div>`;
        } else {
          const answered = Number.isInteger(answers[asked]);
          const response = answers[asked];
          const hasBlank = question.sentence.includes('＿＿');
          const prompt = hasBlank ? '選出最貼切的說法' : '這句話在這裏是甚麼意思？';
          dialogBody.innerHTML = `${heading}
            <div class="discover-question">
              <p class="discover-step" tabindex="-1" data-trail-focus>第 ${asked + 1}／${questions.length} 題</p>
              <p>${html(question.context)}</p>
              <p class="discover-sentence" lang="ja">${html(answered ? fillBlank(question) : question.sentence)}</p>
              ${!choiceRevealed && !answered ? `<p class="discover-recall">${hasBlank
                ? '先試着用日文補完整句，再看選項。' : '先用自己的話講出句意，再看選項。'}</p>
                <button type="button" class="discover-more" data-trail-reveal>顯示選項</button>` :
              `<fieldset class="discover-choices"><legend>${prompt}</legend>
                ${question.choices.map((choice, index) => `<button type="button" class="discover-choice" data-trail-choice="${index}"
                  ${answered ? 'disabled' : ''}${answered && index === question.answer ? ' data-correct' : ''}
                  ${answered && index === response && response !== question.answer ? ' data-wrong' : ''}>${html(choice)}
                  ${answered && index === question.answer ? '<small>正確答案</small>' : ''}
                  ${answered && index === response && response !== question.answer ? '<small>你的答案</small>' : ''}
                </button>`).join('')}
              </fieldset>`}
            </div>
            ${answered ? `<section class="discover-feedback" aria-labelledby="discover-feedback-title">
              <h3 id="discover-feedback-title" tabindex="-1" data-trail-feedback aria-describedby="discover-answer-feedback">${response === question.answer ? '答對了' : '再看看句子的線索'}</h3>
              ${answerFeedback(question, response, 'discover-answer-feedback')}
              <p>${html(question.explanation)}</p>
              ${sourceLink(question.source, '回原課')}
              <button type="button" class="discover-next" data-trail-next>${asked + 1 === questions.length ? '查看總結' : '下一題'} ${arrow}</button>
            </section>` : ''}`;
        }
      }
      const target = focus === 'transfer-result' ? '.discover-transfer-result' : focus === 'feedback' ? '[data-trail-feedback]'
        : focus === 'choices' ? '[data-trail-choice]'
        : focus === 'step' ? '[data-trail-focus]' : '#discover-dialog-title';
      if (dialog.open) dialogBody.querySelector(target)?.focus();
    }

    function openTrail(id, trigger, position) {
      const trail = contrastTrailById.get(id);
      if (id !== 'index' && !trail) return;
      if (!dialog.open) dialogReturn = trigger || host.querySelector('[data-trail-open]');
      suppressDialogRestore = false;
      currentTrail = trail || null;
      const planned = trail?.questions || [];
      const savedQuestions = Array.isArray(position?.questions) && position.questions.length
        ? position.questions.map(id => planned.find(question => question.id === id)) : null;
      const round = savedQuestions?.every(Boolean) ? position : null;
      questions = round ? savedQuestions : planned;
      answers = questions.map((question, index) => {
        const answer = round?.answers?.[index];
        return Number.isInteger(answer) && answer >= 0 && answer < question.choices.length ? answer : null;
      });
      const firstUnanswered = answers.indexOf(null);
      const lastStep = firstUnanswered < 0 ? questions.length : firstUnanswered;
      asked = Math.min(Math.max(0, Number.isInteger(round?.asked) ? round.asked : 0), lastStep);
      choiceRevealed = Boolean(round?.choiceRevealed);
      transfer = null;
      transferDraft = '';
      transferView = null;
      const savedTransfer = position?.transfer;
      const allowed = id === 'tara' ? taraTransferCues : ['general'];
      if (Array.isArray(savedTransfer?.tasks) && savedTransfer.tasks.length && savedTransfer.tasks.length <= allowed.length
        && savedTransfer.tasks.every(task => allowed.includes(task?.cue) && Number.isInteger(task.variant) && task.variant >= 0 && task.variant <= 1)
        && savedTransfer.tasks[savedTransfer.index] && ['prompt', 'model'].includes(position.transferView)) {
        transfer = { ...savedTransfer,
          checks: Array.isArray(savedTransfer.checks) ? savedTransfer.checks.filter(index => [0, 1, 2].includes(index)) : [],
          outcome: Object.hasOwn(transferOutcomes, savedTransfer.outcome) ? savedTransfer.outcome : null };
        transferView = position.transferView;
      } else if (id === 'tara' && allowed.includes(position?.transferCue)) {
        startTransfer(position.transferCue);
      } else if (asked === questions.length && ['prompt', 'model'].includes(round?.transferView)) {
        startTransfer();
        transferView = round.transferView;
      }
      retryMode = position?.retryMode || null;
      trailDismissed = false;
      renderDialog();
      if (!dialog.open) {
        dialog.showModal();
        const target = transferView === 'model' || Number.isInteger(answers[asked]) ? '[data-trail-feedback]'
          : choiceRevealed ? '[data-trail-choice]' : round?.asked ? '[data-trail-focus]' : '#discover-dialog-title';
        dialogBody.querySelector(target)?.focus({ preventScroll: true });
      }
      const recap = dialogBody.querySelector('.discover-recap-details');
      if (recap && position?.recapOpen) recap.open = true;
      dialog.scrollTop = Number.isFinite(position?.scroll) ? Math.max(0, position.scroll) : 0;
      pendingSource = position?.focusSource;
      restoreTrailSource();
    }

    function restoreTrailSource() {
      if (!pendingSource) return;
      const link = [...dialogBody.querySelectorAll('[data-trail-source]')]
        .find(link => link.dataset.trailSource === pendingSource);
      if (!link) return;
      const details = link.closest('details');
      if (details) details.open = true;
      pendingSource = undefined;
      link.focus({ preventScroll: true });
    }

    function close(restore = false) {
      if (!dialog.open) return;
      suppressDialogRestore = !restore;
      dialog.close();
    }

    dialog.addEventListener('close', () => {
      if (controller.signal.aborted || !host.isConnected || mountUrl !== location.href || dialog.open || suppressDialogRestore) return;
      currentTrail = null;
      const visit = history.state?.jpLibraryTrailVisit;
      if (visit?.to === mountUrl && visit.scope === scope && selectedTrail()) {
        history.back();
        return;
      }
      trailDismissed = Boolean(selectedTrail());
      persist({ touch: true, focus: dialogReturn?.dataset.discoverResult });
      const dueId = dialogReturn?.dataset.trailDueOpen;
      renderDue();
      if (dueId) dialogReturn = [...dueShelf.querySelectorAll('[data-trail-due-open]')]
        .find(button => button.dataset.trailDueOpen === dueId) || host.querySelector('[data-trail-open="index"]');
      if (dialogReturn?.isConnected) dialogReturn.focus({ preventScroll: true });
      else input.focus({ preventScroll: true });
    });

    function runSearch(save = true) {
      searchRevision++;
      lastQueueNotice = undefined;
      queueNotice.textContent = '';
      limit = initialLimit;
      committedQuery = input.value.slice(0, input.maxLength);
      pendingFocus = undefined;
      renderSearch();
      if (save) persist({ touch: true });
    }

    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => {
      composing = false;
      runSearch();
    });
    input.addEventListener('input', event => {
      if (!composing && !event.isComposing) runSearch();
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!composing) resultLinks()[0]?.focus();
    });
    input.addEventListener('keydown', event => {
      if (composing || event.isComposing || event.keyCode === 229) return;
      if (event.key === 'ArrowDown' && resultLinks().length) {
        event.preventDefault();
        resultLinks()[0].focus();
      }
    });
    list.addEventListener('keydown', event => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const links = resultLinks();
      const current = links.indexOf(document.activeElement);
      if (current < 0) return;
      const next = event.key === 'ArrowDown' ? links[current + 1] : (links[current - 1] || input);
      if (next) { event.preventDefault(); next.focus(); }
    });
    select.addEventListener('change', runSearch);
    input.addEventListener('focus', () => setTimeout(() => {
      if (!controller.signal.aborted && mountUrl === location.href && host.isConnected) recordsIndex();
    }, 0), { once: true });

    dialog.addEventListener('input', event => {
      if (event.target.matches('[data-trail-draft]')) transferDraft = event.target.value.slice(0, 240);
    }, { signal: controller.signal });
    dialog.addEventListener('change', event => {
      if (!transfer || transfer.outcome || !event.target.matches('[data-trail-check]')) return;
      transfer.checks = [...dialogBody.querySelectorAll('[data-trail-check]:checked')].map(input => Number(input.dataset.trailCheck));
      updateSelfCheck();
      persist({ touch: true });
    }, { signal: controller.signal });

    host.addEventListener('click', event => {
      const button = event.target.closest('button');
      const link = event.target.closest('a');
      if (button?.matches('[data-discover-reset]')) {
        clearPositions();
        close();
        currentTrail = dialogReturn = null;
        trailDismissed = Boolean(selectedTrail());
        input.value = '';
        select.value = 'all';
        touchedAt = undefined;
        resumeNote.hidden = true;
        runSearch(false);
        input.focus();
      } else if (button?.matches('[data-discover-clear]')) {
        input.value = '';
        runSearch();
        input.focus();
      } else if (button?.matches('[data-discover-query]')) {
        input.value = button.dataset.discoverQuery;
        select.value = 'all';
        runSearch();
        input.focus();
      } else if (button?.matches('[data-discover-more]')) {
        const boundary = limit;
        limit += initialLimit;
        renderSearch();
        resultLinks()[boundary]?.focus();
        persist({ touch: true });
      } else if (button?.matches('[data-discover-queue]')) {
        const id = button.dataset.discoverQueue;
        const status = dailyApi?.queueStatus(id, account);
        if (!status) return;
        const queued = !status.day;
        const revision = searchRevision;
        const query = input.value;
        button.disabled = true;
        void dailyApi?.setQueued(id, account, queued).then(result => {
          if (!result || controller.signal.aborted || !host.isConnected || mountUrl !== location.href) return;
          for (const control of list.querySelectorAll('[data-discover-queue]')) if (control.dataset.discoverQueue === id) {
            control.disabled = false;
          }
          refreshQueue(id);
          if (revision !== searchRevision || query !== input.value) return;
          const day = dailyApi.queueStatus(id, account)?.day;
          const date = day?.split('-');
          lastQueueNotice = { id, day };
          queueNotice.textContent = !result.available ? '未能儲存排程。' : date
            ? `已排入練習，由 ${Number(date[1])} 月 ${Number(date[2])} 日起安排。再按一次可移除。` : '已移除排程。';
        });
      } else if (button?.matches('[data-trail-open]')) {
        openTrail(button.dataset.trailOpen, button);
      } else if (button?.matches('[data-trail-due-open]')) {
        const id = button.dataset.trailDueOpen;
        const due = review.due(contrastTrailById.get(id));
        if (due.length) openTrail(id, button, { questions: due.map(question => question.id), retryMode: 'scheduled' });
      } else if (button?.matches('[data-trail-close]')) {
        close(true);
      } else if (button?.matches('[data-trail-reveal]')) {
        choiceRevealed = true;
        renderDialog('choices');
      } else if (button?.matches('[data-trail-choice]') && !Number.isInteger(answers[asked])) {
        if (contrastScope(getAccountId()) !== scope) return;
        const question = questions[asked];
        const answer = Number(button.dataset.trailChoice);
        if (!isScopeReady() || !question || !Number.isInteger(answer) || answer < 0 || answer >= question.choices.length) return;
        const correct = answer === question.answer;
        answers[asked] = answer;
        review.record(currentTrail.id, question.id, correct);
        const grade = { account, sourceId: question.source, trailId: currentTrail.id, questionId: question.id,
          correct, at: Date.now(), hint: fillBlank(question), reviewExample: question.reviewExample };
        if (ready) emitGrade(grade);
        else pendingGrades.push(grade);
        renderDialog('feedback');
      } else if (button?.matches('[data-trail-next]')) {
        asked++;
        choiceRevealed = false;
        renderDialog('step');
        dialog.scrollTop = 0;
      } else if (button?.matches('[data-trail-transfer]')) {
        startTransfer();
        renderDialog('step');
        dialog.scrollTop = 0;
      } else if (button?.matches('[data-trail-model], [data-trail-model-missing]')) {
        transfer.attempted = button.hasAttribute('data-trail-model');
        transferView = 'model';
        renderDialog('feedback');
      } else if (button?.matches('[data-trail-rate]') && !button.disabled && transfer && !transfer.outcome) {
        const outcome = button.dataset.trailRate;
        if (!Object.hasOwn(transferOutcomes, outcome) || !isScopeReady() || contrastScope(getAccountId()) !== scope) return;
        const { task } = currentTransfer();
        transfer.outcome = outcome;
        if (task.cue !== 'general') {
          transfer.saved = review.recordTransfer(task.cue, task.variant, outcome);
          if (transfer.saved) window.dispatchEvent(new CustomEvent('jp-study-contrast-transfer-changed', { detail: { account } }));
        }
        renderDialog('transfer-result');
      } else if (button?.matches('[data-trail-transfer-next]') && transfer?.outcome) {
        transfer.index++;
        transfer.checks = [];
        transfer.outcome = null;
        delete transfer.saved;
        delete transfer.attempted;
        transferDraft = '';
        transferView = 'prompt';
        renderDialog('step');
        dialog.scrollTop = 0;
      } else if (button?.matches('[data-trail-summary]')) {
        transferView = null;
        renderDialog('step');
      } else if (button?.matches('[data-trail-retry]')) {
        const missed = questions.filter((question, index) => question.answer !== answers[index]);
        openTrail(currentTrail.id, null, { questions: missed.map(question => question.id), retryMode: 'immediate' });
      } else if (button?.matches('[data-trail-restart]')) {
        openTrail(currentTrail.id);
      } else if (link && useUnmodifiedClick(event)) {
        persist({ touch: true, focus: link.dataset.discoverResult || dialogReturn?.dataset.discoverResult,
          focusSource: link.dataset.trailSource });
        active.followingLink = true;
        if (event.isTrusted && !event.defaultPrevented && link.matches('[data-discover-kind="vocabulary"], [data-discover-kind="grammar"], [data-discover-kind="reference"]')) {
          onSourceOpen?.(link.dataset.discoverResult);
        }
        if (link.matches('[data-trail-source]')) close();
      }
      if (button?.matches('[data-trail-open], [data-trail-due-open], [data-trail-reveal], [data-trail-choice], [data-trail-next],'
        + ' [data-trail-transfer], [data-trail-model], [data-trail-model-missing], [data-trail-rate], [data-trail-transfer-next], [data-trail-summary], [data-trail-retry], [data-trail-restart]')) {
        persist({ touch: true });
      }
    }, { signal: controller.signal });

    function restoreFocus() {
      if (!pendingFocus || dialog.open) return;
      const target = pendingFocus === 'search' ? input : pendingFocus === 'filter' ? select
        : resultLinks().find(link => link.dataset.discoverResult === pendingFocus);
      if (target) {
        pendingFocus = undefined;
        target.focus({ preventScroll: true });
      }
    }

    function refresh() {
      if (!host.isConnected || mountUrl !== location.href || composing) return;
      const focus = document.activeElement?.dataset.discoverResult;
      renderSearch();
      if (focus) resultLinks().find(link => link.dataset.discoverResult === focus)?.focus({ preventScroll: true });
      restoreFocus();
    }

    function finishBoot() {
      ready = true;
      active.ready = true;
      refresh();
      // A feedback page reached during the early render can now link to its source.
      if (!dialog.open || !currentTrail) return;
      const scroll = dialog.scrollTop;
      const recapOpen = dialogBody.querySelector('.discover-recap-details')?.open;
      pendingSource ||= document.activeElement?.dataset.trailSource;
      if (transferView === 'model' || Number.isInteger(answers[asked])) renderDialog('feedback');
      else if (!transferView && asked === questions.length) renderDialog('step');
      const recap = dialogBody.querySelector('.discover-recap-details');
      if (recap && recapOpen) recap.open = true;
      dialog.scrollTop = scroll;
      restoreTrailSource();
    }

    function dispose() {
      controller.abort();
      close();
    }

    window.addEventListener('pagehide', () => {
      if (!active?.followingLink) persist();
    }, { signal: controller.signal });
    active = { host, url: mountUrl, scope, ready, resumeReady, get touchedAt() { return touchedAt; },
      snapshot, dispose, refresh, finishBoot, showQueueControls };
    renderSearch();
    renderDue();
    resumeNote.hidden = !touchedAt;
    const deepLink = selectedTrail();
    const query = new URLSearchParams(location.hash.split('?')[1]);
    const questionId = query.get('question');
    const transferCue = deepLink === 'tara' ? query.get('transfer') : null;
    const selectedQuestion = deepLink && contrastTrailById.get(deepLink)?.questions.find(question => question.id === questionId);
    const reopen = restored?.trail?.id || (!trailDismissed && deepLink);
    if (reopen || restored) requestAnimationFrame(() => {
      if (controller.signal.aborted || !host.isConnected || mountUrl !== location.href) return;
      if (Number.isFinite(restored?.scroll)) window.scrollTo({ top: restored.scroll, behavior: 'instant' });
      const target = resultLinks().find(link => link.dataset.discoverResult === restored?.focus)
        || [...dueShelf.querySelectorAll('[data-trail-due-open]')].find(button => button.dataset.trailDueOpen === restored?.trail?.dueTrigger)
        || [...host.querySelectorAll('[data-trail-open]')].find(button => button.dataset.trailOpen === restored?.trail?.trailTrigger);
      if (reopen) openTrail(reopen, target, restored?.trail
        || (selectedQuestion ? { questions: [selectedQuestion.id], retryMode: 'missed' } : transferCue ? { transferCue } : undefined));
      else restoreFocus();
    });
  }
  return { mountDiscovery, searchMaterials, prewarm };
}

function fillBlank(question) {
  return question.sentence.replace('＿＿', question.choices[question.answer]);
}
