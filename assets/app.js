/* ============================================================
   PAW LAB · Animal Soul Report
   Vanilla JS · no build step · all answers stay in the browser
   ============================================================ */
(function () {
  'use strict';

  const DATA = window.PAWLAB;
  if (!DATA) return;

  const { TYPES, TYPE_ORDER, QUESTIONS, SCORE_BONUS, RADAR_AXES, META, DUO_PAIRS } = DATA;
  const TOTAL = 16;
  const ROTATION_ORDER = (() => {
    const seq = [];
    for (let i = 0; i < 8; i += 1) seq.push(i);
    for (let i = 16; i < 24; i += 1) seq.push(i);
    for (let i = 8; i < 16; i += 1) seq.push(i);
    return seq;
  })();

  function pickQuestions(offset) {
    const list = [];
    for (let i = 0; i < TOTAL; i += 1) {
      list.push(QUESTIONS[ROTATION_ORDER[(Number(offset) + i + 24) % 24]]);
    }
    return list;
  }
  const KEYS = {
    progress: 'pawlab.progress.v2',
    result: 'pawlab.result.v2',
    nickname: 'pawlab.nickname.v2'
  };
  const DEFAULT_NAME = '亲爱的灵魂探险家';
  const SHARED_NAME = '一位灵魂探险家';
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const pad2 = (n) => String(n).padStart(2, '0');
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const views = {
    cover: $('#view-cover'),
    quiz: $('#view-quiz'),
    loading: $('#view-loading'),
    result: $('#view-result')
  };

  const state = {
    currentView: 'cover',
    index: 0,
    answers: new Array(TOTAL).fill(null),
    locked: false,
    startedAt: 0,
    result: null,
    isShared: false,
    questions: pickQuestions(0),
    rotation: 0,
    nickname: '',
    loadingInterval: null,
    loadingTimers: [],
    toastTimer: null,
    confettiTimer: null,
    scrollTicking: false,
    posterCache: null,
    posterJob: null,
    duo: { taId: null },
    lastFocused: null
  };

  const chapters = $$('[data-chapter]');
  const navButtons = $$('#reportNav button');

  /* ============================================================
     Utilities & storage
     ============================================================ */

  function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));
  }

  function readJSON(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function removeStored(key) {
    try { localStorage.removeItem(key); } catch (e) { /* file:// or private mode */ }
  }

  function loadNickname() {
    try {
      return (localStorage.getItem(KEYS.nickname) || '').slice(0, 12);
    } catch (e) {
      return '';
    }
  }

  function saveNickname(value) {
    try {
      if (value) localStorage.setItem(KEYS.nickname, value);
      else localStorage.removeItem(KEYS.nickname);
    } catch (e) { /* ignore */ }
  }

  function getDisplayName() {
    if (state.isShared) return SHARED_NAME;
    return state.nickname || DEFAULT_NAME;
  }

  function getPosterName() {
    if (state.isShared) return SHARED_NAME;
    return state.nickname || DEFAULT_NAME;
  }

  function formatDate(timestamp) {
    const d = new Date(Number(timestamp) || Date.now());
    if (Number.isNaN(d.getTime())) return formatDate(Date.now());
    return `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())}`;
  }

  function formatDuration(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return '';
    const totalSeconds = Math.max(1, Math.round(ms / 1000));
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return m ? `${m} 分 ${s} 秒` : `${s} 秒`;
  }

  function loadProgress() {
    const data = readJSON(KEYS.progress);
    if (!data || data.v !== 2 || !Array.isArray(data.answers) || data.answers.length !== TOTAL) return null;
    const answers = data.answers.map((value) => (
      Number.isInteger(value) && value >= 0 && value < 4 ? value : null
    ));
    const answeredCount = answers.filter((value) => value !== null).length;
    if (!answeredCount) return null;
    let index = Number.isInteger(data.index) && data.index >= 0 && data.index < TOTAL ? data.index : 0;
    if (answers[index] === null) {
      const firstOpen = answers.findIndex((value) => value === null);
      if (firstOpen >= 0) index = firstOpen;
    }
    return {
      answers,
      index,
      answeredCount,
      rotation: Number(data.rotation) || 0,
      startedAt: Number(data.startedAt) || Date.now()
    };
  }

  function persistProgress() {
    const data = {
      v: 2,
      index: state.index,
      answers: state.answers,
      startedAt: state.startedAt || Date.now(),
      updatedAt: Date.now()
    };
    data.rotation = state.rotation;
    writeJSON(KEYS.progress, data);
  }

  function clearProgress() {
    removeStored(KEYS.progress);
  }

  function saveResultToStorage(result) {
    writeJSON(KEYS.result, {
      v: 2,
      typeId: result.type.id,
      scores: result.scores,
      completedAt: result.completedAt,
      durationMs: result.durationMs,
      reportNo: result.reportNo,
      answers: Array.isArray(result.answers) ? result.answers : null,
      rotation: Number(result.rotation) || 0
    });
  }

  function loadSavedResult() {
    const data = readJSON(KEYS.result);
    if (!data || data.v !== 2 || !TYPES[data.typeId] || !data.scores) return null;
    const scores = normalizeScores(data.scores);
    if (!scores) return null;
    const answers = Array.isArray(data.answers) && data.answers.length === TOTAL
      ? data.answers.map((value) => (Number.isInteger(value) && value >= 0 && value < 4 ? value : null))
      : null;
    state.rotation = Number(data.rotation) || 0;
    state.questions = pickQuestions(state.rotation);
    AVAIL = null;
    return buildResult(scores, {
      typeId: data.typeId,
      completedAt: Number(data.completedAt) || Date.now(),
      durationMs: Number(data.durationMs) || 0,
      isShared: false,
      answers
    });
  }

  function loadSavedResultRaw() {
    const data = readJSON(KEYS.result);
    if (!data || data.v !== 2) return null;
    return data;
  }

  function normalizeScores(rawScores) {
    if (!rawScores || typeof rawScores !== 'object') return null;
    const scores = {};
    for (const id of TYPE_ORDER) {
      const value = Number(rawScores[id]);
      if (!Number.isFinite(value) || value < 0 || value > 99) return null;
      scores[id] = Math.round(value);
    }
    return scores;
  }

  /* ============================================================
     Result computation
     ============================================================ */

  function computeScoresFromAnswers(answers) {
    const scores = {};
    const lastHit = {};
    TYPE_ORDER.forEach((id) => { scores[id] = 0; lastHit[id] = -1; });

    answers.forEach((optionIndex, questionIndex) => {
      if (!Number.isInteger(optionIndex)) return;
      const option = state.questions[questionIndex]?.options[optionIndex];
      if (!option) return;
      Object.entries(option.scores).forEach(([id, value]) => {
        if (!(id in scores)) return;
        scores[id] += value;
        lastHit[id] = questionIndex;
      });
    });

    Object.entries(SCORE_BONUS).forEach(([id, value]) => {
      if (id in scores) scores[id] += value;
    });

    return { scores, lastHit };
  }

  function makeReportNo(type, scores, completedAt) {
    const date = new Date(completedAt);
    const checksum = TYPE_ORDER.reduce((total, id, index) => (
      total + (Number(scores[id]) || 0) * (index + 7)
    ), 0);
    const code = String((checksum * 97 + type.order * 113) % 100000).padStart(5, '0');
    return `PAW-${String(date.getFullYear()).slice(-2)}-${code}`;
  }

  let AVAIL = null;

  function buildAvailability() {
    const avail = {};
    TYPE_ORDER.forEach((id) => { avail[id] = 0; });
    state.questions.forEach((question) => {
      question.options.forEach((option) => {
        Object.entries(option.scores).forEach(([id, value]) => {
          avail[id] = (avail[id] || 0) + value;
        });
      });
    });
    return avail;
  }

  function fitScores(scores) {
    if (!AVAIL) AVAIL = buildAvailability();
    const fits = {};
    TYPE_ORDER.forEach((id) => {
      // 伪计数平滑，避免题量较少的人格因方差更大而更容易胜出
      fits[id] = ((Number(scores[id]) || 0) + 4) / (Math.max(1, AVAIL[id] || 1) + 16);
    });
    return fits;
  }

  function buildSpectrum(scores, topId) {
    const fits = fitScores(scores);
    const maxFit = Math.max(...Object.values(fits), 1e-9);
    const rows = TYPE_ORDER.map((id) => {
      const raw = Number(scores[id]) || 0;
      const fit = fits[id] || 0;
      const ratio = fit / maxFit;
      let pct = Math.round(34 + Math.pow(ratio, 1.25) * 60);
      if (id === topId) pct = 94;
      else pct = Math.min(90, Math.max(28, pct));
      return { ...TYPES[id], raw, pct };
    });
    rows.sort((a, b) => (
      Number(b.id === topId) - Number(a.id === topId) ||
      b.raw - a.raw ||
      a.order - b.order
    ));
    return rows;
  }

  function buildResult(scores, options = {}) {
    const cleanScores = {};
    TYPE_ORDER.forEach((id) => { cleanScores[id] = Math.max(0, Math.round(Number(scores[id]) || 0)); });
    const fits = fitScores(cleanScores);
    const maxFit = Math.max(...Object.values(fits));
    let topId = options.typeId && TYPES[options.typeId] ? options.typeId : null;
    if (!topId || fits[topId] < maxFit - 1e-9) {
      topId = TYPE_ORDER
        .slice()
        .sort((a, b) => fits[b] - fits[a] || cleanScores[b] - cleanScores[a] || TYPES[a].order - TYPES[b].order)[0];
    }
    const type = TYPES[topId];
    const spectrum = buildSpectrum(cleanScores, topId);
    const secondary = spectrum.find((row) => row.id !== topId) || spectrum[1];
    const completedAt = Number(options.completedAt) || Date.now();
    const answers = Array.isArray(options.answers) && options.answers.length === TOTAL
      ? options.answers.map((value) => (Number.isInteger(value) && value >= 0 && value < 4 ? value : null))
      : null;
    return {
      type,
      scores: cleanScores,
      spectrum,
      secondary,
      completedAt,
      durationMs: Number(options.durationMs) || 0,
      isShared: !!options.isShared,
      reportNo: makeReportNo(type, cleanScores, completedAt),
      answers,
      rotation: Number(options.rotation) || 0
    };
  }

  function computeResult(answers, startedAt) {
    const { scores, lastHit } = computeScoresFromAnswers(answers);
    const fits = fitScores(scores);
    const topId = TYPE_ORDER
      .slice()
      .sort((a, b) => (
        fits[b] - fits[a] ||
        scores[b] - scores[a] ||
        lastHit[b] - lastHit[a] ||
        TYPES[a].order - TYPES[b].order
      ))[0];
    return buildResult(scores, {
      typeId: topId,
      completedAt: Date.now(),
      durationMs: startedAt ? Date.now() - startedAt : 0,
      isShared: false,
      answers: answers.slice()
    });
  }

  /* ============================================================
     URL state / share links
     ============================================================ */

  function makeShareHash(result) {
    const params = new URLSearchParams();
    params.set('v', '2');
    params.set('r', result.type.id);
    params.set('s', TYPE_ORDER.map((id) => result.scores[id]).join('.'));
    params.set('t', String(result.completedAt));
    params.set('o', String(Number(result.rotation) || 0));
    if (Array.isArray(result.answers) && result.answers.length === TOTAL) {
      params.set('a', result.answers.map((value) => (value == null ? '9' : String(value))).join(''));
    }
    return params.toString();
  }

  function setResultHash(result) {
    if (!/^https?:$/i.test(location.protocol)) return;
    try {
      const base = `${location.pathname}${location.search}`;
      history.replaceState(null, '', `${base}#${makeShareHash(result)}`);
    } catch (e) { /* ignore */ }
  }

  function clearHash() {
    try {
      const base = `${location.pathname}${location.search}`;
      history.replaceState(null, '', base);
    } catch (e) { /* ignore */ }
  }

  function buildShareUrl(result) {
    if (!/^https?:$/i.test(location.protocol)) return '';
    try {
      const url = new URL(location.href);
      url.hash = makeShareHash(result);
      return url.href;
    } catch (e) {
      return '';
    }
  }

  function parseHashResult() {
    const raw = location.hash.replace(/^#/, '');
    if (!raw) return null;
    try {
      const params = new URLSearchParams(raw);
      if (params.get('v') !== '2') return null;
      const typeId = params.get('r');
      if (!TYPES[typeId]) return null;
      const rotation = Math.min(23, Math.max(0, Number(params.get('o')) || 0));
      state.questions = pickQuestions(rotation);
      AVAIL = null;
      const rawScores = (params.get('s') || '').split('.');
      if (rawScores.length !== TYPE_ORDER.length) return null;
      const scores = {};
      for (let i = 0; i < TYPE_ORDER.length; i += 1) {
        const number = Number(rawScores[i]);
        if (!Number.isFinite(number) || number < 0 || number > 99) return null;
        scores[TYPE_ORDER[i]] = Math.round(number);
      }
      let completedAt = Number(params.get('t'));
      if (!Number.isFinite(completedAt) || completedAt < 946684800000 || completedAt > Date.now() + 86400000) {
        completedAt = Date.now();
      }
      let answers = null;
      const rawAnswers = (params.get('a') || '').split('');
      if (rawAnswers.length === TOTAL) {
        const parsed = rawAnswers.map((ch) => (/[0-3]/.test(ch) ? Number(ch) : null));
        if (parsed.every((value, index) => value !== null || rawAnswers[index] === '9')) {
          answers = parsed.map((value) => (value === null ? null : value));
        }
      }
      return buildResult(scores, {
        typeId,
        completedAt,
        isShared: true,
        answers,
        rotation
      });
    } catch (e) {
      return null;
    }
  }

  function isSameAsSaved(result) {
    const saved = loadSavedResultRaw();
    if (!saved) return false;
    return saved.typeId === result.type.id &&
      Number(saved.completedAt) === Number(result.completedAt) &&
      TYPE_ORDER.every((id) => Number(saved.scores?.[id]) === result.scores[id]);
  }

  /* ============================================================
     View routing
     ============================================================ */

  function showView(name) {
    Object.entries(views).forEach(([key, el]) => {
      el.classList.toggle('is-active', key === name);
    });
    state.currentView = name;
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (name === 'cover') {
      document.title = '动物灵魂图鉴 · 16 题深度动物人格测试｜PAW LAB';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#FFF8EF');
      refreshCover();
      updateSharedUI();
    }
    if (name === 'result') {
      updateSharedUI();
      window.requestAnimationFrame(updateReadingProgress);
    }
  }

  function refreshCover() {
    const progress = loadProgress();
    const saved = loadSavedResult();
    const hasProgress = !!progress;

    const label = hasProgress ? '继续上次测试' : '开始深度测试';
    [$('#startBtn'), $('#startBtnBottom')].forEach((button) => {
      const labelEl = button?.querySelector('.btn-label');
      if (labelEl) labelEl.textContent = label;
    });

    const freshBtn = $('#freshBtn');
    freshBtn.hidden = !hasProgress;

    const lastBtn = $('#lastResultBtn');
    if (saved) {
      lastBtn.hidden = false;
      $('#lastTypeName').textContent = `${saved.type.emoji} ${saved.type.name}`;
    } else {
      lastBtn.hidden = true;
    }

    if (hasProgress) {
      const remaining = TOTAL - progress.answeredCount;
      const firstOpen = progress.index + 1;
      $('#startBtn').title = `继续第 ${firstOpen} 题，还剩 ${remaining} 题`;
    } else {
      $('#startBtn').removeAttribute('title');
    }
  }

  /* ============================================================
     Quiz
     ============================================================ */

  function beginNewTest() {
    let counter = 0;
    try { counter = Number(localStorage.getItem('pawlab.rotation.v2')) || 0; } catch (e) { /* ignore */ }
    state.rotation = counter % 24;
    try { localStorage.setItem('pawlab.rotation.v2', String(counter + 1)); } catch (e) { /* ignore */ }
    state.questions = pickQuestions(state.rotation);
    AVAIL = null;
    state.index = 0;
    state.answers = new Array(TOTAL).fill(null);
    state.locked = false;
    state.startedAt = Date.now();
    state.result = null;
    state.isShared = false;
    invalidatePoster();
    clearHash();
    persistProgress();
    updateSharedUI();
    showView('quiz');
    renderQuestion();
  }

  function resumeTest(progress) {
    state.index = progress.index;
    state.answers = progress.answers.slice();
    state.rotation = Number(progress.rotation) || 0;
    state.questions = pickQuestions(state.rotation);
    AVAIL = null;
    state.locked = false;
    state.startedAt = progress.startedAt;
    state.result = null;
    state.isShared = false;
    invalidatePoster();
    clearHash();
    updateSharedUI();
    persistProgress();
    showView('quiz');
    renderQuestion();
  }

  function handlePrimaryStart() {
    const progress = loadProgress();
    if (progress) resumeTest(progress);
    else beginNewTest();
  }

  function answeredCount() {
    return state.answers.filter((value) => value !== null).length;
  }

  function updateQuizProgress() {
    const current = state.index + 1;
    const answered = answeredCount();
    const pct = Math.round((answered / TOTAL) * 100);
    $('#qCount').innerHTML = `${pad2(current)} <span>/ ${pad2(TOTAL)}</span>`;
    $('#progressFill').style.width = `${pct}%`;
    $('#qPercent').textContent = `${pct}% 已完成`;
    $('#qPhase').textContent = state.questions[state.index].kicker;
  }

  function renderQuestion() {
    const question = state.questions[state.index];
    const optionsEl = $('#options');
    const quizMain = $('.quiz-main');

    updateQuizProgress();
    $('#qKicker').textContent = question.kicker;
    $('#qNumber').textContent = `Q${state.index + 1}`;
    $('#qText').textContent = question.text;

    const isFirst = state.index === 0;
    $('#backLabel').textContent = isFirst ? '封面' : '上一题';
    $('#backBtn').setAttribute('aria-label', isFirst ? '返回封面' : '返回上一题');
    $('#prevBtn').textContent = isFirst ? '← 返回封面' : '← 上一题';

    optionsEl.innerHTML = '';
    const letters = ['A', 'B', 'C', 'D'];
    question.options.forEach((option, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'option';
      button.dataset.index = String(index);
      if (state.answers[state.index] === index) button.classList.add('is-selected');
      const letter = document.createElement('span');
      letter.className = 'option-letter';
      letter.textContent = letters[index];
      const text = document.createElement('span');
      text.className = 'option-text';
      text.textContent = option.text;
      const check = document.createElement('span');
      check.className = 'option-check';
      check.setAttribute('aria-hidden', 'true');
      check.textContent = '✓';
      button.append(letter, text, check);
      button.addEventListener('click', () => chooseOption(index));
      optionsEl.appendChild(button);
    });

    quizMain.classList.remove('is-entering');
    void quizMain.offsetWidth;
    quizMain.classList.add('is-entering');
    window.scrollTo({ top: 0, behavior: 'auto' });
    window.setTimeout(() => $('#qText').focus({ preventScroll: true }), 70);
  }

  function advanceFromQuestion() {
    if (state.index >= TOTAL - 1) {
      finishQuiz();
      return;
    }
    state.index += 1;
    persistProgress();
    renderQuestion();
  }

  function chooseOption(optionIndex) {
    if (state.locked) return;
    const previous = state.answers[state.index];

    if (previous === optionIndex) {
      advanceFromQuestion();
      return;
    }

    state.locked = true;
    state.answers[state.index] = optionIndex;
    persistProgress();

    $$('.option').forEach((button, index) => {
      button.classList.toggle('is-selected', index === optionIndex);
      button.classList.toggle('is-dimmed', index !== optionIndex);
      if (index !== optionIndex) button.classList.remove('is-selected');
    });

    const pct = Math.round((answeredCount() / TOTAL) * 100);
    $('#progressFill').style.width = `${pct}%`;
    $('#qPercent').textContent = `${pct}% 已完成`;

    if (navigator.vibrate) {
      try { navigator.vibrate(8); } catch (e) { /* unsupported */ }
    }

    window.setTimeout(() => {
      state.locked = false;
      advanceFromQuestion();
    }, 390);
  }

  function goBack() {
    if (state.locked) return;
    if (state.index === 0) {
      persistProgress();
      showView('cover');
      return;
    }
    state.index -= 1;
    persistProgress();
    renderQuestion();
  }

  /* ============================================================
     Finish & loading state
     ============================================================ */

  function finishQuiz() {
    if (state.answers.some((value) => value === null)) return;
    state.locked = true;
    const result = computeResult(state.answers, state.startedAt);
    state.result = result;
    state.isShared = false;
    invalidatePoster();
    saveResultToStorage(result);
    clearProgress();
    updateSharedUI();
    showLoading();

    state.loadingTimers.forEach((timer) => clearTimeout(timer));
    state.loadingTimers = [];
    window.clearInterval(state.loadingInterval);

    const messages = [
      '扫描你的 16 个社交选择…',
      '绘制你的灵魂能量雷达…',
      '寻找与你共振的动物原型…',
      '撰写你的专属灵魂报告…'
    ];
    let step = 0;
    $('#loadingText').textContent = messages[0];
    $('#loadingBar').style.width = '8%';
    state.loadingInterval = window.setInterval(() => {
      step = Math.min(step + 1, messages.length - 1);
      $('#loadingText').textContent = messages[step];
      $('#loadingBar').style.width = `${18 + step * 22}%`;
    }, 610);

    state.loadingTimers.push(window.setTimeout(() => {
      $('#loadingBar').style.width = '100%';
    }, 780));

    state.loadingTimers.push(window.setTimeout(() => {
      window.clearInterval(state.loadingInterval);
      renderReport(result, { shared: false, celebrate: true });
    }, 2650));
  }

  function showLoading() {
    Object.values(views).forEach((view) => view.classList.remove('is-active'));
    views.loading.classList.add('is-active');
    state.currentView = 'loading';
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /* ============================================================
     Report rendering
     ============================================================ */

  function setText(selector, value) {
    const node = $(selector);
    if (node) node.textContent = value == null ? '' : String(value);
  }

  function renderRadar(type) {
    const cx = 190;
    const cy = 152;
    const radius = 91;
    const angles = [-90, -18, 54, 126, 198];
    const values = type.radar;
    const accents = type.accent;

    const point = (scale, index) => {
      const rad = (angles[index] * Math.PI) / 180;
      return [
        cx + Math.cos(rad) * radius * scale,
        cy + Math.sin(rad) * radius * scale
      ];
    };
    const polygon = (scale) => angles.map((_, index) => point(scale, index).map((n) => n.toFixed(1)).join(',')).join(' ');

    let grid = '';
    [0.25, 0.5, 0.75, 1].forEach((scale) => {
      grid += `<polygon points="${polygon(scale)}" fill="none" stroke="rgba(34,29,23,${scale === 1 ? 0.24 : 0.1})" stroke-width="${scale === 1 ? 1.2 : 0.8}"/>`;
    });

    let axes = '';
    angles.forEach((angle, index) => {
      const [x, y] = point(1, index);
      axes += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(34,29,23,.11)" stroke-width="1"/>`;
    });

    const coords = values.map((value, index) => point(Math.max(0.08, value / 100), index));
    const dataPolygon = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const dots = coords.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" fill="${accents}" stroke="#FFFDF8" stroke-width="1.5"/>`).join('');

    const labels = [
      { x: cx, y: 28, anchor: 'middle' },
      { x: cx + radius + 44, y: cy - 26, anchor: 'start' },
      { x: cx + radius * 0.62 + 35, y: cy + radius + 42, anchor: 'middle' },
      { x: cx - radius * 0.62 - 35, y: cy + radius + 42, anchor: 'middle' },
      { x: cx - radius - 44, y: cy - 26, anchor: 'end' }
    ];
    const labelMarkup = RADAR_AXES.map((axis, index) => {
      const p = labels[index];
      return `<text x="${p.x}" y="${p.y}" text-anchor="${p.anchor}" fill="#6F6559" font-size="10" font-weight="600" font-family="-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif">${axis}</text>`;
    }).join('');

    $('#radarChart').innerHTML = `
      <svg viewBox="0 0 380 300" role="img" aria-label="五维人格雷达图：${RADAR_AXES.map((axis, i) => `${axis} ${values[i]} 分`).join('，')}">
        <defs>
          <radialGradient id="radarGlow" cx="50%" cy="50%" r="60%">
            <stop offset="0%" stop-color="${accents}" stop-opacity=".22"/>
            <stop offset="100%" stop-color="${accents}" stop-opacity=".05"/>
          </radialGradient>
        </defs>
        ${grid}
        ${axes}
        <polygon points="${dataPolygon}" fill="url(#radarGlow)" stroke="${accents}" stroke-width="2.2" stroke-linejoin="round"/>
        ${dots}
        <circle cx="${cx}" cy="${cy}" r="2.3" fill="${accents}"/>
        ${labelMarkup}
      </svg>
    `;

    const axisNotes = {
      '社交能量': {
        high: '你能从人群里获得能量，越聊越打开。',
        low: '你更需要独处回血，人一多电量掉得很快。'
      },
      '情感浓度': {
        high: '你在关系里投入得很深，爱憎都认真。',
        low: '你习惯把情绪收在里面，用行动而不是语言表达。'
      },
      '洞察力': {
        high: '你看得比别人多，也更容易先一步读懂局势。',
        low: '你更愿意相信直接感受，不被过度分析困住。'
      },
      '行动力': {
        high: '想到就会去做，行动本身会给你确定性。',
        low: '你需要想清楚再动，慢一点反而更稳。'
      },
      '松弛感': {
        high: '你自带稳定器，不容易被外界节奏带走。',
        low: '你对自己要求很高，停不下来是你的常态。'
      }
    };

    const sortedAxes = RADAR_AXES.map((axis, index) => ({ axis, value: values[index] }))
      .sort((a, b) => b.value - a.value);
    const peak = sortedAxes[0];
    const valley = sortedAxes[sortedAxes.length - 1];
    const peakNote = axisNotes[peak.axis][peak.value >= 60 ? 'high' : 'low'];
    const valleyNote = axisNotes[valley.axis][valley.value >= 60 ? 'high' : 'low'];

    $('#radarTitle').textContent = `你的能量峰值是「${peak.axis}」`;
    $('#radarSummary').textContent = `${peakNote}相对低的是「${valley.axis}」：${valleyNote}这不是好坏，只是你的能量分配方式。`;
    $('#radarLegend').innerHTML = RADAR_AXES.map((axis, index) => (
      `<span>${axis} ${values[index]}</span>`
    )).join('');
  }

  function renderReport(result, options = {}) {
    const { type, spectrum, secondary } = result;
    const shared = options.shared === true;
    state.result = result;
    state.isShared = shared;
    invalidatePoster();

    document.documentElement.style.setProperty('--type-accent', type.accent);
    document.documentElement.style.setProperty('--type-soft', type.soft);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', type.soft);

    setText('#reportNo', result.reportNo);
    setText('#reportDate', formatDate(result.completedAt));
    setText('#animalEmoji', type.emoji);
    setText('#typeName', type.name);
    setText('#typeEn', type.en);
    setText('#tagline', type.tagline);
    setText('#typeCode', type.code);
    setText('#coverQuote', `“${type.quote}”`);
    setText('#summaryText', type.summary);
    setText('#analysisLede', type.analysis[0]);
    const coverTraits = Array.isArray(type.traits) ? type.traits : type.keywords.slice(0, 3);
    $('#coverTraits').innerHTML = coverTraits.map((trait) => `<span class="trait">${escapeHTML(trait)}</span>`).join('');
    $('#keywordList').innerHTML = type.keywords.map((keyword) => `<span>${escapeHTML(keyword)}</span>`).join('');
    const mouthpiece = $('#mouthpieceLine');
    if (mouthpiece) {
      if (type.mouthpiece) {
        mouthpiece.hidden = false;
        mouthpiece.innerHTML = `<b>🖤 你的嘴替</b> ${escapeHTML(type.mouthpiece)}`;
      } else {
        mouthpiece.hidden = true;
      }
    }
    $('#analysisBody').innerHTML = type.analysis.slice(1).map((paragraph) => `<p>${escapeHTML(paragraph)}</p>`).join('');
    $('#analysisBehind').hidden = true;
    $('#pullQuote').textContent = type.quote;
    setNameDisplay();
    updateSharedUI();

    renderRadar(type);

    $('#powerList').innerHTML = type.powers.map((power, index) => `
      <article class="gift-card">
        <span class="gift-index">0${index + 1}</span>
        <div><h3>${escapeHTML(power.title)}</h3><p>${escapeHTML(power.text)}</p></div>
      </article>
    `).join('');

    $('#shadowList').innerHTML = type.shadows.map((shadow, index) => `
      <div class="shadow-item">
        <h3><span>0${index + 1}</span>${escapeHTML(shadow.title)}</h3>
        <p>${escapeHTML(shadow.text)}</p>
      </div>
    `).join('');

    setText('#socialStyle', type.social.style);
    setText('#socialBattery', `${type.social.battery}%`);
    setText('#socialText', type.social.text);
    setText('#loveTitle', type.love.title);
    setText('#loveText', type.love.text);
    setText('#workTitle', type.work.title);
    setText('#workText', type.work.text);
    setText('#friendshipText', type.friendship);
    setText('#conflictText', type.conflict);

    setText('#matchEmoji', type.match.emoji);
    setText('#matchName', type.match.name);
    setText('#matchText', type.match.text);
    setText('#rivalEmoji', type.rival.emoji);
    setText('#rivalName', type.rival.name);
    setText('#rivalText', type.rival.text);
    setText('#matchScore', `${94 + (type.order % 4)}%`);
    setText('#rivalScore', `${86 + ((type.order * 3) % 9)}%`);

    $('#growthList').innerHTML = type.growth.map((item, index) => `
      <article class="growth-item">
        <span class="growth-no">0${index + 1}</span>
        <div class="growth-content"><h3>${escapeHTML(item.title)}</h3><p>${escapeHTML(item.text)}</p></div>
      </article>
    `).join('');

    $('#careList').innerHTML = type.care.map((item) => `
      <div class="care-item"><span class="care-check">✓</span><span>${escapeHTML(item)}</span></div>
    `).join('');
    setText('#luckyColor', type.lucky.color);
    $('#luckyDot').style.background = type.lucky.hex;
    setText('#luckyItem', type.lucky.item);
    setText('#luckyEmoji', type.lucky.emoji);
    setText('#luckyTime', type.lucky.time);
    setText('#blessingLine', `🐾 ${type.blessing}`);

    $('#spectrumList').innerHTML = spectrum.map((row) => `
      <div class="spectrum-row">
        <div class="spectrum-label"><span class="e">${row.emoji}</span><span>${row.short}</span>${row.id === type.id ? '<span class="top-flag">本命</span>' : ''}</div>
        <div class="spectrum-track"><span class="spectrum-fill" data-pct="${row.pct}" style="--bar-color:${row.accent}"></span></div>
        <div class="spectrum-pct">${row.pct}%</div>
      </div>
    `).join('');
    setText('#secondaryType', secondary.name);
    renderWhyMe(result);
    resetDuo();

    showView('result');
    setResultHash(result);
    updateDocumentTitle();
    updateReportNav();
    window.setTimeout(() => {
      const fill = $('#socialBatteryFill');
      if (fill) fill.style.width = `${type.social.battery}%`;
      $$('#spectrumList .spectrum-fill').forEach((bar) => {
        bar.style.width = `${bar.dataset.pct}%`;
      });
    }, 280);

    if (options.celebrate) launchConfetti();
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', type.soft);
    updateReadingProgress();

    window.setTimeout(() => {
      if (state.result) {
        getPoster(result).catch(() => { /* 预生成失败时，保存时会再次尝试 */ });
      }
    }, 900);
  }

  function keyChoices(result) {
    const answers = result.answers;
    if (!Array.isArray(answers)) return [];
    const rows = [];
    answers.forEach((optionIndex, qi) => {
      if (!Number.isInteger(optionIndex)) return;
      const option = state.questions[qi]?.options[optionIndex];
      if (!option) return;
      const gain = option.scores[result.type.id] || 0;
      if (gain > 0) rows.push({ qi, kicker: state.questions[qi].kicker, text: option.text, gain });
    });
    rows.sort((a, b) => b.gain - a.gain || a.qi - b.qi);
    return rows.slice(0, 3);
  }

  function renderWhyMe(result) {
    const section = $('#whyMeSection');
    const list = $('#whyMeList');
    const rows = keyChoices(result);
    if (!section || !list) return;
    if (!rows.length) {
      section.hidden = true;
      return;
    }
    $('#whyMeType').textContent = result.type.name;
    list.innerHTML = rows.map((row) => `
      <div class="why-item">
        <span class="why-q">Q${row.qi + 1} · ${escapeHTML(row.kicker)}</span>
        <span class="why-answer">“${escapeHTML(row.text)}”</span>
        <span class="why-gain">${escapeHTML(result.type.short)} +${row.gain}</span>
      </div>
    `).join('');
    section.hidden = false;
  }

  function resetDuo() {
    state.duo = { taId: null };
    const section = $('#duoSection');
    if (section) section.hidden = true;
    const input = $('#duoLinkInput');
    if (input) input.value = '';
  }

  function duoKey(aId, bId) {
    return TYPE_ORDER.indexOf(aId) <= TYPE_ORDER.indexOf(bId) ? `${aId}-${bId}` : `${bId}-${aId}`;
  }

  function duoScore(aId, bId) {
    const a = TYPES[aId].order;
    const b = TYPES[bId].order;
    return 79 + ((a * 7 + b * 11 + a * b) % 21);
  }

  function openDuoDialog() {
    if (!state.result) return;
    const dialog = $('#duoDialog');
    const picker = $('#duoPicker');
    if (!dialog || !picker) return;
    picker.innerHTML = TYPE_ORDER.map((id) => {
      const t = TYPES[id];
      const active = state.duo && state.duo.taId === id ? ' is-active' : '';
      return `<button type="button" class="duo-pick${active}" data-id="${id}"><span class="e">${t.emoji}</span><span>${t.short}</span></button>`;
    }).join('');
    picker.querySelectorAll('.duo-pick').forEach((button) => {
      button.addEventListener('click', () => {
        picker.querySelectorAll('.duo-pick').forEach((b) => b.classList.remove('is-active'));
        button.classList.add('is-active');
        const input = $('#duoLinkInput');
        if (input) input.value = '';
      });
    });
    const input = $('#duoLinkInput');
    if (input) input.value = '';
    openDialog(dialog, picker.querySelector('.duo-pick'));
  }

  function parseTaFromLink(value) {
    const text = String(value || '').trim();
    if (!text) return null;
    try {
      const url = new URL(text);
      const params = new URLSearchParams((url.hash || '').replace(/^#/, '') || url.search);
      const typeId = params.get('r');
      if (typeId && TYPES[typeId]) return typeId;
    } catch (e) { /* not a URL */ }
    if (TYPES[text]) return text;
    return null;
  }

  function applyDuo() {
    if (!state.result) return;
    let taId = parseTaFromLink($('#duoLinkInput')?.value || '');
    if (!taId) {
      const active = $('#duoPicker .duo-pick.is-active');
      if (active) taId = active.dataset.id;
    }
    if (!taId) {
      toast('先选一下 TA 的动物，或粘贴结果链接');
      return;
    }
    renderDuo(taId);
    closeDialog($('#duoDialog'));
  }

  function renderDuo(taId) {
    const me = state.result.type;
    const ta = TYPES[taId];
    if (!me || !ta) return;
    state.duo = { taId };
    const pair = DUO_PAIRS[duoKey(me.id, taId)] || {
      name: '奇妙的组合',
      spark: '你们的节奏各有千秋，磨合出独特的相处方式。',
      friction: '节奏差异带来的小摩擦，需要耐心对齐。',
      tip: '多表达，少猜测。'
    };
    $('#duoTitle').textContent = `${me.emoji} ${me.short} × ${ta.emoji} ${ta.short}`;
    $('#duoScore').textContent = `${duoScore(me.id, taId)} 分`;
    $('#duoCombo').textContent = `「${pair.name}」`;
    $('#duoSpark').textContent = pair.spark;
    $('#duoFriction').textContent = pair.friction;
    $('#duoTip').textContent = pair.tip;
    const section = $('#duoSection');
    section.hidden = false;
    window.setTimeout(() => {
      section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 250);
  }

  async function copyDuo() {
    if (!state.result || !state.duo || !state.duo.taId) return;
    const me = state.result.type;
    const ta = TYPES[state.duo.taId];
    const pair = DUO_PAIRS[duoKey(me.id, taId)] || {};
    const url = buildShareUrl(state.result);
    const text = `我们的动物合盘：${me.emoji} ${me.short} × ${ta.emoji} ${ta.short}「${pair.name || ''}」· ${duoScore(me.id, taId)} 分\n亮点：${pair.spark || ''}\n摩擦：${pair.friction || ''}\n心法：${pair.tip || ''}\n\n你和 TA 是什么组合？测完来合盘 👉 ${url}`;
    const ok = await copyText(text);
    toast(ok ? '合盘文案已复制 ✨' : '复制失败，请手动选择文本');
  }

  function setChapterCollapsed(chapter, collapsed, toggleButton) {
    const body = chapter.querySelector('.chapter-body');
    const toggle = toggleButton || chapter.querySelector('.chapter-toggle');
    if (!body) return;
    body.hidden = collapsed;
    if (toggle) {
      toggle.textContent = collapsed ? '展开' : '收起';
      toggle.setAttribute('aria-expanded', String(!collapsed));
    }
  }

  function setupChapterFold() {
    chapters.forEach((chapter, index) => {
      const header = chapter.querySelector('.chapter-header');
      if (!header) return;
      const body = document.createElement('div');
      body.className = 'chapter-body';
      while (header.nextElementSibling) body.appendChild(header.nextElementSibling);
      chapter.appendChild(body);
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'chapter-toggle';
      toggle.textContent = '收起';
      toggle.setAttribute('aria-expanded', 'true');
      header.appendChild(toggle);
      const collapsed = index >= 3;
      setChapterCollapsed(chapter, collapsed, toggle);
      const toggleFn = (event) => {
        if (event) event.stopPropagation();
        setChapterCollapsed(chapter, !body.hidden, toggle);
      };
      toggle.addEventListener('click', toggleFn);
      header.addEventListener('click', (event) => {
        if (event.target.closest('a, button')) return;
        toggleFn();
      });
    });
    $('#expandAllBtn').addEventListener('click', () => chapters.forEach((c) => setChapterCollapsed(c, false)));
    $('#collapseAllBtn').addEventListener('click', () => chapters.forEach((c) => setChapterCollapsed(c, true)));
  }

  function renderBeastiary() {
    const list = $('#beastiaryList');
    if (!list) return;
    list.innerHTML = TYPE_ORDER.map((id) => {
      const t = TYPES[id];
      return `<article class="beast-card"><span class="beast-emoji">${t.emoji}</span><h3>${escapeHTML(t.name)}</h3><p class="beast-tagline">${escapeHTML(t.tagline)}</p><p class="beast-mouthpiece">“${escapeHTML(t.mouthpiece || t.quote)}”</p></article>`;
    }).join('');
  }

  function updateDocumentTitle() {
    if (!state.result) return;
    document.title = state.isShared
      ? `好友的动物灵魂：${state.result.type.name}｜PAW LAB`
      : `我的动物灵魂：${state.result.type.name}｜PAW LAB`;
  }

  function setNameDisplay() {
    const name = getDisplayName();
    const button = $('#editNameBtn');
    const isShared = state.isShared;
    button.disabled = isShared;
    button.innerHTML = isShared
      ? escapeHTML(name)
      : `${escapeHTML(name)}<span class="edit-mark" aria-hidden="true">✎</span>`;
    button.setAttribute('aria-label', isShared ? '分享的报告不可署名' : '修改报告署名');
    const label = $('.report-for > span');
    if (label) label.textContent = isShared ? 'SHARED REPORT' : 'REPORT FOR';
  }

  function updateSharedUI() {
    const banner = $('#sharedBanner');
    banner.hidden = !state.isShared || state.currentView !== 'result';
    if (state.isShared && state.result) {
      $('#sharedTitle').textContent = `你正在查看好友的「${state.result.type.name}」报告`;
    }

    const sharing = state.isShared;
    views.result.classList.toggle('is-shared', sharing);
    $('#resultDock').hidden = sharing;
    $('#saveCardBtn').hidden = sharing;
    $('#shareResultBtn').hidden = sharing;
    $('#copyLinkBtn').hidden = sharing;
    $('#duoBtn').hidden = sharing;
    $('#sharedTakeTestBtn').hidden = !sharing;
    $('#restartTop').textContent = sharing ? '我也要测 →' : '再测一次 ↺';

    if (sharing) {
      $('#shareHeading').innerHTML = '现在，<br>轮到你了。';
      $('#shareDescription').textContent = '这是你朋友的灵魂图鉴。16 道情境题，9 章深度报告，测出你自己身体里的那只动物。';
    } else {
      $('#shareHeading').innerHTML = '把你的动物灵魂，<br>交给懂你的人。';
      $('#shareDescription').textContent = '生成一张专属人格卡片，或把这份完整报告发给朋友。看看你们的动物，会碰撞出什么。';
      const saveLabel = '生成人格卡片';
      [$('#saveCardBtn'), $('#dockSaveBtn')].forEach((button) => {
        if (!button) return;
        const label = button.querySelector('.btn-label');
        if (label) label.textContent = saveLabel;
        else button.textContent = saveLabel;
      });
    }
  }

  /* ============================================================
     Reading progress + chapter nav
     ============================================================ */

  function updateReadingProgress() {
    if (state.currentView !== 'result') return;
    const scrollable = document.documentElement.scrollHeight - window.innerHeight;
    const progress = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 1;
    $('#readingBar').style.width = `${progress * 100}%`;
  }

  function updateReportNav() {
    if (state.currentView !== 'result') return;
    let activeId = chapters[0]?.id;
    for (const chapter of chapters) {
      if (chapter.getBoundingClientRect().top <= 120) activeId = chapter.id;
    }
    navButtons.forEach((button) => {
      button.classList.toggle('is-active', button.dataset.scroll === activeId);
    });
  }

  function onWindowScroll() {
    if (state.currentView !== 'result') return;
    if (state.scrollTicking) return;
    state.scrollTicking = true;
    window.requestAnimationFrame(() => {
      updateReadingProgress();
      updateReportNav();
      state.scrollTicking = false;
    });
  }

  function scrollToChapter(id) {
    const target = document.getElementById(id);
    if (!target) return;
    setChapterCollapsed(target, false);
    const nav = $('#reportNav');
    const navHeight = nav ? nav.offsetHeight : 0;
    const y = target.getBoundingClientRect().top + window.scrollY - navHeight - 10;
    window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
  }

  /* ============================================================
     Share functions
     ============================================================ */

  function makeShareText(result, url) {
    const prefix = state.isShared ? '我朋友的动物人格是' : '我测出了';
    const mouthpiece = result.type.mouthpiece ? `\n🖤 ${result.type.mouthpiece}` : '';
    return `${prefix}【${result.type.emoji} ${result.type.name} · ${result.type.tagline}】。\n“${result.type.quote}”${mouthpiece}\n\n16 道情境题，9 章灵魂图鉴。你是哪种隐藏动物？${url ? `\n👉 ${url}` : ''}\n${META.shareHashtags}`;
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (e) { /* fall through */ }
    }
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (e) {
      ok = false;
    }
    textarea.remove();
    return ok;
  }

  async function shareReport() {
    if (!state.result) return;
    const url = buildShareUrl(state.result);
    const text = makeShareText(state.result, url);
    if (url && navigator.share) {
      try {
        await navigator.share({
          title: `${state.result.type.emoji} ${state.result.type.name}｜我的动物灵魂图鉴`,
          text: makeShareText(state.result, ''),
          url
        });
        return;
      } catch (error) {
        if (error && error.name === 'AbortError') return;
      }
    }
    const copied = await copyText(text);
    if (copied) {
      toast(url ? '报告链接和文案已复制，去分享吧 ✨' : '分享文案已复制，部署网页后可携带链接');
    } else {
      toast('复制失败，请长按选择文本');
    }
  }

  async function copyOnlyLink() {
    if (!state.result) return;
    const url = buildShareUrl(state.result);
    if (!url) {
      const copiedText = await copyText(makeShareText(state.result, ''));
      toast(copiedText ? '分享文案已复制；部署到网站后可生成链接' : '请先将网页部署到网站');
      return;
    }
    const copied = await copyText(url);
    toast(copied ? '报告链接已复制，发给朋友吧 ✨' : '复制失败，请手动复制地址栏');
  }

  /* ============================================================
     Poster generation
     ============================================================ */

  function posterKey(result) {
    return `${result.reportNo}|${getPosterName()}|${buildShareUrl(result)}`;
  }

  function invalidatePoster() {
    state.posterCache = null;
    state.posterJob = null;
    const image = $('#posterImage');
    if (image) {
      image.hidden = true;
      image.removeAttribute('src');
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function wrapText(ctx, text, maxWidth) {
    const chars = Array.from(String(text));
    const lines = [];
    let line = '';
    for (const char of chars) {
      const test = line + char;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = char;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function setCanvasFont(ctx, weight, size, family) {
    ctx.font = `${weight} ${size}px ${family}`;
  }

  function drawPill(ctx, text, x, y, options = {}) {
    const font = options.font || '700 21px "PingFang SC","Microsoft YaHei",sans-serif';
    const height = options.height || 44;
    const padX = options.padX || 20;
    ctx.font = font;
    const width = ctx.measureText(text).width + padX * 2;
    roundRect(ctx, x, y, width, height, height / 2);
    ctx.fillStyle = options.fill || '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = options.lineWidth || 2;
    ctx.strokeStyle = options.stroke || '#221D17';
    ctx.stroke();
    ctx.fillStyle = options.color || '#221D17';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + width / 2, y + height / 2 + 1);
    return width;
  }

  function drawQRCode(ctx, text, x, y, size) {
    if (typeof window.qrcode !== 'function') return false;
    const qr = window.qrcode(0, 'M');
    qr.addData(text, 'Byte');
    qr.make();
    const count = qr.getModuleCount();
    const quiet = Math.round(size * 0.09);
    const cell = (size - quiet * 2) / count;
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, x, y, size, size, 10);
    ctx.fill();
    ctx.fillStyle = '#221D17';
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (qr.isDark(row, col)) {
          ctx.fillRect(
            x + quiet + col * cell,
            y + quiet + row * cell,
            Math.ceil(cell + 0.15),
            Math.ceil(cell + 0.15)
          );
        }
      }
    }
    return true;
  }

  function drawPoster(result) {
    const canvas = $('#posterCanvas');
    if (!canvas) throw new Error('poster canvas missing');
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    const { type, spectrum } = result;
    const shareUrl = buildShareUrl(result);
    const displayName = getPosterName().slice(0, 12);
    const sans = '"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';
    const display = '"Arial Black","PingFang SC","Microsoft YaHei",sans-serif';
    const serif = '"Songti SC","Noto Serif SC","STSong",serif';
    const emojiFont = '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#FFF8EF';
    ctx.fillRect(0, 0, W, H);

    // soft background shapes
    ctx.fillStyle = 'rgba(255,77,94,.08)';
    ctx.beginPath(); ctx.arc(-50, 80, 330, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(156,184,216,.2)';
    ctx.beginPath(); ctx.arc(1120, 280, 300, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,230,163,.2)';
    ctx.beginPath(); ctx.arc(1000, 1420, 380, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(118,185,155,.13)';
    ctx.beginPath(); ctx.arc(20, 1270, 250, 0, Math.PI * 2); ctx.fill();

    // paw texture
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.font = `24px ${emojiFont}`;
    ctx.fillStyle = '#B1A495';
    [[34, 220], [1004, 690], [55, 870], [1020, 1110], [140, 1415], [925, 55]].forEach(([x, y], index) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((index % 2 ? -1 : 1) * 0.32);
      ctx.fillText('🐾', 0, 0);
      ctx.restore();
    });
    ctx.restore();

    // card
    ctx.save();
    ctx.shadowColor = 'rgba(34,29,23,.17)';
    ctx.shadowBlur = 36;
    ctx.shadowOffsetY = 16;
    roundRect(ctx, 54, 52, 972, 1334, 46);
    ctx.fillStyle = '#FFFDF8';
    ctx.fill();
    ctx.restore();
    roundRect(ctx, 54, 52, 972, 1334, 46);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#221D17';
    ctx.stroke();

    // decorative rings
    ctx.save();
    ctx.strokeStyle = 'rgba(34,29,23,.09)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 11]);
    ctx.beginPath(); ctx.arc(1060, 240, 176, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(24, 1300, 220, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();

    // header
    ctx.fillStyle = '#221D17';
    ctx.beginPath(); ctx.arc(126, 128, 29, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.fillStyle = '#FFFDF8';
    ctx.beginPath(); ctx.arc(126, 128, 22, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.font = `23px ${emojiFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🐾', 126, 130);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#221D17';
    setCanvasFont(ctx, 900, 30, display);
    ctx.fillText('PAW LAB', 174, 121);
    ctx.fillStyle = '#8B8073';
    setCanvasFont(ctx, 600, 16, sans);
    ctx.fillText('动物灵魂图鉴 · ANIMAL SOUL REPORT', 174, 149);

    // cover number
    roundRect(ctx, 812, 105, 158, 50, 25);
    ctx.fillStyle = '#F7EFE2';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(34,29,23,.28)';
    ctx.stroke();
    ctx.fillStyle = '#4D4439';
    ctx.textAlign = 'center';
    setCanvasFont(ctx, 800, 17, '"Arial","PingFang SC",sans-serif');
    ctx.fillText(`NO. ${type.no} / 08`, 891, 130);

    // divider + report for
    ctx.strokeStyle = 'rgba(34,29,23,.15)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 9]);
    ctx.beginPath(); ctx.moveTo(112, 184); ctx.lineTo(968, 184); ctx.stroke();
    ctx.setLineDash([]);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#8B8073';
    setCanvasFont(ctx, 700, 15, sans);
    ctx.fillText(`REPORT FOR  ·  ${displayName}`, 540, 215);

    // orbit + emoji
    ctx.fillStyle = type.soft;
    ctx.beginPath(); ctx.arc(540, 360, 111, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#221D17';
    ctx.beginPath(); ctx.arc(540, 360, 111, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(34,29,23,.26)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 10]);
    ctx.beginPath(); ctx.arc(540, 360, 133, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `152px ${emojiFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(type.emoji, 540, 372);

    // stamp
    ctx.save();
    ctx.translate(813, 290);
    ctx.rotate(0.075);
    roundRect(ctx, -72, -23, 144, 46, 7);
    ctx.fillStyle = '#FFE6A3';
    ctx.fill();
    ctx.strokeStyle = '#221D17';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#221D17';
    setCanvasFont(ctx, 900, 19, sans);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('我的本命动物', 0, 1);
    ctx.restore();

    // type name
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#221D17';
    setCanvasFont(ctx, 900, 76, display);
    ctx.fillText(type.name, 540, 558);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '9px';
    ctx.fillStyle = '#71675B';
    setCanvasFont(ctx, 700, 17, '"Arial","PingFang SC",sans-serif');
    ctx.fillText(type.en, 544, 598);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

    ctx.fillStyle = '#413A32';
    setCanvasFont(ctx, 700, 27, sans);
    ctx.fillText(type.tagline, 540, 648);

    // traits
    ctx.textBaseline = 'middle';
    setCanvasFont(ctx, 700, 20, sans);
    const posterTraits = Array.isArray(type.traits) ? type.traits : type.keywords.slice(0, 3);
    const traitWidths = posterTraits.map((trait) => ctx.measureText(trait).width + 42);
    const gap = 13;
    const totalWidth = traitWidths.reduce((a, b) => a + b, 0) + gap * (posterTraits.length - 1);
    let traitX = 540 - totalWidth / 2;
    posterTraits.forEach((trait, index) => {
      drawPill(ctx, trait, traitX, 682, {
        height: 45,
        padX: 21,
        fill: '#FFFFFF',
        stroke: '#221D17',
        lineWidth: 1.8,
        font: `700 20px ${sans}`
      });
      traitX += traitWidths[index] + gap;
    });

    // quote box
    roundRect(ctx, 132, 758, 816, 150, 28);
    ctx.fillStyle = 'rgba(255,255,255,.6)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(34,29,23,.33)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 8]);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = type.accent;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    setCanvasFont(ctx, 900, 60, '"Arial","PingFang SC",sans-serif');
    ctx.fillText('“', 166, 823);

    ctx.fillStyle = '#4D443A';
    ctx.textAlign = 'center';
    setCanvasFont(ctx, 500, 26, serif);
    const quoteLines = wrapText(ctx, type.quote, 640);
    const quoteLineHeight = 39;
    const quoteStart = 843 - ((quoteLines.length - 1) * quoteLineHeight) / 2;
    quoteLines.slice(0, 2).forEach((line, index) => {
      ctx.fillText(line, 552, quoteStart + index * quoteLineHeight);
    });

    // spectrum
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#221D17';
    setCanvasFont(ctx, 900, 23, sans);
    ctx.fillText('人格契合度 TOP 3', 132, 965);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#978C7F';
    setCanvasFont(ctx, 600, 14, '"Arial","PingFang SC",sans-serif');
    ctx.fillText('PAW LAB SPECTRUM', 948, 965);

    spectrum.slice(0, 3).forEach((row, index) => {
      const y = 1014 + index * 49;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = `24px ${emojiFont}`;
      ctx.fillText(row.emoji, 132, y);
      ctx.fillStyle = '#4D4439';
      setCanvasFont(ctx, 700, 19, sans);
      ctx.fillText(row.short, 175, y);
      if (row.id === type.id) {
        roundRect(ctx, 251, y - 13, 52, 26, 5);
        ctx.fillStyle = '#221D17';
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        setCanvasFont(ctx, 800, 13, sans);
        ctx.fillText('本命', 277, y + 1);
      }
      roundRect(ctx, 325, y - 7, 493, 14, 7);
      ctx.fillStyle = 'rgba(34,29,23,.075)';
      ctx.fill();
      roundRect(ctx, 325, y - 7, Math.max(12, 493 * row.pct / 100), 14, 7);
      ctx.fillStyle = row.accent;
      ctx.fill();
      ctx.textAlign = 'right';
      ctx.fillStyle = '#221D17';
      setCanvasFont(ctx, 900, 19, '"Arial","PingFang SC",sans-serif');
      ctx.fillText(`${row.pct}%`, 948, y + 1);
    });

    ctx.strokeStyle = 'rgba(34,29,23,.15)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 9]);
    ctx.beginPath(); ctx.moveTo(112, 1165); ctx.lineTo(968, 1165); ctx.stroke();
    ctx.setLineDash([]);

    // footer left
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#4B4136';
    setCanvasFont(ctx, 800, 21, sans);
    ctx.fillText('长按保存，分享给懂你的人。', 126, 1216);
    ctx.fillStyle = '#8C8173';
    setCanvasFont(ctx, 600, 14, sans);
    ctx.fillText('PAW LAB · ANIMAL SOUL REPORT', 126, 1252);
    ctx.fillStyle = '#A19587';
    setCanvasFont(ctx, 600, 13, sans);
    ctx.fillText(`${formatDate(result.completedAt)}  ·  ${result.reportNo}`, 126, 1281);

    ctx.fillStyle = type.accent;
    ctx.beginPath(); ctx.arc(130, 1312, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8C8173';
    setCanvasFont(ctx, 600, 12, sans);
    ctx.fillText('16 QUESTIONS  ·  8 ARCHETYPES  ·  9 CHAPTERS', 148, 1316);

    // QR block
    if (shareUrl) {
      drawQRCode(ctx, shareUrl, 788, 1180, 150);
      ctx.fillStyle = '#8C8173';
      ctx.textAlign = 'center';
      setCanvasFont(ctx, 600, 13, sans);
      ctx.fillText('扫码查看完整报告', 863, 1358);
    } else {
      ctx.fillStyle = type.soft;
      ctx.beginPath(); ctx.arc(863, 1252, 67, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#221D17';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.font = `44px ${emojiFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(type.emoji, 863, 1255);
      ctx.fillStyle = '#8C8173';
      setCanvasFont(ctx, 600, 13, sans);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('部署网页后生成二维码', 863, 1358);
    }

    return canvas;
  }

  async function generatePosterBlob(result) {
    const canvas = drawPoster(result);
    const dataUrl = canvas.toDataURL('image/png');
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 1));
    if (!blob) throw new Error('无法生成海报');
    return { dataUrl, blob };
  }

  function getPoster(result) {
    const key = posterKey(result);
    if (state.posterCache && state.posterCache.key === key) return Promise.resolve(state.posterCache);
    if (state.posterJob && state.posterJob.key === key) return state.posterJob.promise;

    const promise = generatePosterBlob(result).then(({ dataUrl, blob }) => {
      const item = { key, dataUrl, blob };
      if (state.result && posterKey(state.result) === key) state.posterCache = item;
      return item;
    }).finally(() => {
      if (state.posterJob && state.posterJob.promise === promise) state.posterJob = null;
    });
    state.posterJob = { key, promise };
    return promise;
  }

  async function openPosterDialog() {
    if (!state.result) return;
    const dialog = $('#posterDialog');
    if (!dialog) return;
    resetPosterDialog();
    openDialog(dialog, null);
    try {
      const poster = await getPoster(state.result);
      const image = $('#posterImage');
      image.src = poster.dataUrl;
      image.hidden = false;
      $('#posterLoading').hidden = true;
      $('#downloadPosterBtn').disabled = false;
      const shareSupported = canSharePoster(poster.blob);
      $('#sharePosterBtn').hidden = !shareSupported;
      state.posterCache = poster;
    } catch (error) {
      $('#posterLoading').innerHTML = '<p>海报生成失败，请稍后再试。</p>';
      toast('海报生成失败，请刷新后重试');
    }
  }

  function resetPosterDialog() {
    const image = $('#posterImage');
    image.hidden = true;
    image.removeAttribute('src');
    const loading = $('#posterLoading');
    loading.hidden = false;
    loading.innerHTML = '<span></span><p>正在生成高清卡片…</p>';
    $('#downloadPosterBtn').disabled = true;
    $('#sharePosterBtn').hidden = true;
  }

  function canSharePoster(blob) {
    if (!navigator.share || !navigator.canShare || typeof File === 'undefined') return false;
    try {
      return navigator.canShare({ files: [new File([blob], 'pawlab.png', { type: 'image/png' })] });
    } catch (e) {
      return false;
    }
  }

  function downloadPoster() {
    if (!state.posterCache || !state.result) return;
    const url = URL.createObjectURL(state.posterCache.blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `PAWLAB-${state.result.type.name}-${formatDate(state.result.completedAt).replace(/\./g, '')}.png`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    const button = $('#downloadPosterBtn');
    const original = button.textContent;
    button.textContent = '已开始下载';
    window.setTimeout(() => { button.textContent = original; }, 1800);
  }

  async function sharePoster() {
    if (!state.posterCache || !state.result) return;
    const file = new File(
      [state.posterCache.blob],
      `PAWLAB-${state.result.type.name}.png`,
      { type: 'image/png' }
    );
    try {
      await navigator.share({
        files: [file],
        title: `${state.result.type.emoji} ${state.result.type.name}`,
        text: makeShareText(state.result, buildShareUrl(state.result))
      });
    } catch (error) {
      if (error && error.name === 'AbortError') return;
      toast('分享失败，请长按图片保存');
    }
  }

  /* ============================================================
     Dialogs & toast
     ============================================================ */

  function syncBodyLock() {
    const hasOpen = !!document.querySelector('dialog[open]');
    document.body.classList.toggle('modal-open', hasOpen);
  }

  function openDialog(dialog, focusTarget) {
    if (!dialog || dialog.open) return;
    state.lastFocused = document.activeElement;
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.classList.add('is-fallback-open');
      dialog.setAttribute('open', '');
    }
    syncBodyLock();
    window.setTimeout(() => {
      if (focusTarget) focusTarget.focus();
      else dialog.querySelector('[data-close-dialog]')?.focus();
    }, 80);
  }

  function closeDialog(dialog) {
    if (!dialog || !dialog.open) return;
    if (dialog.classList.contains('is-fallback-open')) {
      dialog.classList.remove('is-fallback-open');
      dialog.removeAttribute('open');
    } else {
      dialog.close();
    }
    syncBodyLock();
    if (state.lastFocused && typeof state.lastFocused.focus === 'function') {
      state.lastFocused.focus({ preventScroll: true });
    }
  }

  function toast(message) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('is-show');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => el.classList.remove('is-show'), 2300);
  }

  function launchConfetti() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const layer = document.createElement('div');
    layer.className = 'confetti-layer';
    layer.setAttribute('aria-hidden', 'true');
    const bits = ['✦', '🐾', '✿', '♥', '●'];
    const colors = ['#FF4D5E', '#F2B33D', '#76B99B', '#9CB8D8', '#FF9DB8'];
    for (let i = 0; i < 20; i += 1) {
      const piece = document.createElement('span');
      piece.className = 'confetti';
      piece.textContent = bits[Math.floor(Math.random() * bits.length)];
      piece.style.left = `${Math.random() < 0.5 ? Math.random() * 21 : 79 + Math.random() * 21}%`;
      piece.style.color = colors[Math.floor(Math.random() * colors.length)];
      piece.style.fontSize = `${8 + Math.random() * 12}px`;
      piece.style.animationDuration = `${2.1 + Math.random() * 1.9}s`;
      piece.style.animationDelay = `${Math.random() * 0.5}s`;
      piece.style.setProperty('--drift', `${-60 + Math.random() * 120}px`);
      piece.style.setProperty('--rot', `${-360 + Math.random() * 720}deg`);
      layer.appendChild(piece);
    }
    document.body.appendChild(layer);
    window.clearTimeout(state.confettiTimer);
    state.confettiTimer = window.setTimeout(() => layer.remove(), 4800);
  }

  /* ============================================================
     Nickname dialog
     ============================================================ */

  function openNameDialog() {
    if (state.isShared || !state.result) return;
    const dialog = $('#nameDialog');
    const input = $('#nameInput');
    input.value = state.nickname || '';
    openDialog(dialog, input);
    window.setTimeout(() => {
      input.focus();
      input.select();
    }, 90);
  }

  function saveNameFromDialog() {
    const input = $('#nameInput');
    const value = String(input.value || '').trim().slice(0, 12);
    state.nickname = value;
    saveNickname(value);
    invalidatePoster();
    setNameDisplay();
    closeDialog($('#nameDialog'));
    toast(value ? `已署名：${value}` : '已使用默认署名');
    if (state.result) {
      window.setTimeout(() => {
        if (state.result) getPoster(state.result).catch(() => {});
      }, 500);
    }
  }

  /* ============================================================
     Reset / clear
     ============================================================ */

  function clearAllData() {
    if (!window.confirm('清除本机保存的测试进度、结果和昵称？此操作不可撤销。')) return;
    removeStored(KEYS.progress);
    removeStored(KEYS.result);
    removeStored(KEYS.nickname);
    state.answers = new Array(TOTAL).fill(null);
    state.index = 0;
    state.startedAt = 0;
    state.result = null;
    state.isShared = false;
    state.nickname = '';
    invalidatePoster();
    clearProgress();
    clearHash();
    closeDialog($('#nameDialog'));
    closeDialog($('#posterDialog'));
    updateSharedUI();
    showView('cover');
    toast('已清除本机数据');
  }

  /* ============================================================
     Event bindings
     ============================================================ */

  function bindEvents() {
    $('#startBtn').addEventListener('click', handlePrimaryStart);
    $('#startBtnBottom').addEventListener('click', handlePrimaryStart);
    $('#freshBtn').addEventListener('click', beginNewTest);
    $('#lastResultBtn').addEventListener('click', () => {
      const saved = loadSavedResult();
      if (!saved) return;
      state.result = saved;
      renderReport(saved, { shared: false, celebrate: false });
    });
    $('#brandHome').addEventListener('click', (event) => {
      event.preventDefault();
      if (state.currentView === 'quiz') {
        persistProgress();
      }
      clearHash();
      showView('cover');
    });

    $('#backBtn').addEventListener('click', goBack);
    $('#prevBtn').addEventListener('click', goBack);

    $('#restartTop').addEventListener('click', beginNewTest);
    $('#sharedStartBtn').addEventListener('click', beginNewTest);
    $('#sharedTakeTestBtn').addEventListener('click', beginNewTest);

    $('#editNameBtn').addEventListener('click', openNameDialog);
    $('#saveNameBtn').addEventListener('click', saveNameFromDialog);
    $('#nameInput').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        saveNameFromDialog();
      }
    });

    $('#reportNav').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-scroll]');
      if (button) scrollToChapter(button.dataset.scroll);
    });

    $('#saveCardBtn').addEventListener('click', openPosterDialog);
    $('#dockSaveBtn').addEventListener('click', openPosterDialog);
    $('#shareResultBtn').addEventListener('click', shareReport);
    $('#dockShareBtn').addEventListener('click', shareReport);
    $('#copyLinkBtn').addEventListener('click', copyOnlyLink);

    $('#downloadPosterBtn').addEventListener('click', downloadPoster);
    $('#sharePosterBtn').addEventListener('click', sharePoster);
    $('#duoBtn').addEventListener('click', openDuoDialog);
    $('#beastiaryBtn').addEventListener('click', () => {
      openDialog($('#beastiaryDialog'), null);
    });
    $('#duoConfirmBtn').addEventListener('click', applyDuo);
    $('#duoCopyBtn').addEventListener('click', copyDuo);
    $('#duoChangeBtn').addEventListener('click', openDuoDialog);
    $('#duoLinkInput').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        applyDuo();
      }
    });

    $('#printBtn').addEventListener('click', () => {
      window.print();
    });
    $('#clearDataBtn').addEventListener('click', clearAllData);
    $('#clearResultBtn').addEventListener('click', clearAllData);

    $$('[data-close-dialog]').forEach((button) => {
      button.addEventListener('click', () => {
        const dialog = button.closest('dialog');
        closeDialog(dialog);
      });
    });

    $$('dialog').forEach((dialog) => {
      dialog.addEventListener('close', syncBodyLock);
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) closeDialog(dialog);
      });
      dialog.addEventListener('cancel', () => {
        window.setTimeout(syncBodyLock, 0);
      });
    });

    window.addEventListener('scroll', onWindowScroll, { passive: true });
    window.addEventListener('resize', onWindowScroll);

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        const fallbackDialog = document.querySelector('dialog.is-fallback-open');
        if (fallbackDialog) {
          event.preventDefault();
          closeDialog(fallbackDialog);
          return;
        }
      }
      if (state.currentView === 'quiz' && !state.locked) {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          goBack();
          return;
        }
        const key = event.key.toLowerCase();
        const map = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
        if (key in map) {
          event.preventDefault();
          chooseOption(map[key]);
        }
      }
    });

    const skipLink = $('.skip-link');
    if (skipLink) {
      skipLink.addEventListener('click', (event) => {
        event.preventDefault();
        $('#main')?.focus({ preventScroll: true });
      });
    }

    window.addEventListener('hashchange', () => {
      const result = parseHashResult();
      if (result) {
        state.isShared = !isSameAsSaved(result);
        state.result = result;
        renderReport(result, { shared: state.isShared, celebrate: false });
      }
    });
  }

  /* ============================================================
     Initialize
     ============================================================ */

  function init() {
    state.nickname = loadNickname();
    bindEvents();
    setupChapterFold();
    renderBeastiary();

    const hashResult = parseHashResult();
    if (hashResult) {
      state.isShared = !isSameAsSaved(hashResult);
      state.result = hashResult;
      renderReport(hashResult, { shared: state.isShared, celebrate: false });
    } else {
      refreshCover();
      showView('cover');
    }
  }

  init();
})();
