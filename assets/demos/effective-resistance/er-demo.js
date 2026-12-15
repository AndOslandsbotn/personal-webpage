// The effective resistance demo. Classic script, no dependencies; load er-core.js, er-paint.js and the data files first, and
// er-closing.js with its data for the second tab.
//
// Every <div class="er-demo"></div> becomes a cloud of points with three places A, B and C, and four charts of the
// resistance between them, one for each way to measure it. The numbers and the words about them come from the values that
// er-core.js calculates, here in the browser.
//
// A net is an eps-cover, also called a level: 0 is the coarsest. `values[way][pair]` is a resistance, with pair 0 from A to B and 1 from A to C.
(() => {
  'use strict';

  const { clamp, rotation, normals, toneOf, NO_TONE, SHADES, PAINT, size, dot, surface, worker, credit } = ERPaint;
  const NAMES = ['A', 'B', 'C'];
  const PAIRS = [['A', 'B'], ['A', 'C']];
  // `limit`: the limit for eps -> 0, with a fixed rho
  const WAYS = [
    { title: 'Points, counting measure', limit: '<i>R</i> ≈ 1/deg(A) + 1/deg(C)' },
    { title: 'Points, Voronoi-mass measure', limit: '<i>R</i> → ∞' },
    { title: 'Regions, counting measure', limit: '<i>R</i> → 0' },
    { title: 'Regions, Voronoi-mass measure', limit: '<i>R</i> → <i>R</i><sub>ρ</sub> ≈ <i>K</i> / Cap<sub><i>f</i>\u2009²</sub>(A, C)' },
  ];
  const BEST = 3;            // regions, Voronoi-mass measure: its voltage colours the cloud
  const EXAMPLES = [
    { key: 'half-moon', button: 'Half moon', hint: '', front: [0, 0], credit: 'Synthetic data, as in the paper.' },
    { key: 'clamp', button: 'Scanned clamp', hint: ' Drag the clamp to turn it.', front: [0.32, 0.4] },
  ];
  const STEP = 700;          // ms per net when the net refines by itself
  const LEAST = [Math.log10(300), Math.log10(6)]; // height of the charts, at least: counting measure, Voronoi-mass measure
  const SLIP = 5;            // px: a press that moves less than this is a click or a tap, and not a drag

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const tap = matchMedia('(pointer: coarse)').matches ? 'tap' : 'click';
  const ease = t => t * t * (3 - 2 * t);
  const number = (x, options) => x.toLocaleString('en', options);
  const count = n => number(n);
  const possible = v => v > 0 && v < Infinity; // 0: the places overlap. Infinity: no connection.
  const write = (element, words) => { if (element.textContent !== words) element.textContent = words; };
  const distance = (p, q) => Math.hypot(...p.map((x, k) => x - q[k]));

  /* Words about the numbers */

  const times = x => (x < 1000 ? x.toFixed(x < 10 ? 2 : x < 100 ? 1 : 0) : count(Math.round(x)));
  function trouble(values) {
    const pair = values.findIndex(v => !possible(v));
    if (pair < 0) return '';
    const [p, q] = PAIRS[pair];
    return values[pair] === 0 ? `${p} and ${q} overlap.` : `${p} and ${q} are not connected.`;
  }

  /* Geometry */

  // For every point of a net, the nearest point of a coarser net.
  function parents(X, dims, n, coarse) {
    const parent = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      if (i < coarse) { parent[i] = i; continue; }
      let best = Infinity;
      for (let j = 0; j < coarse; j++) {
        let d2 = 0;
        for (let a = 0; a < dims; a++) { const d = X[dims * i + a] - X[dims * j + a]; d2 += d * d; }
        if (d2 < best) { best = d2; parent[i] = j; }
      }
    }
    return parent;
  }

  /* One example: its data, where the places are, and what is known about them */

  function open(example) {
    const data = ER_DATA[example.key], cloud = ER.unpack(data), { X, dims, levels } = cloud, n = levels.at(-1).n;
    const low = [Infinity, Infinity, Infinity], high = low.map(x => -x);
    for (let i = 0; i < X.length; i++) { const a = i % dims; low[a] = Math.min(low[a], X[i]); high[a] = Math.max(high[a], X[i]); }
    const centre = data.places[0].map((_, a) => (low[a] + high[a]) / 2);
    let reach = 0;
    if (dims === 3) for (let i = 0; i < n; i++) reach = Math.max(reach, Math.hypot(X[3 * i] - centre[0], X[3 * i + 1] - centre[1], X[3 * i + 2] - centre[2]));
    else reach = (high[1] - low[1]) / 2 + 1.1 * data.radius;
    return {
      ...example, data, cloud, dims, n, low, high, centre, reach, count: levels.map(l => l.n),
      normals: dims === 3 ? normals(X, n, 3.2 * levels.at(-1).eps) : null,
      // Dots grow with their mass. The heaviest ones are drawn last, on top.
      order: levels.map(l => Uint32Array.from(l.mass.keys()).sort((i, j) => l.mass[i] - l.mass[j])),
      heavy: levels.map(l => Float64Array.from(l.mass).sort()[Math.floor(0.97 * l.n)]),
      parents: {},
      places: data.places.map(p => [...p]), moved: false,
      turn: [...example.front],
      version: 0,            // goes up whenever a place moves
      nets: [],              // per level: { values, height, theory, ends, volt, version }
      fresh: 0,              // so many of the nets count as new. The others are from before the last move, and look old.
      last: levels.length - 1, // the finest net that this device has time for
      level: 0,
      complete: false,
      played: false,
      range: [null, null],   // of the charts with the counting and with the Voronoi-mass measure
    };
  }

  /* The demo */

  let demos = 0;

  // The tabs, if er-closing.js is there
  function build(host) {
    const id = `er-demo-${++demos}`;
    if (!self.ERClosing || !self.ER_CLOSING) { settling(host, id); return; }
    const names = ['A distance that settles', 'Close in space, far along the object'];
    host.innerHTML = `<div class="er-demo-tabs" role="tablist" aria-label="Demos">${names.map((name, i) => (
      `<button type="button" role="tab" id="${id}-tab${i}" aria-controls="${id}-panel${i}" aria-selected="${!i}" tabindex="${i ? -1 : 0}">${name}</button>`)).join('')}</div>${
      names.map((_, i) => `<div role="tabpanel" id="${id}-panel${i}" aria-labelledby="${id}-tab${i}"${i ? ' hidden' : ''}></div>`).join('')}`;
    const tabs = [...host.querySelectorAll('[role=tab]')], panels = [...host.querySelectorAll('[role=tabpanel]')];
    let closing = null;
    const choose = i => {
      tabs.forEach((tab, j) => { tab.setAttribute('aria-selected', String(i === j)); tab.tabIndex = i === j ? 0 : -1; panels[j].hidden = i !== j; });
      if (i === 1) closing ||= ERClosing(panels[1], `${id}-closing`);
    };
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => choose(i));
      tab.addEventListener('keydown', event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        choose(1 - i);
        tabs[1 - i].focus();
      });
    });
    settling(panels[0], id);
  }

  function settling(root, id) {
    const examples = EXAMPLES.filter(e => ER_DATA[e.key]);
    root.innerHTML = `
      <div class="er-demo-sides">
        <div class="er-demo-left">
          <div class="er-demo-stage">
            <canvas class="er-demo-cloud"></canvas>
            <div role="application" aria-label="Regions on the point cloud">
              ${NAMES.map(name => `<button type="button" class="er-demo-place" aria-label="Region ${name}" aria-pressed="false" aria-describedby="${id}-keys"><span>${name}</span></button>`).join('')}
            </div>
          </div>
          <p class="er-demo-under"><span class="er-demo-hint"></span>
            <span class="er-demo-key">Voltage: A <i></i> C</span></p>
          <div class="er-demo-controls">
            <div class="er-demo-examples" role="group" aria-label="Example">
              ${examples.map(e => `<button type="button" class="er-demo-button" aria-pressed="false">${e.button}</button>`).join('')}
            </div>
            <button type="button" class="er-demo-button er-demo-again">Reset</button>
            <label class="er-demo-net"><span>ε-cover</span>
              <input type="range" min="0" step="1" value="0"><output></output></label>
          </div>
          <p class="er-demo-credit"></p>
        </div>
        <div class="er-demo-right">
          <p class="er-demo-title"></p>
          <p class="er-demo-legend">
            <span><svg width="30" height="10" aria-hidden="true"><path class="er-demo-line is-1" d="M0 5H30"/></svg> <i>R</i>(A, C)</span>
            <span><svg width="30" height="10" aria-hidden="true"><path class="er-demo-line is-0" d="M0 5H30"/></svg> <i>R</i>(A, B)</span>
            <span><svg width="30" height="10" aria-hidden="true"><path class="er-demo-line is-ends" d="M1 5H30"/></svg> 1/deg(A) + 1/deg(C)</span></p>
          <div class="er-demo-ways">
            ${WAYS.map((way, w) => `<div class="er-demo-way${w === BEST ? ' is-best' : ''}" role="group" aria-labelledby="${id}-way${w}">
              <p class="er-demo-name" id="${id}-way${w}">${way.title}</p>
              <div class="er-demo-plot"><svg aria-hidden="true"></svg></div>
            </div>`).join('')}
          </div>
        </div>
      </div>
      <details class="er-demo-more"><summary>Details</summary>
      <table class="er-demo-theory">
        <caption>Limits as ε → 0</caption>
        <thead><tr><td></td><th scope="col">Counting measure</th><th scope="col">Voronoi-mass measure</th></tr></thead>
        <tbody>${['Points', 'Regions'].map((name, row) => `<tr><th scope="row">${name}</th>
          ${WAYS.slice(2 * row, 2 * row + 2).map(way => `<td>${way.limit}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>
      <p class="er-demo-notes">Log–log axes: <i>R</i> against the number of cover centers, relative to <i>R</i>(A, C) on the coarsest cover.
        deg: degree. Cap: capacity. <i>f</i>: density. ρ: the longest edge. <i>K</i>: depends on ρ.</p>
      <table class="er-demo-numbers"></table>
      </details>
      <p class="er-demo-hidden" id="${id}-keys">Move it with the arrow keys. Or press Enter to pick it up, and ${tap} its new position. Escape lets go.</p>
      <p class="er-demo-hidden" aria-live="polite"></p>`;

    const $ = selector => root.querySelector(selector), $$ = selector => [...root.querySelectorAll(selector)];
    const stage = $('.er-demo-stage'), canvas = $('.er-demo-cloud');
    const circles = $$('.er-demo-place'), slider = $('input'), live = $('[aria-live]');
    const ways = $$('.er-demo-way').map(way => ({ svg: way.querySelector('svg') }));

    const opened = {};
    let E = null;            // the example on show
    let width = 0, height = 0, scale = 1;
    let job = 0;             // the question that is being answered
    let rushing = false, again = false; // it is a quick one, and whether the next one waits
    let moving = null;       // the number of the place that is on the move
    let picked = null;       // the number of the place that was picked up with a click, and waits for its new spot
    let grip = null;         // { x, y, dx, dy, dragged } while a pointer holds a place
    let play = null;         // { since } while the net refines by itself
    let shown = 0;           // how far the lines are drawn, in levels
    let frame = 0, before = 0, cloudOld = true, chartsOld = true, tableOld = true;

    /* Calculating */

    const ask = worker('calculator', answer => {
      if (answer.id !== job || answer.name !== E.key) return; // outdated
      if ('reach' in answer) finish(answer.reach);
      else take(answer);
    }, question => question.cloud);

    function request(quick) {
      if (quick && rushing) { again = true; return; }
      again = false;
      rushing = quick;
      E.complete = false;
      E.start = null;
      E.waiting = [];
      E.asked = E.version;
      ask({ id: ++job, name: E.key, places: E.places, quick });
    }

    function take({ k, values, volt, ends }) {
      // `height` is the place on the logarithmic axis. Each chart starts at 0 with A to C in the first net, or with A to B if
      // A to C has no value.
      if (k === 0) E.start = values.map(row => (possible(row[1]) ? row[1] : row[0]));
      const net = { values, volt, version: E.asked, ends,
        height: values.map((row, w) => row.map(v => (possible(v) ? Math.log10(v / E.start[w]) : null))), theory: Math.log10(ends[1] / E.start[0]) };
      if (rushing) { E.waiting.push(net); return; } // while moving, show all nets of one answer together
      E.nets[k] = net;
      E.fresh = Math.max(E.fresh, k + 1);
      tableOld = true;
      refresh();
    }

    function finish(reach) {
      if (rushing) {
        rushing = false;
        E.waiting.forEach((net, k) => { E.nets[k] = net; });
        E.fresh = reach + 1;
        if (again) request(true);
      } else {
        E.complete = true;
        E.last = reach;
        E.nets.length = E.fresh = reach + 1;
        E.level = Math.min(E.level, reach);
        if (!play) { if (!E.played) end(); tell(); }
      }
      tableOld = true;
      refresh();
    }

    /* Refining by itself */

    function begin() {
      const still = reducedMotion.matches;
      E.level = still ? E.last : 0;
      E.played = !still;
      play = still ? null : { since: 0 };
      if (still && E.complete) end();
      refresh();
    }

    function end() {
      const ended = play || !E.played;
      play = null;
      E.played = true;
      E.level = E.last;
      if (ended && E.complete) tell();
      refresh();
    }

    function advance(now) {
      shown = E.level;
      if (!play) return;
      if (E.complete && E.level === E.last) { end(); return; }
      // Wait for the next net. Start when all are there, or after a second, so that the scale of the charts stands still.
      play.opened ??= now;
      const ready = E.fresh > E.level + 1 && (E.complete || E.level > 0 || now - play.opened > 1000);
      if (!ready || !play.since) { play.since = now; return; }
      const t = (now - play.since) / STEP;
      shown = E.level + ease(clamp((t - 0.3) / 0.7, 0, 1));
      if (t >= 1) { E.level++; play.since = now; cloudOld = true; }
    }

    /* The cloud */

    function project(p) {
      const M = E.matrix, x = p[0] - E.centre[0], y = p[1] - E.centre[1], z = E.dims === 3 ? p[2] - E.centre[2] : 0;
      return [width / 2 + scale * (M[0] * x + M[1] * y + M[2] * z), height / 2 - scale * (M[3] * x + M[4] * y + M[5] * z), M[6] * x + M[7] * y + M[8] * z];
    }

    // Where the points of the finest net are on the screen.
    function projectAll() {
      const key = `${E.key} ${E.turn} ${scale} ${width} ${height}`;
      if (E.screenKey === key) return E.screen;
      const S = E.screen ||= new Float32Array(3 * E.n), { X } = E.cloud, p = [0, 0, 0];
      E.matrix = rotation(E.turn);
      for (let i = 0; i < E.n; i++) {
        for (let a = 0; a < E.dims; a++) p[a] = X[E.dims * i + a];
        S.set(project(p), 3 * i);
      }
      E.screenKey = key;
      return S;
    }

    function drawCloud() {
      const S = projectAll(), k = E.level, n = E.count[k], { eps, mass } = E.cloud.levels[k];
      // The voltage of this net, or that of the finest newer one while this one is being calculated
      const from = k < E.fresh || !E.fresh ? k : E.fresh - 1;
      const volt = E.nets[from]?.volt;
      const parent = from === k ? null : (E.parents[`${k} ${from}`] ||= parents(E.cloud.X, E.dims, n, E.count[from]));
      const pen = size(canvas, width, height), tone = i => (volt ? toneOf(volt[parent ? parent[i] : i]) : NO_TONE), side = eps * scale;
      if (E.dims === 3) { surface(pen, S, E.normals, E.matrix, n, side, tone); return; }
      for (const i of E.order[k]) dot(pen, S[3 * i], S[3 * i + 1], side * (0.2 + 0.38 * Math.sqrt(Math.min(1, mass[i] / E.heavy[k]))), PAINT[SHADES][tone(i)]);
    }

    function drawCircles() {
      const S = projectAll(), size = 2 * E.data.radius * scale, near = E.cloud.levels.at(-1).eps * scale;
      E.places.forEach((place, j) => {
        const [x, y, z] = project(place), { style, classList } = circles[j];
        let behind = false;
        if (E.dims === 3) for (let i = 0; i < E.n && !behind; i++) behind = S[3 * i + 2] > z + E.data.radius && Math.hypot(S[3 * i] - x, S[3 * i + 1] - y) < near;
        style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        style.setProperty('--er-size', `${size.toFixed(1)}px`);
        style.zIndex = behind ? 1 : 2 + Math.round(10 * (z + E.reach));
        classList.toggle('is-behind', behind);
      });
    }

    /* The charts */

    // Without a value (the places overlap) there is no line at all. Values from before a move may be missing on their own.
    const full = (w, pair, a, b) => E.nets.slice(a, b).every(net => net.height[w][pair] !== null);
    const drawn = (w, pair) => { // up to which net
      if (!full(w, pair, 0, E.fresh)) return 0;
      return full(w, pair, E.fresh) ? E.nets.length : E.fresh;
    };

    function wanted(weighted) {
      let low = Infinity, high = -Infinity;
      for (const w of [weighted, weighted + 2]) for (const pair of [0, 1]) {
        for (const net of E.nets.slice(0, drawn(w, pair))) { low = Math.min(low, net.height[w][pair]); high = Math.max(high, net.height[w][pair]); }
      }
      if (!weighted) for (const net of E.nets.slice(0, drawn(0, 1))) { low = Math.min(low, net.theory); high = Math.max(high, net.theory); }
      if (low > high) low = high = 0;
      // Leave room below falling lines, and equal room around the others.
      const room = Math.max(0, LEAST[weighted] - (high - low));
      const range = weighted ? [low - room / 2, high + room / 2] : [low - room, high];
      if (moving !== null && E.range[weighted]) return [Math.min(range[0], E.range[weighted][0]), Math.max(range[1], E.range[weighted][1])];
      return range;
    }

    function drawCharts(passed) {
      let still = true;
      for (const c of [0, 1]) {
        const goal = wanted(c), now = E.range[c];
        if (!now || reducedMotion.matches || Math.hypot(now[0] - goal[0], now[1] - goal[1]) < 0.004) E.range[c] = goal;
        else { E.range[c] = now.map((x, i) => x + (goal[i] - x) * (1 - Math.exp(-passed / 70))); still = false; }
      }
      ways.forEach(({ svg }, w) => { svg.innerHTML = chart(w, svg.parentNode.clientWidth, svg.parentNode.clientHeight, E.range[w % 2]); });
      return still;
    }

    function chart(w, W, H, [low, high]) {
      const left = 42, right = W - 14, top = 10, bottom = H - 26;
      if (right < left + 20 || bottom < top + 20) return '';
      const first = Math.log(E.count[0]), last = Math.log(E.count[E.last]);
      const across = k => {
        const i = Math.min(E.last, Math.floor(k)), j = Math.min(E.last, i + 1), a = Math.log(E.count[i]), b = Math.log(E.count[j]);
        return left + 8 + (right - left - 8) * (a + (b - a) * (k - i) - first) / (last - first || 1);
      };
      const up = v => bottom - 6 - (bottom - top - 6) * (v - low) / (high - low);
      const text = (x, y, words, anchor, kind = '') => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" class="${kind}">${words}</text>`;
      let out = '';

      // Up: as few round steps as fit, and small marks at 1, 2, 3 ... 9 of every power of ten, as on logarithmic paper
      const most = clamp(Math.floor((bottom - top) / 30), 2, 5);
      const base = [2, 10, 100, 1e3, 1e4, 1e6, 1e9].find(f => (high - low) / Math.log10(f) < most) || 1e12;
      for (let m = Math.ceil(low / Math.log10(base)); m * Math.log10(base) <= high; m++) {
        const y = up(m * Math.log10(base));
        out += `<path class="er-demo-grid" d="M${left} ${y.toFixed(1)}H${right}"/>`;
        out += text(left - 5, y + 4, m ? `${m > 0 ? '×' : '÷'}${count(base ** Math.abs(m))}` : 'start', 'end');
      }
      if (high - low < 4) {
        for (let power = Math.floor(low); power <= high; power++) {
          for (let digit = 1; digit < 10; digit++) {
            const at = power + Math.log10(digit);
            if (at >= low && at <= high) out += `<path class="er-demo-axis" d="M${left} ${up(at).toFixed(1)}h4"/>`;
          }
        }
      }

      // Across: the chosen net, and the first and the last where there is room
      const here = across(shown), label = k => count(E.count[k]), size = k => 7.5 * label(k).length;
      const own = clamp(across(E.level), left + 8 + size(E.level) / 2 - 12, right + 12 - size(E.level) / 2);
      out += `<path class="er-demo-axis" d="M${left} ${top}V${bottom}H${right}"/><path class="er-demo-mark" d="M${here.toFixed(1)} ${top}V${bottom}"/>`;
      out += text(own, bottom + 18, label(E.level), 'middle', 'is-chosen');
      if (own - size(E.level) / 2 - 8 > left - 4 + size(0)) out += text(left - 4, bottom + 18, label(0), 'start');
      if (own + size(E.level) / 2 + 8 < right + 12 - size(E.last)) out += text(right + 12, bottom + 18, label(E.last), 'end');

      // 1/deg(A) + 1/deg(C)
      if (w === 0) {
        const end = Math.min(drawn(0, 1), play ? E.level + 1 : Infinity);
        out += `<path class="er-demo-line is-ends" d="${E.nets.slice(0, end).map((net, k) => `${k ? 'L' : 'M'}${across(k).toFixed(1)} ${up(net.theory).toFixed(1)}`).join('')}"/>`;
      }

      // A solid line up to the chosen net, pale beyond it, and pale and apart where the values are from before the move
      for (const pair of [1, 0]) {
        const end = Math.min(drawn(w, pair), play ? E.level + 1 : Infinity);
        if (!end) continue;
        const at = k => `${across(k).toFixed(1)} ${up(E.nets[k].height[w][pair]).toFixed(1)}`;
        const path = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => `${i ? 'L' : 'M'}${at(a + i)}`).join('');
        const strong = Math.min(E.level, E.fresh - 1);
        let line = path(0, strong);
        if (play && shown > E.level && E.nets[E.level + 1]) {
          const part = shown - E.level, a = E.nets[E.level].height[w][pair], b = E.nets[E.level + 1].height[w][pair];
          line += `L${here.toFixed(1)} ${up(a + (b - a) * part).toFixed(1)}`;
        }
        if (!play) {
          out += `<path class="er-demo-line is-${pair} is-pale" d="${path(Math.max(0, strong), E.fresh - 1)}${path(E.fresh, end - 1)}"/>`;
        }
        out += `<path class="er-demo-line is-${pair}" d="${line}"/>`;
        for (let k = 0; k < end; k++) {
          const [x, y] = at(k).split(' ');
          out += `<circle class="er-demo-dot is-${pair}${k > strong ? ' is-pale' : ''}" cx="${x}" cy="${y}" r="${k === E.level ? 4.5 : 2.8}"/>`;
        }
      }
      return out;
    }

    /* Words */

    // One cover without a value is enough to take a line away, so all of them count.
    const problem = () => E.nets.slice(0, Math.max(E.fresh, 1)).map(net => trouble(net.values[BEST])).find(Boolean) || '';

    function say() {
      const k = E.level, old = !E.nets[k] || k >= E.fresh;
      ways.forEach(({ svg }) => svg.closest('.er-demo-way').classList.toggle('is-old', old));
      write($('.er-demo-title'), problem() || 'Effective resistance as ε → 0');
      slider.max = E.last;
      slider.value = k;
      slider.setAttribute('aria-valuetext', `${count(E.count[k])} cover centers`);
      write($('output'), `${count(E.count[k])} centers`);
    }

    // Only new values. Nets that are still to come have a row already, so that the table keeps its height.
    function fillTable() {
      const show = v => (v === 0 ? 'overlap' : v === Infinity ? 'no edges' : number(v, { minimumSignificantDigits: 4, maximumSignificantDigits: 4 }));
      const cells = net => {
        if (!net) return ['…', '…', '…'];
        const [b, c] = net;
        return [show(b), show(c), possible(b) && possible(c) ? times(c / b) : ''];
      };
      const body = (title, pick, name = '') => `<tbody${name}><tr><th scope="rowgroup" colspan="4">${title}</th></tr>${E.count.slice(0, E.last + 1).map((n, k) => (
        `<tr><th scope="row">${count(n)}</th>${cells(k < E.fresh && pick(E.nets[k])).map(cell => `<td>${cell}</td>`).join('')}</tr>`)).join('')}</tbody>`;
      $('.er-demo-numbers').innerHTML = `<caption>Values</caption><thead><tr><th scope="col">Centers</th><th scope="col">R(A, B)</th><th scope="col">R(A, C)</th><th scope="col">Ratio</th></tr></thead>`
        + body('1/deg + 1/deg', net => net.ends, ' class="er-demo-ends"') + WAYS.map((way, w) => body(way.title, net => net.values[w])).join('');
    }

    // For screen readers, when something has come to an end
    let soon = 0;
    function tell() {
      clearTimeout(soon);
      soon = setTimeout(() => {
        if (moving !== null || play || !E.complete) return;
        const { values } = E.nets[E.level], bad = problem();
        write(live, `${count(E.count[E.level])} cover centers. ${bad || `${WAYS[BEST].title}: R(A, C) is ${times(values[BEST][1] / values[BEST][0])} times R(A, B).`}`);
      }, 400);
    }

    /* Drawing */

    function refresh(cloud = true) {
      cloudOld ||= cloud;
      chartsOld = true;
      frame ||= requestAnimationFrame(draw);
    }

    function draw(now) {
      frame = 0;
      if (!width) return;
      const passed = Math.min(100, now - before);
      before = now;
      const turned = cloudOld;
      advance(now);
      if (cloudOld || turned) { cloudOld = false; drawCloud(); drawCircles(); }
      if (chartsOld) { chartsOld = !drawCharts(passed); say(); }
      if (tableOld) { tableOld = false; fillTable(); }
      if (play || chartsOld) { chartsOld = true; frame ||= requestAnimationFrame(draw); }
    }

    /* Moving the places */

    // The place on the cloud at a point of the screen, and how many px beside the cloud that point is.
    function spot(x, y) {
      if (E.dims === 2) {
        const at = [E.centre[0] + (x - width / 2) / scale, E.centre[1] - (y - height / 2) / scale];
        const to = at.map((v, a) => clamp(v, E.low[a], E.high[a]));
        return { to, beside: scale * distance(at, to) };
      }
      // Of the points under the pointer, the one nearest to the viewer. Beside the clamp: the nearest one on the screen.
      const S = projectAll(), reach = 1.05 * E.cloud.levels.at(-1).eps * scale;
      let front = -1, close = -1, best = Infinity;
      for (let i = 0; i < E.n; i++) {
        const d = Math.hypot(S[3 * i] - x, S[3 * i + 1] - y);
        if (d < reach && (front < 0 || S[3 * i + 2] > S[3 * front + 2])) front = i;
        if (d < best) { best = d; close = i; }
      }
      const i = front < 0 ? close : front;
      return { to: [...E.cloud.X.subarray(3 * i, 3 * i + 3)], beside: best };
    }

    function place(j, to) {
      if (to.every((v, a) => v === E.places[j][a])) return;
      if (play) end();
      // From now on all results are old. During a move they follow closely, so then they stay as they are.
      if (moving === null) { E.fresh = 0; tableOld = true; }
      moving = j;
      E.places[j] = to;
      E.moved = true;
      E.version++;
      request(true);
      refresh();
    }

    // The place is let go: calculate all nets.
    function settle() {
      if (moving === null) return;
      write(live, `${NAMES[moving]} moved. Calculating.`);
      moving = null;
      rushing = false;
      const old = E.nets.findIndex(net => net.version !== E.version);
      E.fresh = Math.min(E.fresh, old < 0 ? E.nets.length : old);
      tableOld = true;
      request(false);
      refresh();
    }

    // Moving without dragging: pick a place up, then click or tap its new spot.
    function pick(j) {
      if (j === null && picked !== null) write(live, `${NAMES[picked]} let go.`);
      picked = j;
      circles.forEach((circle, i) => { circle.classList.toggle('is-picked', i === j); circle.setAttribute('aria-pressed', String(i === j)); });
      root.classList.toggle('is-picking', j !== null);
      if (j !== null) write(live, `${NAMES[j]} picked up. ${tap === 'tap' ? 'Tap' : 'Click'} its new spot.`);
      hint();
    }
    function hint() {
      write($('.er-demo-hint'), picked === null ? `Drag A, B or C.${E.hint}` : `${tap === 'tap' ? 'Tap' : 'Click'} the new position of ${NAMES[picked]}.`);
    }
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && picked !== null) pick(null); });

    const at = event => { const box = stage.getBoundingClientRect(); return [event.clientX - box.left, event.clientY - box.top]; };

    circles.forEach((circle, j) => {
      let dragged = false, rest = 0;
      circle.addEventListener('pointerdown', event => {
        if (event.button || !E) return;
        const [x, y] = at(event), [cx, cy] = project(E.places[j]);
        grip = { x, y, dx: cx - x, dy: cy - y };
        dragged = false;
        try { circle.setPointerCapture(event.pointerId); } catch { /* the pointer is gone already */ }
        circle.classList.add('is-held');
      });
      circle.addEventListener('pointermove', event => {
        if (!grip) return;
        const [x, y] = at(event);
        if (!dragged && Math.hypot(x - grip.x, y - grip.y) < SLIP) return;
        if (picked !== null) pick(null);
        dragged = true;
        place(j, spot(x + grip.dx, y + grip.dy).to);
      });
      for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        circle.addEventListener(name, () => {
          circle.classList.remove('is-held');
          if (grip) { grip = null; settle(); }
        });
      }

      // Also Enter and Space. A drag ends with a click too: that one does not count.
      circle.addEventListener('click', event => {
        if (!E || (event.detail && dragged)) return;
        settle();
        circle.focus({ preventScroll: true });
        pick(picked === j ? null : j);
      });

      circle.addEventListener('keydown', event => {
        const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!way || event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        step(j, way);
        clearTimeout(rest);
        rest = setTimeout(settle, 300);
      });
      circle.addEventListener('blur', () => { if (!grip) settle(); });
    });

    // One press of an arrow key: 0.4 of the region's radius.
    function step(j, [dx, dy]) {
      const far = 0.4 * E.data.radius, [x, y] = project(E.places[j]);
      if (E.dims === 2) { place(j, spot(x + dx * far * scale, y + dy * far * scale).to); return; }
      // Along the surface: of the points around, the one that lies furthest that way and least to the side.
      const S = projectAll(), { X } = E.cloud, from = E.places[j];
      let best = 0, to = -1;
      for (let i = 0; i < E.n; i++) {
        if (Math.hypot(X[3 * i] - from[0], X[3 * i + 1] - from[1], X[3 * i + 2] - from[2]) > 1.3 * far) continue;
        const u = S[3 * i] - x, v = S[3 * i + 1] - y, score = u * dx + v * dy - 0.7 * Math.abs(u * dy - v * dx);
        if (score > best) { best = score; to = i; }
      }
      if (to >= 0) place(j, [...X.subarray(3 * to, 3 * to + 3)]);
    }

    /* Turning the clamp */

    function turn(yaw, pitch) {
      E.turn = [E.turn[0] + yaw, clamp(E.turn[1] + pitch, -Math.PI / 2, Math.PI / 2)];
      sayTurn();
      refresh();
    }
    function sayTurn() {
      const turns = E.dims === 3, degrees = Math.round(((E.turn[0] * 180 / Math.PI) % 360 + 540) % 360 - 180);
      const set = (name, value) => (value === null ? canvas.removeAttribute(name) : canvas.setAttribute(name, value));
      set('tabindex', turns ? '0' : null);
      set('role', turns ? 'slider' : 'img');
      set('aria-label', turns ? 'Turn the clamp' : 'A cloud of points with a half moon of many more points');
      set('aria-valuemin', turns ? '-180' : null);
      set('aria-valuemax', turns ? '180' : null);
      set('aria-valuenow', turns ? String(degrees) : null);
      set('aria-valuetext', turns ? `Turned ${degrees} degrees, tilted ${Math.round(E.turn[1] * 180 / Math.PI)} degrees` : null);
    }
    let held = null;         // where the pointer was last, while it turns the clamp
    let press = null;        // where the last press on the cloud began, until it turns out to be more than a click or a tap
    canvas.addEventListener('pointerdown', event => {
      press = event.button || !event.isPrimary ? null : [event.clientX, event.clientY];
      if (!press || E?.dims !== 3) return;
      held = press;
      try { canvas.setPointerCapture(event.pointerId); } catch { /* the pointer is gone already */ }
    });
    canvas.addEventListener('pointermove', event => {
      if (press && Math.hypot(event.clientX - press[0], event.clientY - press[1]) >= SLIP) press = null;
      if (!held || press) return;
      turn((event.clientX - held[0]) * 0.01, (event.clientY - held[1]) * 0.01);
      held = [event.clientX, event.clientY];
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(name, () => { held = null; if (name === 'pointercancel') press = null; });
    }
    // Puts down the place that was picked up. A click far beside the cloud does nothing.
    canvas.addEventListener('click', event => {
      if (!press || picked === null) return;
      press = null;
      const { to, beside } = spot(...at(event)), j = picked;
      if (beside > E.data.radius * scale) return;
      pick(null);
      place(j, to);
      settle();
    });
    canvas.addEventListener('keydown', event => {
      const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (E.dims !== 3 || !way || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      turn(way[0] * Math.PI / 18, way[1] * Math.PI / 18);
    });

    /* The other controls */

    function show(example) {
      if (E) pick(null);
      grip = null;
      settle();
      if (play) end();
      job++;                 // answers that are still on their way belong to the example before
      rushing = false;
      tableOld = true;
      const isNew = !opened[example.key];
      E = opened[example.key] ||= open(example);
      if (isNew) ask({ name: E.key, cloud: E.cloud, rho: E.data.rho, radius: E.data.radius });
      root.classList.toggle('is-solid', E.dims === 3);
      $$('.er-demo-examples button').forEach((button, i) => button.setAttribute('aria-pressed', String(examples[i] === example)));
      hint();
      write($('.er-demo-credit'), E.credit || '');
      if (E.data.credit) $('.er-demo-credit').innerHTML = credit(E.data.credit);
      scale = Math.min(width, height) / 2 / E.reach;
      sayTurn();
      if (isNew) begin(); else tell();
      if (!E.complete) request(false);
      refresh();
    }

    $$('.er-demo-examples button').forEach((button, i) => button.addEventListener('click', () => { if (E !== opened[examples[i].key]) show(examples[i]); }));

    slider.addEventListener('input', () => {
      if (!E) return;        // not in view yet
      const level = Number(slider.value);
      if (play) end();
      E.level = level;
      if (E.complete) tell();
      refresh();
    });

    $('.er-demo-again').addEventListener('click', () => {
      if (!E) return;
      pick(null);
      moving = null;
      rushing = false;
      tableOld = true;
      E.turn = [...E.front];
      if (E.moved) {
        E.places = E.data.places.map(p => [...p]);
        E.moved = false;
        E.version++;
        E.nets = [];
        E.fresh = 0;
        E.range = [null, null];
        request(false);
      }
      sayTurn();
      begin();
    });

    /* Size, and the start: when the demo comes into view */

    const resize = () => {
      width = stage.clientWidth;
      height = stage.clientHeight;
      if (E) { scale = Math.min(width, height) / 2 / E.reach; refresh(); }
    };
    new ResizeObserver(resize).observe(root);
    new ResizeObserver(resize).observe(stage);
    for (const { svg } of ways) new ResizeObserver(() => E && refresh(false)).observe(svg.parentNode);
    resize();

    if (!examples.length) return;
    if (!('IntersectionObserver' in window)) { show(examples[0]); return; }
    const watch = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { watch.disconnect(); if (!E) show(examples[0]); }
    });
    watch.observe(stage);
  }

  const start = () => document.querySelectorAll('.er-demo').forEach(build);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
