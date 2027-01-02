(() => {
  'use strict';

  // ---------------------------------------------------------------------------
  // Palette & Metadata
  // ---------------------------------------------------------------------------
  const COLORS = {
    life: '#38bdf8',
    ai: '#a8ff00',
    writing: '#00e5ff',
    tools: '#ff6a1a',
    culture: '#e879f9',
    body: '#fb7185',
    thinking: '#facc15',
    y2024: '#3b82f6',
    y2025: '#e879f9',
    y2026: '#00e5ff',
    dim: '#222222',
    white: '#ffffff',
  };

  const CAT_ORDER = ['life', 'culture', 'ai', 'writing', 'tools', 'body', 'thinking'];
  const CAT_LABELS = {
    life: '生活随笔',
    culture: '阅读与观影',
    ai: 'AI 与人机',
    writing: '写作与博客',
    tools: '工具与折腾',
    body: '身体与健康',
    thinking: '思考与方法',
  };

  const SCENE_META = {
    hero: {
      kicker: 'ALL POSTS · 2024–2026 · ~4,000 MICRO-PIXELS',
      title: '1,023 篇 · 127 万字星云',
      orbit: true,
      toggles: null,
    },
    years: {
      kicker: 'THREE YEARS · 1,270,404 CHARS',
      title: '2024 / 2025 / 2026 三年字数像素墙',
      orbit: false,
      toggles: [
        { id: 'waffle', label: '华夫矩阵' },
        { id: 'bars', label: '柱状对比' },
      ],
    },
    calendar: {
      kicker: '2026 DAILY GRID + MONTHLY VOLUME',
      title: '2026 日历矩阵（红格 = 7 月 7 日）与月度字数',
      orbit: false,
      toggles: null,
    },
    halves: {
      kicker: 'H1 (181) · JUL–AUG PIVOT · H2 (122)',
      title: '上半场系统狂飙 vs 下半场站回地面',
      orbit: false,
      toggles: null,
    },
    ai_split: {
      kicker: '2026 · 154 AI MENTIONS / 364 POSTS (1 DOT = 200 CHARS)',
      title: '42.3% 篇提及 AI vs 57.7% 篇远离 AI',
      orbit: false,
      toggles: null,
    },
    topics: {
      kicker: '2026 · 7 THEMATIC CLUSTERS (~2,500 DOTS)',
      title: '2026 注意力分布（每颗 ≈ 200 字）',
      orbit: true,
      toggles: [
        { id: 'cloud', label: '3D 球云' },
        { id: 'donut', label: '环形' },
        { id: 'grid', label: '矩阵' },
      ],
    },
    drift: {
      kicker: '2026 H1 → H2 · KEYWORD DRIFT',
      title: '上下半年五股注意力暗流',
      orbit: false,
      toggles: null,
    },
    length: {
      kicker: '2026 · AVG 1,373 CHARS / POST',
      title: '字数分布与全年极值',
      orbit: false,
      toggles: null,
    },
    evolution: {
      kicker: '2024 → 2026 · 3 × 7 MATRIX',
      title: '三年七大主题消长全貌（127 万字）',
      orbit: false,
      toggles: null,
    },
    finale: {
      kicker: '2027 · AGRICULTURAL WRITING',
      title: '告别日更网格，散作农耕花园',
      orbit: false,
      toggles: null,
    },
  };

  // ---------------------------------------------------------------------------
  // DOM & State
  // ---------------------------------------------------------------------------
  const canvas = document.getElementById('vizCanvas');
  const ctx = canvas.getContext('2d');
  const vizKicker = document.getElementById('vizKicker');
  const vizTitle = document.getElementById('vizTitle');
  const viewToggles = document.getElementById('viewToggles');
  const readout = document.getElementById('readout');
  const readoutDate = document.getElementById('readoutDate');
  const readoutChars = document.getElementById('readoutChars');
  const readoutCat = document.getElementById('readoutCat');
  const readoutTitle = document.getElementById('readoutTitle');
  const stageHint = document.getElementById('stageHint');
  const stepCounter = document.getElementById('stepCounter');
  const progressFill = document.getElementById('progressFill');
  const tocTrigger = document.getElementById('tocTrigger');
  const tocDrawer = document.getElementById('tocDrawer');
  const tocList = document.getElementById('tocList');
  const trackerPills = document.getElementById('trackerPills');
  const trackerCurrent = document.getElementById('trackerCurrent');
  const openRandomBtn = document.getElementById('openRandomBtn');

  const steps = Array.from(document.querySelectorAll('.step'));
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let posts = [];
  let landmarks = {};
  let particles = []; // ~4,040 micro-pixels (2026: 1 dot per 200 chars; 2024-25: 1 dot per 500 chars)
  let annotations = [];

  let currentScene = 'hero';
  let currentStepIdx = 0;
  let subMode = { years: 'waffle', topics: 'cloud' };
  let trackedPostIdx = -1;
  let hoveredPostIdx = -1;

  let W = 800;
  let H = 600;
  let DPR = Math.min(window.devicePixelRatio || 1, 2);

  let rotY = 0.35;
  let rotX = -0.18;
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragMoved = false;
  let pointerX = -9999;
  let pointerY = -9999;

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ];
  }

  // ---------------------------------------------------------------------------
  // Init & Word-Chunk Particle Generation (~4,040 particles)
  // ---------------------------------------------------------------------------
  async function init() {
    try {
      const res = await fetch('./data.json');
      const data = await res.json();
      posts = data.posts;
      landmarks = data.landmarks || {};
    } catch (err) {
      vizTitle.textContent = '数据加载失败，请通过本地服务器访问';
      return;
    }

    const rng = mulberry32(20261231);
    particles = [];

    posts.forEach((p, postIdx) => {
      const unit = p.y === 2026 ? 200 : 500;
      const count = Math.max(1, Math.round(p.c / unit));
      for (let k = 0; k < count; k++) {
        const u = rng();
        const v = rng();
        const theta = u * 2 * Math.PI;
        const phi = Math.acos(2 * v - 1);
        const r3d = 0.36 + 0.64 * Math.cbrt(rng());

        particles.push({
          id: particles.length,
          postIdx,
          chunkIdx: k, // 0 = lead particle for calendar
          chunkCount: count,
          p,
          x: W * 0.5 + (rng() - 0.5) * 320,
          y: H * 0.5 + (rng() - 0.5) * 320,
          size: 3,
          alpha: 0.9,
          rgb: hexToRgb(COLORS.y2026),
          tx: W * 0.5,
          ty: H * 0.5,
          tsize: 3,
          talpha: 0.9,
          trgb: hexToRgb(COLORS.y2026),
          is3d: false,
          x3: Math.sin(phi) * Math.cos(theta) * r3d,
          y3: Math.cos(phi) * r3d,
          z3: Math.sin(phi) * Math.sin(theta) * r3d,
          cx3: 0,
          cy3: 0,
          cz3: 0,
          cr3: 1,
          phase: rng() * Math.PI * 2,
          speed: 0.45 + rng() * 0.75,
          stagger: rng(),
          interactive: true,
        });
      }
    });

    if (landmarks.sisyphus) {
      setTracked(landmarks.sisyphus.i);
    }

    buildTOC();
    bindEvents();
    resize();
    setScene('hero', 0, true);
    requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------------------
  // TOC & Tracker UI
  // ---------------------------------------------------------------------------
  function buildTOC() {
    tocList.innerHTML = '';
    steps.forEach((el, idx) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toc-item-btn';
      btn.innerHTML = `<span class="toc-num">${String(idx + 1).padStart(2, '0')}</span><span>${el.dataset.title || ''}</span>`;
      btn.addEventListener('click', () => {
        tocDrawer.hidden = true;
        tocTrigger.setAttribute('aria-expanded', 'false');
        el.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'center' });
      });
      li.appendChild(btn);
      tocList.appendChild(li);
    });
  }

  function setTracked(postIdx) {
    trackedPostIdx = postIdx;
    const p = posts[postIdx];
    if (p && trackerCurrent) {
      const unit = p.y === 2026 ? 200 : 500;
      const dots = Math.max(1, Math.round(p.c / unit));
      trackerCurrent.textContent = `当前白色锚点：${p.d} · 《${p.t}》（${p.c.toLocaleString()} 字 · ${dots} 颗微粒）`;
    }
  }

  function updateToggles(scene) {
    const meta = SCENE_META[scene];
    if (!meta || !meta.toggles) {
      viewToggles.hidden = true;
      viewToggles.innerHTML = '';
      return;
    }
    viewToggles.hidden = false;
    const active = subMode[scene];
    viewToggles.innerHTML = meta.toggles
      .map(
        (t) =>
          `<button type="button" class="view-toggle-btn ${t.id === active ? 'is-active' : ''}" data-mode="${t.id}">${t.label}</button>`
      )
      .join('');
    viewToggles.querySelectorAll('.view-toggle-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        subMode[scene] = btn.dataset.mode;
        updateToggles(scene);
        computeLayout(scene);
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Layout Engine — 10 Scenes (~4,040 Obsidian-grade micro-pixels)
  // ---------------------------------------------------------------------------
  function placeDimRing(pt, idx, total) {
    const angle = (idx / Math.max(1, total)) * Math.PI * 2 + pt.phase * 0.06;
    const rx = W * 0.45 + (pt.stagger - 0.5) * 38;
    const ry = H * 0.43 + (pt.stagger - 0.5) * 30;
    pt.is3d = false;
    pt.tx = W * 0.5 + Math.cos(angle) * rx;
    pt.ty = H * 0.52 + Math.sin(angle) * ry;
    pt.tsize = 1.6;
    pt.talpha = 0.13;
    pt.trgb = hexToRgb('#555555');
    pt.interactive = false;
  }

  function computeLayout(scene) {
    annotations = [];
    const padTop = W < 600 ? 52 : 76;
    const padBottom = W < 600 ? 28 : 54;
    const padX = W < 600 ? 20 : 40;
    const usableW = Math.max(240, W - padX * 2);
    const usableH = Math.max(200, H - padTop - padBottom);
    const cx = W * 0.5;
    const cy = padTop + usableH * 0.5;

    const isOrbit =
      scene === 'hero' || (scene === 'topics' && subMode.topics === 'cloud');
    canvas.classList.toggle('can-orbit', isOrbit);
    stageHint.hidden = !isOrbit;

    // -------------------------------------------------------------------------
    // 01. HERO: 3D Sphere of all ~4,040 micro-pixels
    // -------------------------------------------------------------------------
    if (scene === 'hero') {
      const radius = Math.min(usableW, usableH) * 0.41;
      particles.forEach((pt) => {
        pt.is3d = true;
        pt.cx3 = 0;
        pt.cy3 = 0;
        pt.cz3 = 0;
        pt.cr3 = radius;
        pt.tsize = W < 600 ? 2.0 : 2.5;
        pt.talpha = 0.88;
        const col =
          pt.p.y === 2024
            ? COLORS.y2024
            : pt.p.y === 2025
              ? COLORS.y2025
              : COLORS.y2026;
        pt.trgb = hexToRgb(col);
        pt.interactive = true;
      });
      annotations.push({
        type: 'footer_stat',
        x: cx,
        y: H - 40,
        text: `1,023 POSTS · 1,270,404 CHARS · ${particles.length.toLocaleString()} MICRO-PIXELS`,
        color: '#8a8a8a',
      });
      return;
    }

    // -------------------------------------------------------------------------
    // 02. YEARS: 2024 / 2025 / 2026 Dense Waffle or Bars
    // -------------------------------------------------------------------------
    if (scene === 'years') {
      const groups = [
        { y: 2024, label: '2024', sub: '300 篇 · 38.2 万字', col: COLORS.y2024, items: [] },
        { y: 2025, label: '2025', sub: '359 篇 · 38.9 万字', col: COLORS.y2025, items: [] },
        { y: 2026, label: '2026', sub: '364 篇 · 50.0 万字', col: COLORS.y2026, items: [] },
      ];
      particles.forEach((pt) => {
        const g = groups.find((x) => x.y === pt.p.y);
        if (g) g.items.push(pt);
      });

      if (subMode.years === 'bars') {
        const rowH = Math.min(132, usableH / 3.2);
        const startY = cy - rowH * 1.15;
        const rowsPerBar = 14;
        const maxCols = Math.ceil(groups[2].items.length / rowsPerBar);
        const dotStep = Math.max(3.4, Math.min(5.2, (usableW - 12) / maxCols));
        groups.forEach((g, gi) => {
          const baseY = startY + gi * rowH;
          const leftX = padX + (W < 600 ? 0 : 8);
          annotations.push({
            type: 'label_left',
            x: leftX,
            y: baseY - 12,
            title: g.label,
            sub: g.sub,
            color: g.col,
          });
          g.items.forEach((pt, idx) => {
            const col = Math.floor(idx / rowsPerBar);
            const row = idx % rowsPerBar;
            pt.is3d = false;
            pt.tx = leftX + col * dotStep;
            pt.ty = baseY + row * dotStep;
            pt.tsize = dotStep * 0.68;
            pt.talpha = 0.92;
            pt.trgb = hexToRgb(g.col);
            pt.interactive = true;
          });
        });
      } else {
        // 3 side-by-side ultra-crisp waffle walls
        const colsList = [22, 22, 36]; // proportional width so 2026 stands grand & balanced
        const gapBetween = W < 600 ? 18 : 30;
        const totalCols = colsList.reduce((a, b) => a + b, 0);
        const cell = Math.max(3.8, Math.min(6.2, (usableW - gapBetween * 2) / totalCols));
        const totalW = totalCols * cell + gapBetween * 2;
        const startX = cx - totalW * 0.5;
        const maxRows = Math.max(...groups.map((g, i) => Math.ceil(g.items.length / colsList[i])));
        const bottomY = cy + (maxRows * cell) * 0.5 + 14;

        let cursorX = startX;
        groups.forEach((g, gi) => {
          const cols = colsList[gi];
          const rows = Math.ceil(g.items.length / cols);
          annotations.push({
            type: 'label_center',
            x: cursorX + (cols * cell) * 0.5,
            y: bottomY - rows * cell - 26,
            title: g.label,
            sub: g.sub,
            color: g.col,
          });
          g.items.forEach((pt, idx) => {
            const c = idx % cols;
            const r = Math.floor(idx / cols);
            pt.is3d = false;
            pt.tx = cursorX + c * cell + cell * 0.5;
            pt.ty = bottomY - r * cell - cell * 0.5;
            pt.tsize = cell * 0.66;
            pt.talpha = 0.93;
            pt.trgb = hexToRgb(g.col);
            pt.interactive = true;
          });
          cursorX += cols * cell + gapBetween;
        });
      }
      return;
    }

    // -------------------------------------------------------------------------
    // 03. CALENDAR 2026: Top = 12×31 Daily Grid, Bottom = 12 Monthly Volume Bars
    // -------------------------------------------------------------------------
    if (scene === 'calendar') {
      const dimPts = particles.filter((pt) => pt.p.y !== 2026);
      dimPts.forEach((pt, i) => placeDimRing(pt, i, dimPts.length));

      const p26Leads = particles.filter((pt) => pt.p.y === 2026 && pt.chunkIdx === 0);
      const p26Rest = particles.filter((pt) => pt.p.y === 2026 && pt.chunkIdx > 0);

      // Top section: 12 × 31 calendar grid + Bottom section: 12 monthly bars, centered together as one unit
      const labelW = W < 600 ? 28 : 40;
      const step = Math.min(15.5, (usableW - labelW - 16) / 31, (usableH * 0.48) / 16.5);
      const gridW = 31 * step;
      const rowPitch = step * 1.44;
      const gridH = 11 * rowPitch + step;

      const byMonth = Array.from({ length: 12 }, () => []);
      p26Rest.forEach((pt) => byMonth[pt.p.m - 1].push(pt));

      const barCols = W < 600 ? 5 : 7;
      const barGap = W < 600 ? 6 : 10;
      const mCell = Math.max(3.4, Math.min(5.2, (gridW - barGap * 11) / (12 * barCols)));
      const barW = barCols * mCell;
      const totalBarsW = 12 * barW + 11 * barGap;
      const maxBarRows = Math.max(...byMonth.map((items) => Math.ceil(items.length / barCols)));
      const barsH = maxBarRows * mCell;

      const midGap = W < 600 ? 34 : 54;
      const totalH = gridH + midGap + barsH;
      const startX = cx - (gridW + labelW) * 0.5 + labelW;
      const startY = Math.max(padTop + 10, cy - totalH * 0.5);

      for (let m = 1; m <= 12; m++) {
        annotations.push({
          type: 'month_axis',
          x: startX - 10,
          y: startY + (m - 1) * rowPitch + step * 0.5,
          text: `${String(m).padStart(2, '0')}月`,
        });
      }

      const missX = startX + (7 - 1) * step + step * 0.5;
      const missY = startY + (7 - 1) * rowPitch + step * 0.5;
      annotations.push({
        type: 'missing_cell',
        x: missX,
        y: missY,
        size: step * 0.52,
        label: '7/07 唯一断更',
      });

      p26Leads.forEach((pt) => {
        pt.is3d = false;
        pt.tx = startX + (pt.p.day - 1) * step + step * 0.5;
        pt.ty = startY + (pt.p.m - 1) * rowPitch + step * 0.5;
        pt.tsize = step * 0.5;
        pt.talpha = 0.96;
        const col = pt.p.c >= 2200 ? COLORS.ai : pt.p.c >= 1400 ? COLORS.y2026 : '#0284c7';
        pt.trgb = hexToRgb(col);
        pt.interactive = true;
      });

      // Subtle section connector label between calendar & monthly volume bars
      const barStartX = startX + (gridW - totalBarsW) * 0.5;
      const barBottomY = startY + gridH + midGap + barsH;
      annotations.push({
        type: 'footer_stat',
        x: startX + gridW * 0.5,
        y: startY + gridH + midGap * 0.56,
        text: 'MONTHLY WORD VOLUME · 12 个月字数分布（每颗 ≈ 200 字）',
        color: '#6e6e6e',
      });

      byMonth.forEach((items, mi) => {
        const bx = barStartX + mi * (barW + barGap);
        annotations.push({
          type: 'mini_month',
          x: bx + barW * 0.5,
          y: barBottomY + 15,
          text: `${mi + 1}月`,
        });
        items.forEach((pt, idx) => {
          const c = idx % barCols;
          const r = Math.floor(idx / barCols);
          pt.is3d = false;
          pt.tx = bx + c * mCell + mCell * 0.5;
          pt.ty = barBottomY - r * mCell - mCell * 0.5;
          pt.tsize = mCell * 0.66;
          pt.talpha = 0.78;
          pt.trgb = hexToRgb(mi === 6 || mi === 7 ? COLORS.body : COLORS.y2026);
          pt.interactive = true;
        });
      });
      return;
    }

    // -------------------------------------------------------------------------
    // 04. HALVES: H1 (1–6) vs Jul–Aug Pivot vs H2 (9–12) (~2,500 micro-pixels)
    // -------------------------------------------------------------------------
    if (scene === 'halves') {
      const dimPts = particles.filter((pt) => pt.p.y !== 2026);
      dimPts.forEach((pt, i) => placeDimRing(pt, i, dimPts.length));

      const gH1 = particles.filter((pt) => pt.p.y === 2026 && pt.p.m <= 6);
      const gPivot = particles.filter((pt) => pt.p.y === 2026 && (pt.p.m === 7 || pt.p.m === 8));
      const gH2 = particles.filter((pt) => pt.p.y === 2026 && pt.p.m >= 9);

      const colsH1 = 26;
      const colsPivot = 10;
      const colsH2 = 18;
      const gap = W < 600 ? 14 : 26;
      const cell = Math.max(4.0, Math.min(6.4, (usableW - gap * 2) / (colsH1 + colsPivot + colsH2)));
      const totalW = (colsH1 + colsPivot + colsH2) * cell + gap * 2;
      const startX = cx - totalW * 0.5;
      const maxRows = Math.max(
        Math.ceil(gH1.length / colsH1),
        Math.ceil(gPivot.length / colsPivot),
        Math.ceil(gH2.length / colsH2)
      );
      const bottomY = cy + (maxRows * cell) * 0.5 + 14;

      const blocks = [
        { items: gH1, cols: colsH1, x: startX, title: '1–6 月 · 上半场', sub: '181 篇 · 系统狂飙', col: COLORS.tools },
        { items: gPivot, cols: colsPivot, x: startX + colsH1 * cell + gap, title: '7–8 月', sub: '61 篇 · 断点', col: COLORS.body },
        { items: gH2, cols: colsH2, x: startX + (colsH1 + colsPivot) * cell + gap * 2, title: '9–12 月 · 下半场', sub: '122 篇 · 站回地面', col: COLORS.y2026 },
      ];

      blocks.forEach((b) => {
        const rows = Math.ceil(b.items.length / b.cols);
        annotations.push({
          type: 'label_center',
          x: b.x + (b.cols * cell) * 0.5,
          y: bottomY - rows * cell - 26,
          title: b.title,
          sub: b.sub,
          color: b.col,
        });
        b.items.forEach((pt, idx) => {
          const c = idx % b.cols;
          const r = Math.floor(idx / b.cols);
          pt.is3d = false;
          pt.tx = b.x + c * cell + cell * 0.5;
          pt.ty = bottomY - r * cell - cell * 0.5;
          pt.tsize = cell * 0.66;
          pt.talpha = 0.95;
          pt.trgb = hexToRgb(b.col);
          pt.interactive = true;
        });
      });
      return;
    }

    // -------------------------------------------------------------------------
    // 05. SPLIT ON AI: Grand Obsidian-Scale Split Circle (~2,500 micro-pixels!)
    // -------------------------------------------------------------------------
    if (scene === 'ai_split') {
      const dimPts = particles.filter((pt) => pt.p.y !== 2026);
      dimPts.forEach((pt, i) => placeDimRing(pt, i, dimPts.length));

      const p26 = particles.filter((pt) => pt.p.y === 2026);
      const aiYes = p26.filter((pt) => (pt.p.fl & 1) !== 0);
      const aiNo = p26.filter((pt) => (pt.p.fl & 1) === 0);

      // Compute exact lattice step so ~2,500 crisp ~4px squares fill a grand circle
      const R = Math.min(usableW, usableH) * 0.39;
      const step = Math.sqrt((Math.PI * R * R) / (p26.length * 1.04));
      const slots = [];
      for (let gx = -R; gx <= R; gx += step) {
        for (let gy = -R; gy <= R; gy += step) {
          if (gx * gx + gy * gy <= R * R) {
            slots.push({ x: gx, y: gy, r2: gx * gx + gy * gy });
          }
        }
      }
      const chosen = slots
        .sort((a, b) => a.r2 - b.r2)
        .slice(0, p26.length)
        .sort((a, b) => a.x - b.x || a.y - b.y);

      const splitX = chosen[aiYes.length] ? chosen[aiYes.length].x - step * 0.45 : 0;

      annotations.push({
        type: 'split_header',
        x: cx + splitX,
        topY: cy - R - 24,
        bottomY: cy + R + 16,
        leftPct: '42.3%',
        leftSub: `提及 AI · 154 篇`,
        leftCol: COLORS.ai,
        rightPct: '57.7%',
        rightSub: `远离 AI · 210 篇`,
        rightCol: COLORS.y2024,
      });

      aiYes.forEach((pt, i) => {
        const s = chosen[i] || { x: 0, y: 0 };
        pt.is3d = false;
        pt.tx = cx + s.x - 5;
        pt.ty = cy + s.y + 8;
        pt.tsize = Math.max(2.6, step * 0.64);
        pt.talpha = 0.96;
        pt.trgb = hexToRgb(COLORS.ai);
        pt.interactive = true;
      });

      aiNo.forEach((pt, i) => {
        const s = chosen[aiYes.length + i] || { x: 0, y: 0 };
        pt.is3d = false;
        pt.tx = cx + s.x + 5;
        pt.ty = cy + s.y + 8;
        pt.tsize = Math.max(2.6, step * 0.64);
        pt.talpha = 0.85;
        pt.trgb = hexToRgb(COLORS.y2024);
        pt.interactive = true;
      });
      return;
    }

    // -------------------------------------------------------------------------
    // 06. TOPICS: 7 Thematic Clusters (~2,500 micro-pixels: Cloud | Donut | Grid)
    // -------------------------------------------------------------------------
    if (scene === 'topics') {
      const dimPts = particles.filter((pt) => pt.p.y !== 2026);
      dimPts.forEach((pt, i) => placeDimRing(pt, i, dimPts.length));

      const p26 = particles.filter((pt) => pt.p.y === 2026);
      const buckets = CAT_ORDER.map((cat) => ({
        cat,
        label: CAT_LABELS[cat],
        col: COLORS[cat],
        items: p26.filter((pt) => pt.p.cat === cat),
        postCount: posts.filter((p) => p.y === 2026 && p.cat === cat).length,
      }));

      const mode = subMode.topics || 'cloud';

      if (mode === 'cloud') {
        const ringR = Math.min(usableW, usableH) * 0.30;
        buckets.forEach((b, bi) => {
          const isCenter = bi === 0;
          const angle = isCenter ? 0 : ((bi - 1) / (buckets.length - 1)) * Math.PI * 2 - Math.PI / 2;
          const ox = isCenter ? 0 : Math.cos(angle) * ringR * 1.15;
          const oy = isCenter ? 0 : Math.sin(angle) * ringR * 0.85;
          const oz = isCenter ? 0 : Math.sin(angle * 2) * ringR * 0.35;
          const subR = Math.max(24, Math.sqrt(b.items.length) * (W < 600 ? 2.1 : 2.9));

          b.items.forEach((pt) => {
            pt.is3d = true;
            pt.cx3 = ox;
            pt.cy3 = oy;
            pt.cz3 = oz;
            pt.cr3 = subR;
            pt.tsize = W < 600 ? 2.0 : 2.5;
            pt.talpha = 0.92;
            pt.trgb = hexToRgb(b.col);
            pt.interactive = true;
          });
        });
        annotations.push({
          type: 'legend_row',
          x: cx,
          y: H - 40,
          items: buckets.map((b) => ({ label: `${b.label} ${b.postCount}`, color: b.col })),
        });
      } else if (mode === 'donut') {
        const innerR = Math.min(usableW, usableH) * 0.21;
        const outerR = Math.min(usableW, usableH) * 0.41;
        const total = p26.length;
        let acc = 0;

        annotations.push({
          type: 'donut_center',
          x: cx,
          y: cy,
          big: '50.3%',
          sub: '生活随笔 · 183 篇',
          color: COLORS.life,
        });

        buckets.forEach((b) => {
          const frac = b.items.length / total;
          const aStart = (acc / total) * Math.PI * 2 - Math.PI / 2;
          const aSpan = frac * Math.PI * 2 - 0.03;
          const layers = 14;
          const perLayer = Math.max(1, Math.ceil(b.items.length / layers));

          b.items.forEach((pt, idx) => {
            const layer = idx % layers;
            const stepInLayer = Math.floor(idx / layers);
            const tA = perLayer <= 1 ? 0.5 : stepInLayer / Math.max(1, perLayer - 1);
            const a = aStart + tA * Math.max(0.015, aSpan);
            const r = innerR + (layer / (layers - 1)) * (outerR - innerR);
            pt.is3d = false;
            pt.tx = cx + Math.cos(a) * r;
            pt.ty = cy + Math.sin(a) * r;
            pt.tsize = W < 600 ? 2.4 : 3.2;
            pt.talpha = 0.94;
            pt.trgb = hexToRgb(b.col);
            pt.interactive = true;
          });
          acc += b.items.length;
        });

        annotations.push({
          type: 'legend_row',
          x: cx,
          y: H - 22,
          items: buckets.map((b) => ({ label: `${b.label} ${b.postCount}`, color: b.col })),
        });
      } else {
        // Dense horizontal unit-dot bars per category
        const rowH = Math.min(68, usableH / 7.2);
        const startY = cy - (buckets.length * rowH) * 0.5 + 14;
        const leftX = padX + (W < 600 ? 78 : 112);
        const rowsPerBar = 10;
        const maxCols = Math.ceil(buckets[0].items.length / rowsPerBar);
        const cell = Math.max(3.4, Math.min(5.0, (usableW - 125) / maxCols));

        buckets.forEach((b, bi) => {
          const y = startY + bi * rowH;
          annotations.push({
            type: 'bar_row_label',
            x: leftX - 12,
            y: y + (rowsPerBar * cell) * 0.5 + 4,
            label: b.label,
            count: `${b.postCount}`,
            color: b.col,
          });
          b.items.forEach((pt, idx) => {
            const c = Math.floor(idx / rowsPerBar);
            const r = idx % rowsPerBar;
            pt.is3d = false;
            pt.tx = leftX + c * cell;
            pt.ty = y + r * cell;
            pt.tsize = cell * 0.68;
            pt.talpha = 0.94;
            pt.trgb = hexToRgb(b.col);
            pt.interactive = true;
          });
        });
      }
      return;
    }

    // -------------------------------------------------------------------------
    // 07. DRIFT: H1 vs H2 Semantic Drift (Dense Diverging Micro-Pixel Bars)
    // -------------------------------------------------------------------------
    if (scene === 'drift') {
      const p26 = particles.filter((pt) => pt.p.y === 2026);
      const dimPts = particles.filter((pt) => pt.p.y !== 2026);
      dimPts.forEach((pt, i) => placeDimRing(pt, i, dimPts.length));

      const rows = [
        { key: 'nature', bit: 16, label: '猫 / 观鸟 / 自然', h1Pct: '3.3%', h2Pct: '21.3%', col: COLORS.ai, dir: '↑ 6.4×' },
        { key: 'body', bit: 8, label: '身体 / 健康 / 健身', h1Pct: '25.4%', h2Pct: '37.2%', col: COLORS.body, dir: '↑ +11.8%' },
        { key: 'blog', bit: 2, label: '博客', h1Pct: '6.6%', h2Pct: '15.3%', col: COLORS.writing, dir: '↑ 2.3×' },
        { key: 'wx', bit: 4, label: '公众号', h1Pct: '16.0%', h2Pct: '9.8%', col: COLORS.thinking, dir: '↓ -6.2%' },
        { key: 'tools', bit: 32, label: '工具 / 方法', h1Pct: '30.9%', h2Pct: '24.0%', col: COLORS.tools, dir: '↓ -6.9%' },
      ];

      const used = new Set();
      const rowData = rows.map((r) => {
        const h1 = [];
        const h2 = [];
        p26.forEach((pt) => {
          if (used.has(pt.id)) return;
          if ((pt.p.fl & r.bit) !== 0) {
            if (pt.p.m <= 6) h1.push(pt);
            else h2.push(pt);
            used.add(pt.id);
          }
        });
        return { ...r, h1, h2 };
      });

      const rest26 = p26.filter((pt) => !used.has(pt.id));
      rest26.forEach((pt, i) => {
        placeDimRing(pt, i + dimPts.length, dimPts.length + rest26.length);
        pt.talpha = 0.16;
      });

      const rowH = Math.min(86, usableH / 5.3);
      const startY = cy - (rowData.length * rowH) * 0.5 + 24;
      const subRows = 7;
      const maxHalfCols = Math.max(
        18,
        ...rowData.map((r) => Math.ceil(Math.max(r.h1.length, r.h2.length) / subRows))
      );
      const cell = Math.max(3.6, Math.min(5.2, (usableW * 0.46) / maxHalfCols));
      const axisX = cx;

      annotations.push({
        type: 'drift_header',
        x: axisX,
        topY: startY - 34,
        bottomY: startY + rowData.length * rowH - 10,
      });

      rowData.forEach((r, ri) => {
        const y = startY + ri * rowH;
        annotations.push({
          type: 'drift_row_label',
          x: axisX,
          y: y - 10,
          label: `${r.label}  (${r.h1Pct} → ${r.h2Pct} · ${r.dir})`,
          color: r.col,
        });

        r.h1.forEach((pt, idx) => {
          const c = Math.floor(idx / subRows);
          const sr = idx % subRows;
          pt.is3d = false;
          pt.tx = axisX - 10 - c * cell;
          pt.ty = y + 4 + sr * cell;
          pt.tsize = cell * 0.68;
          pt.talpha = 0.52;
          pt.trgb = hexToRgb(r.col);
          pt.interactive = true;
        });
        r.h2.forEach((pt, idx) => {
          const c = Math.floor(idx / subRows);
          const sr = idx % subRows;
          pt.is3d = false;
          pt.tx = axisX + 10 + c * cell;
          pt.ty = y + 4 + sr * cell;
          pt.tsize = cell * 0.68;
          pt.talpha = 0.96;
          pt.trgb = hexToRgb(r.col);
          pt.interactive = true;
        });
      });
      return;
    }

    // -------------------------------------------------------------------------
    // 08. LENGTH HISTOGRAM: 5 Dense Micro-Pixel Columns (~2,500 dots)
    // -------------------------------------------------------------------------
    if (scene === 'length') {
      const dimPts = particles.filter((pt) => pt.p.y !== 2026);
      dimPts.forEach((pt, i) => placeDimRing(pt, i, dimPts.length));

      const p26 = particles.filter((pt) => pt.p.y === 2026);
      const bins = [
        { label: '<800', test: (c) => c < 800, col: '#60a5fa', items: [], postCount: 0 },
        { label: '800–1200', test: (c) => c >= 800 && c < 1200, col: COLORS.y2026, items: [], postCount: 0 },
        { label: '1200–1800', test: (c) => c >= 1200 && c < 1800, col: COLORS.y2026, items: [], postCount: 0 },
        { label: '1800–2500', test: (c) => c >= 1800 && c < 2500, col: COLORS.ai, items: [], postCount: 0 },
        { label: '2500+', test: (c) => c >= 2500, col: COLORS.tools, items: [], postCount: 0 },
      ];
      p26.forEach((pt) => {
        const b = bins.find((x) => x.test(pt.p.c));
        if (b) {
          b.items.push(pt);
          if (pt.chunkIdx === 0) b.postCount++;
        }
      });

      const colsPerBin = W < 600 ? 12 : 16;
      const gap = W < 600 ? 12 : 22;
      const maxRows = Math.max(...bins.map((b) => Math.ceil(b.items.length / colsPerBin)));
      const cell = Math.max(
        3.6,
        Math.min(5.6, (usableW - gap * 4) / (colsPerBin * 5), (usableH * 0.72) / maxRows)
      );
      const binW = colsPerBin * cell;
      const totalW = binW * 5 + gap * 4;
      const startX = cx - totalW * 0.5;
      const bottomY = cy + (maxRows * cell) * 0.5 + 16;

      bins.forEach((b, bi) => {
        const bx = startX + bi * (binW + gap);
        const rows = Math.ceil(b.items.length / colsPerBin);
        annotations.push({
          type: 'hist_bin',
          x: bx + binW * 0.5,
          topY: bottomY - rows * cell - 14,
          bottomY: bottomY + 18,
          count: `${b.postCount} 篇`,
          label: b.label,
          color: b.col,
        });
        b.items.sort((a, z) => a.p.c - z.p.c);
        b.items.forEach((pt, idx) => {
          const c = idx % colsPerBin;
          const r = Math.floor(idx / colsPerBin);
          pt.is3d = false;
          pt.tx = bx + c * cell + cell * 0.5;
          pt.ty = bottomY - r * cell - cell * 0.5;
          pt.tsize = cell * 0.66;
          pt.talpha = 0.94;
          pt.trgb = hexToRgb(b.col);
          pt.interactive = true;
        });
      });

      if (landmarks.longest) {
        const bin5 = bins[4];
        const bin4 = bins[3];
        const bin5X = startX + 4 * (binW + gap) + binW * 0.5;
        const bin5Top = bottomY - Math.ceil(bin5.items.length / colsPerBin) * cell;
        const bin4Top = bottomY - Math.ceil(bin4.items.length / colsPerBin) * cell;
        const labelY = Math.min(bin5Top, bin4Top) - 42;
        annotations.push({
          type: 'callout_stem',
          x: bin5X,
          y: labelY,
          targetY: bin5Top - 28,
          text: '最长 · 《死亡、新生与连续》 4,715 字',
          color: COLORS.tools,
        });
      }
      return;
    }

    // -------------------------------------------------------------------------
    // 09. EVOLUTION MATRIX: 3 Years × 7 Categories (All ~4,040 micro-pixels)
    // -------------------------------------------------------------------------
    if (scene === 'evolution') {
      const years = [2024, 2025, 2026];
      const leftLabelW = W < 600 ? 68 : 96;
      const colW = (usableW - leftLabelW) / 3;
      const startX = padX + leftLabelW;
      const startY = padTop + 52;
      const availH = usableH - 56;
      const rowGap = 14;

      // Pre-bucket items so each row gets proportional vertical height with zero overflow
      const grid = CAT_ORDER.map((cat) =>
        years.map((y) => particles.filter((pt) => pt.p.y === y && pt.p.cat === cat))
      );

      let cell = Math.max(2.4, Math.min(3.6, colW / 44));
      let maxCols = Math.max(18, Math.floor((colW - 14) / cell));
      let rowCounts = grid.map((row) => Math.max(3, ...row.map((items) => Math.ceil(items.length / maxCols))));
      let totalGridH = rowCounts.reduce((s, r) => s + r * cell, 0) + rowGap * (CAT_ORDER.length - 1);

      if (totalGridH > availH) {
        const scale = availH / totalGridH;
        cell = Math.max(2.0, cell * scale);
        maxCols = Math.max(20, Math.floor((colW - 14) / cell));
        rowCounts = grid.map((row) => Math.max(3, ...row.map((items) => Math.ceil(items.length / maxCols))));
        totalGridH = rowCounts.reduce((s, r) => s + Math.max(22, r * cell), 0) + rowGap * (CAT_ORDER.length - 1);
      }

      const centeredStartY = Math.max(startY, cy - totalGridH * 0.5 + 10);

      years.forEach((y, yi) => {
        annotations.push({
          type: 'matrix_col',
          x: startX + yi * colW + colW * 0.44,
          y: centeredStartY - 16,
          text: String(y),
        });
      });

      let curY = centeredStartY;
      CAT_ORDER.forEach((cat, ci) => {
        const thisRowH = Math.max(22, rowCounts[ci] * cell);
        annotations.push({
          type: 'matrix_row',
          x: startX - 12,
          y: curY + thisRowH * 0.5 + 4,
          text: CAT_LABELS[cat],
          color: COLORS[cat],
        });

        years.forEach((y, yi) => {
          const items = grid[ci][yi];
          const bx = startX + yi * colW;
          items.forEach((pt, idx) => {
            const c = idx % maxCols;
            const r = Math.floor(idx / maxCols);
            pt.is3d = false;
            pt.tx = bx + c * cell;
            pt.ty = curY + r * cell;
            pt.tsize = cell * 0.68;
            pt.talpha = y === 2026 ? 0.96 : 0.56;
            pt.trgb = hexToRgb(COLORS[cat]);
            pt.interactive = true;
          });
        });
        curY += thisRowH + rowGap;
      });
      return;
    }

    // -------------------------------------------------------------------------
    // 10. FINALE: Agricultural Writing Garden (5 Grand Spiral Galaxies)
    // -------------------------------------------------------------------------
    if (scene === 'finale') {
      const gardens = [
        { name: '日常与观察', cats: ['life'], col: COLORS.life, gx: -0.25, gy: -0.14 },
        { name: '阅读与审美', cats: ['culture'], col: COLORS.culture, gx: 0.25, gy: -0.18 },
        { name: '人机与创造', cats: ['ai', 'tools'], col: COLORS.ai, gx: 0.02, gy: 0.04 },
        { name: '常青写作', cats: ['writing', 'thinking'], col: COLORS.writing, gx: -0.24, gy: 0.22 },
        { name: '肉身与自然', cats: ['body'], col: COLORS.body, gx: 0.26, gy: 0.20 },
      ];

      const spreadX = usableW * 0.44;
      const spreadY = usableH * 0.44;

      gardens.forEach((g) => {
        const gcx = cx + g.gx * spreadX * 2;
        const gcy = cy + g.gy * spreadY * 2;
        const items = particles.filter((pt) => g.cats.includes(pt.p.cat));

        annotations.push({
          type: 'garden_label',
          x: gcx,
          y: gcy,
          text: g.name,
          color: g.col,
        });

        items.forEach((pt, idx) => {
          const goldenAngle = idx * 2.39996323;
          const r = 10 + Math.sqrt(idx) * (W < 600 ? 2.4 : 3.2);
          pt.is3d = false;
          pt.tx = gcx + Math.cos(goldenAngle) * r;
          pt.ty = gcy + Math.sin(goldenAngle) * r;
          pt.tsize = pt.p.y === 2026 ? (W < 600 ? 2.2 : 2.8) : 1.8;
          pt.talpha = pt.p.y === 2026 ? 0.92 : 0.32;
          pt.trgb = hexToRgb(g.col);
          pt.interactive = true;
        });
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Scene Switching
  // ---------------------------------------------------------------------------
  function setScene(scene, stepIdx, instant = false) {
    currentScene = scene;
    currentStepIdx = stepIdx;

    steps.forEach((el, i) => el.classList.toggle('is-active', i === stepIdx));
    tocList.querySelectorAll('.toc-item-btn').forEach((btn, i) => {
      btn.classList.toggle('is-current', i === stepIdx);
    });

    stepCounter.textContent = `${String(stepIdx + 1).padStart(2, '0')} / ${String(steps.length).padStart(2, '0')}`;
    const meta = SCENE_META[scene];
    if (meta) {
      vizKicker.textContent = meta.kicker;
      vizTitle.textContent = meta.title;
    }

    updateToggles(scene);
    computeLayout(scene);

    if (instant) {
      particles.forEach((pt) => {
        if (!pt.is3d) {
          pt.x = pt.tx;
          pt.y = pt.ty;
        }
        pt.size = pt.tsize;
        pt.alpha = pt.talpha;
        pt.rgb = pt.trgb.slice();
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Animation Loop (60fps Canvas 2D for ~4,040 micro-pixels)
  // ---------------------------------------------------------------------------
  function tick(now) {
    const t = now * 0.001;
    ctx.clearRect(0, 0, W, H);

    const isOrbit =
      currentScene === 'hero' || (currentScene === 'topics' && subMode.topics === 'cloud');
    if (isOrbit && !isDragging && !prefersReducedMotion) {
      rotY += 0.002;
    }

    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    const cosX = Math.cos(rotX);
    const sinX = Math.sin(rotX);
    const cx = W * 0.5;
    const cy = H * 0.52;
    const ease = prefersReducedMotion ? 0.35 : 0.095;

    let bestPostIdx = -1;
    let bestDist2 = 12 * 12;
    const doHitTest = !isDragging && pointerX >= 0;

    // 1. Update positions & fast hit-test in one pass
    for (let i = 0; i < particles.length; i++) {
      const pt = particles[i];
      let targetX = pt.tx;
      let targetY = pt.ty;
      let targetSize = pt.tsize;
      let targetAlpha = pt.talpha;

      if (pt.is3d) {
        const px = pt.cx3 + pt.x3 * pt.cr3;
        const py = pt.cy3 + pt.y3 * pt.cr3;
        const pz = pt.cz3 + pt.z3 * pt.cr3;

        const rx = px * cosY - pz * sinY;
        const rz1 = px * sinY + pz * cosY;
        const ry = py * cosX - rz1 * sinX;
        const rz = py * sinX + rz1 * cosX;

        const fov = 740;
        const persp = fov / (fov + rz + 280);
        targetX = cx + rx * persp;
        targetY = cy + ry * persp;
        targetSize = pt.tsize * persp * 1.12;
        targetAlpha = Math.max(0.16, Math.min(1, pt.talpha * (0.42 + 0.68 * persp)));
      } else if (currentScene === 'finale' && !prefersReducedMotion) {
        targetX += Math.cos(t * pt.speed + pt.phase) * 2.2;
        targetY += Math.sin(t * pt.speed * 0.8 + pt.phase) * 2.2;
      }

      pt.x += (targetX - pt.x) * ease;
      pt.y += (targetY - pt.y) * ease;
      pt.size += (targetSize - pt.size) * ease;
      pt.alpha += (targetAlpha - pt.alpha) * ease;
      pt.rgb[0] += (pt.trgb[0] - pt.rgb[0]) * ease;
      pt.rgb[1] += (pt.trgb[1] - pt.rgb[1]) * ease;
      pt.rgb[2] += (pt.trgb[2] - pt.rgb[2]) * ease;

      if (doHitTest && pt.interactive) {
        const dx = pt.x - pointerX;
        if (dx > -12 && dx < 12) {
          const dy = pt.y - pointerY;
          if (dy > -12 && dy < 12) {
            const d2 = dx * dx + dy * dy;
            if (d2 < bestDist2) {
              bestDist2 = d2;
              bestPostIdx = pt.postIdx;
            }
          }
        }
      }
    }

    if (bestPostIdx !== hoveredPostIdx) {
      hoveredPostIdx = bestPostIdx;
      updateReadout();
    }

    // 2. Draw annotations
    drawAnnotations(t);

    // 3. Draw base particles
    const dimFactor = hoveredPostIdx >= 0 ? 0.35 : 1;
    for (let i = 0; i < particles.length; i++) {
      const pt = particles[i];
      if (pt.postIdx === trackedPostIdx || pt.postIdx === hoveredPostIdx) continue;
      const s = pt.size;
      const a = pt.alpha * dimFactor;
      ctx.fillStyle = `rgba(${pt.rgb[0] | 0},${pt.rgb[1] | 0},${pt.rgb[2] | 0},${a.toFixed(2)})`;
      ctx.fillRect(Math.round(pt.x - s * 0.5), Math.round(pt.y - s * 0.5), s, s);
    }

    // 4. Draw ALL micro-pixels belonging to the tracked anchor post in crisp white
    if (trackedPostIdx >= 0) {
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < particles.length; i++) {
        const pt = particles[i];
        if (pt.postIdx !== trackedPostIdx) continue;
        const s = Math.max(pt.size + 0.8, 3.6);
        ctx.fillRect(Math.round(pt.x - s * 0.5), Math.round(pt.y - s * 0.5), s, s);
        if (pt.chunkIdx === 0) {
          const pulse = prefersReducedMotion ? 1 : 1 + Math.sin(t * 3.5) * 0.25;
          ctx.strokeStyle = 'rgba(255,255,255,0.5)';
          ctx.lineWidth = 1;
          ctx.strokeRect(
            Math.round(pt.x - (s * 0.5 + 2.5 * pulse)) + 0.5,
            Math.round(pt.y - (s * 0.5 + 2.5 * pulse)) + 0.5,
            Math.round(s + 5 * pulse),
            Math.round(s + 5 * pulse)
          );
        }
      }
    }

    // 5. Draw ALL micro-pixels belonging to the hovered post in bright white
    if (hoveredPostIdx >= 0) {
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < particles.length; i++) {
        const pt = particles[i];
        if (pt.postIdx !== hoveredPostIdx) continue;
        const s = Math.max(pt.size + 1.4, 4.4);
        ctx.fillRect(Math.round(pt.x - s * 0.5), Math.round(pt.y - s * 0.5), s, s);
      }
    }

    requestAnimationFrame(tick);
  }

  function drawAnnotations(t) {
    ctx.save();
    for (const a of annotations) {
      if (a.type === 'footer_stat') {
        ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = a.color;
        ctx.textAlign = 'center';
        ctx.fillText(a.text, a.x, a.y);
      } else if (a.type === 'label_center') {
        ctx.textAlign = 'center';
        ctx.font = '600 13.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
        ctx.fillStyle = a.color;
        ctx.fillText(a.title, a.x, a.y);
        ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = '#8a8a8a';
        ctx.fillText(a.sub, a.x, a.y + 15);
      } else if (a.type === 'label_left') {
        ctx.textAlign = 'left';
        ctx.font = '600 13.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
        ctx.fillStyle = a.color;
        ctx.fillText(a.title, a.x, a.y);
        ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = '#8a8a8a';
        ctx.fillText(a.sub, a.x + 50, a.y);
      } else if (a.type === 'month_axis') {
        ctx.textAlign = 'right';
        ctx.font = '10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = '#7a7a7a';
        ctx.fillText(a.text, a.x, a.y + 3.5);
      } else if (a.type === 'mini_month') {
        ctx.textAlign = 'center';
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = '#7a7a7a';
        ctx.fillText(a.text, a.x, a.y);
      } else if (a.type === 'missing_cell') {
        const pulse = prefersReducedMotion ? 1 : 0.65 + 0.35 * Math.sin(t * 4);
        ctx.fillStyle = `rgba(251, 113, 133, ${pulse.toFixed(2)})`;
        ctx.fillRect(Math.round(a.x - a.size * 0.5), Math.round(a.y - a.size * 0.5), a.size, a.size);
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 1;
        ctx.strokeRect(
          Math.round(a.x - a.size * 0.85) + 0.5,
          Math.round(a.y - a.size * 0.85) + 0.5,
          Math.round(a.size * 1.7),
          Math.round(a.size * 1.7)
        );
      } else if (a.type === 'split_header') {
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.topY - 12);
        ctx.lineTo(a.x, a.bottomY);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.textAlign = 'right';
        ctx.font = '700 22px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = a.leftCol;
        ctx.fillText(a.leftPct, a.x - 14, a.topY);
        ctx.font = '11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
        ctx.fillStyle = '#a3a3a3';
        ctx.fillText(a.leftSub, a.x - 14, a.topY + 16);

        ctx.textAlign = 'left';
        ctx.font = '700 22px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = a.rightCol;
        ctx.fillText(a.rightPct, a.x + 14, a.topY);
        ctx.font = '11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
        ctx.fillStyle = '#a3a3a3';
        ctx.fillText(a.rightSub, a.x + 14, a.topY + 16);
      } else if (a.type === 'donut_center') {
        ctx.textAlign = 'center';
        ctx.font = '700 32px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = a.color;
        ctx.fillText(a.big, a.x, a.y + 4);
        ctx.font = '12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
        ctx.fillStyle = '#9a9a9a';
        ctx.fillText(a.sub, a.x, a.y + 24);
      } else if (a.type === 'legend_row') {
        ctx.font = '11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
        const gap = 14;
        const widths = a.items.map((it) => ctx.measureText(it.label).width + 12);
        const total = widths.reduce((s, w) => s + w, 0) + gap * (a.items.length - 1);
        let curX = a.x - Math.min(total, W - 32) * 0.5;
        if (total <= W - 32) {
          a.items.forEach((it, idx) => {
            ctx.fillStyle = it.color;
            ctx.fillRect(curX, a.y - 8, 7, 7);
            ctx.fillStyle = '#a0a0a0';
            ctx.textAlign = 'left';
            ctx.fillText(it.label, curX + 11, a.y - 1);
            curX += widths[idx] + gap;
          });
        }
      } else if (a.type === 'bar_row_label') {
        ctx.textAlign = 'right';
        ctx.font = '500 12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
        ctx.fillStyle = a.color;
        ctx.fillText(`${a.label} ${a.count}`, a.x, a.y);
      } else if (a.type === 'drift_header') {
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.topY + 12);
        ctx.lineTo(a.x, a.bottomY);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = '#8a8a8a';
        ctx.textAlign = 'right';
        ctx.fillText('← 上半年 (1–6月)', a.x - 12, a.topY);
        ctx.textAlign = 'left';
        ctx.fillText('下半年 (7–12月) →', a.x + 12, a.topY);
      } else if (a.type === 'drift_row_label') {
        ctx.textAlign = 'center';
        ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
        ctx.fillStyle = a.color;
        ctx.fillText(a.label, a.x, a.y);
      } else if (a.type === 'hist_bin') {
        ctx.textAlign = 'center';
        ctx.font = '600 11.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = a.color;
        ctx.fillText(a.count, a.x, a.topY);
        ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = '#8a8a8a';
        ctx.fillText(a.label, a.x, a.bottomY);
      } else if (a.type === 'callout_stem') {
        ctx.strokeStyle = 'rgba(255, 106, 26, 0.55)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(Math.round(a.x) + 0.5, a.y + 8);
        ctx.lineTo(Math.round(a.x) + 0.5, a.targetY);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.textAlign = 'right';
        ctx.font = '500 11.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
        ctx.fillStyle = a.color;
        ctx.fillText(a.text, Math.min(a.x + 28, W - 20), a.y);
      } else if (a.type === 'matrix_col') {
        ctx.textAlign = 'center';
        ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = '#e5e5e5';
        ctx.fillText(a.text, a.x, a.y);
      } else if (a.type === 'matrix_row') {
        ctx.textAlign = 'right';
        ctx.font = '500 12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
        ctx.fillStyle = a.color;
        ctx.fillText(a.text, a.x, a.y);
      } else if (a.type === 'garden_label') {
        ctx.textAlign = 'center';
        ctx.font = '600 13px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
        ctx.fillStyle = 'rgba(0,0,0,0.78)';
        const tw = ctx.measureText(a.text).width + 16;
        ctx.fillRect(a.x - tw * 0.5, a.y - 11, tw, 22);
        ctx.fillStyle = a.color;
        ctx.fillText(a.text, a.x, a.y + 4);
      }
    }
    ctx.restore();
  }

  function updateReadout() {
    if (hoveredPostIdx < 0) {
      readout.hidden = true;
      canvas.classList.remove('is-hover-post');
      return;
    }
    const p = posts[hoveredPostIdx];
    readoutDate.textContent = p.d;
    readoutChars.textContent = `${p.c.toLocaleString()} 字`;
    readoutCat.textContent = CAT_LABELS[p.cat] || p.cat;
    readoutTitle.textContent = p.t;
    readout.hidden = false;
    canvas.classList.add('is-hover-post');
  }

  // ---------------------------------------------------------------------------
  // Events: Scroll, Resize, Orbit Drag, Click, TOC, Tracker
  // ---------------------------------------------------------------------------
  function resize() {
    const rect = canvas.getBoundingClientRect();
    W = Math.max(280, rect.width);
    H = Math.max(240, rect.height);
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    computeLayout(currentScene);
  }

  function updateScrollProgress() {
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const pct = Math.max(0, Math.min(100, (window.scrollY / maxScroll) * 100));
    progressFill.style.width = `${pct.toFixed(1)}%`;
  }

  function bindEvents() {
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('scroll', updateScrollProgress, { passive: true });

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const idx = steps.indexOf(entry.target);
            const scene = entry.target.dataset.scene;
            if (scene && scene !== currentScene) {
              setScene(scene, idx);
            }
          }
        });
      },
      { rootMargin: '-38% 0px -38% 0px', threshold: 0.01 }
    );
    steps.forEach((s) => observer.observe(s));

    tocTrigger.addEventListener('click', () => {
      const open = tocDrawer.hidden;
      tocDrawer.hidden = !open;
      tocTrigger.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', (e) => {
      if (!tocDrawer.hidden && !tocDrawer.contains(e.target) && !tocTrigger.contains(e.target)) {
        tocDrawer.hidden = true;
        tocTrigger.setAttribute('aria-expanded', 'false');
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !tocDrawer.hidden) {
        tocDrawer.hidden = true;
        tocTrigger.setAttribute('aria-expanded', 'false');
      }
    });

    trackerPills.querySelectorAll('.pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.landmark;
        trackerPills.querySelectorAll('.pill').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        if (key === 'random') {
          const idx = Math.floor(Math.random() * posts.length);
          setTracked(idx);
        } else if (landmarks[key]) {
          setTracked(landmarks[key].i);
        }
      });
    });

    if (openRandomBtn) {
      openRandomBtn.addEventListener('click', () => {
        const p26 = posts.filter((p) => p.y === 2026);
        const pick = p26[Math.floor(Math.random() * p26.length)];
        if (pick) window.open(pick.u, '_blank', 'noopener');
      });
    }

    canvas.addEventListener('pointermove', (e) => {
      const rect = canvas.getBoundingClientRect();
      pointerX = e.clientX - rect.left;
      pointerY = e.clientY - rect.top;

      if (isDragging) {
        const dx = e.clientX - dragStartX;
        const dy = e.clientY - dragStartY;
        if (Math.abs(dx) + Math.abs(dy) > 4) dragMoved = true;
        rotY += dx * 0.007;
        rotX = Math.max(-1.2, Math.min(1.2, rotX + dy * 0.007));
        dragStartX = e.clientX;
        dragStartY = e.clientY;
      }
    });

    canvas.addEventListener('pointerleave', () => {
      pointerX = -9999;
      pointerY = -9999;
      isDragging = false;
      canvas.classList.remove('is-dragging');
    });

    canvas.addEventListener('pointerdown', (e) => {
      const isOrbit =
        currentScene === 'hero' || (currentScene === 'topics' && subMode.topics === 'cloud');
      dragMoved = false;
      if (isOrbit) {
        isDragging = true;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        canvas.classList.add('is-dragging');
      }
    });

    window.addEventListener('pointerup', () => {
      isDragging = false;
      canvas.classList.remove('is-dragging');
    });

    canvas.addEventListener('click', () => {
      if (dragMoved) return;
      if (hoveredPostIdx >= 0 && posts[hoveredPostIdx]) {
        window.open(posts[hoveredPostIdx].u, '_blank', 'noopener');
      }
    });
  }

  init();
})();
