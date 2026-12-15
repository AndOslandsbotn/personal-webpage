// The second tab of the effective resistance demo: the jaws of the clamp close, and three distances between their tips are
// compared. Classic script; load er-core.js, er-paint.js and clamp-closing.js first. er-demo.js calls ERClosing(panel, id).
//
// The distances of every opening come from clamp-closing.js (tools/make_closing.py). The voltage that colours the clamp is
// calculated here.
self.ERClosing = (panel, id) => {
  'use strict';

  const { clamp, rotation, normals, toneOf, NO_TONE, size, surface, worker, credit } = ERPaint;
  const D = ER_CLOSING, cloud = ER.unpackClosing(D), { openings } = D, last = openings.length - 1;
  const VIEW = rotation([0, 0.3]);       // seen a little from above
  const SECONDS = 9;                     // from open to closed
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const LINES = [
    { name: 'Straight line', kind: 'is-straight', values: D.straight },
    { name: 'Shortest path', kind: 'is-path', values: D.path },
    { name: 'Region-based effective resistance', kind: '', values: D.resistance },
  ];
  LINES.forEach(line => { line.part = line.values.map(v => v / line.values[0]); });
  // The first opening at which an edge joins the jaws: there the shortest path falls most. The second chart is about that moment.
  const contact = D.path.reduce((best, v, k) => (k && D.path[k - 1] - v > D.path[best - 1] - D.path[best] ? k : best), 1);
  const CHARTS = [
    { name: 'From open to closed', from: 0, to: last, ticks: [6, 4, 2, 0] },
    { name: 'The moment of contact', from: contact - 2, to: openings.indexOf(0.5), ticks: [0.65, 0.6, 0.55, 0.5] },
  ];
  const cm = v => `${v.toFixed(1)}\u00a0cm`, percent = v => `${Math.round(100 * v)}\u00a0%`;
  const write = (element, words) => { if (element.textContent !== words) element.textContent = words; };

  panel.innerHTML = `
    <div class="er-demo-sides">
      <div class="er-demo-left">
        <div class="er-demo-stage"><canvas class="er-demo-cloud" role="img" aria-label="The scanned clamp, with regions A and B at its jaw tips"></canvas></div>
        <p class="er-demo-under"><span></span><span class="er-demo-key">Voltage: A <i></i> B</span></p>
        <div class="er-demo-controls">
          <button type="button" class="er-demo-button">Close the clamp</button>
          <label class="er-demo-net"><span>Opening</span>
            <input type="range" min="0" max="${last}" step="1" value="0"><output></output></label>
        </div>
        <p class="er-demo-credit">${credit(D.credit)}</p>
      </div>
      <div class="er-demo-right">
        <p class="er-demo-title">Three distances between the jaw tips</p>
        <dl class="er-demo-three">${LINES.map(line => `<div><dt><svg width="30" height="10" aria-hidden="true"><path class="er-demo-line ${line.kind}" d="M1 5H30"/></svg> ${line.name}</dt><dd></dd></div>`).join('')}</dl>
        <div class="er-demo-ways">${CHARTS.map((c, i) => `
          <div class="er-demo-way" role="group" aria-labelledby="${id}-chart${i}">
            <p class="er-demo-name" id="${id}-chart${i}">${c.name}</p>
            <div class="er-demo-plot"><svg aria-hidden="true"></svg></div>
          </div>`).join('')}
        </div>
      </div>
    </div>
    <details class="er-demo-more"><summary>Details</summary>
      <p class="er-demo-notes">Axes: the opening at the middle of the jaws, and each distance as a share of its value for the open clamp. Shaded: the range of the second chart.
        Edges join points closer than ρ = ${D.rho * 10} mm, so the jaws connect before they touch, at an opening of ${(10 * openings[contact]).toFixed(1)} mm.
        The scan is of the closed clamp: here its two halves turn around the pivot, and two flat faces are added where the jaws meet.</p>
      <table class="er-demo-numbers"><caption>Values</caption><thead><tr><th scope="col">Opening</th>${LINES.map(line => `<th scope="col">${line.name}</th>`).join('')}</tr></thead>
        <tbody>${openings.map((v, k) => `<tr><th scope="row">${(10 * v).toFixed(1)} mm</th><td>${D.straight[k].toFixed(2)} cm</td><td>${D.path[k].toFixed(2)} cm</td><td>${percent(LINES[2].part[k])}</td></tr>`).join('')}</tbody></table>
    </details>
    <p class="er-demo-hidden" aria-live="polite"></p>`;

  const $ = selector => panel.querySelector(selector), $$ = selector => [...panel.querySelectorAll(selector)];
  const stage = $('.er-demo-stage'), canvas = $('canvas'), slider = $('input'), button = $('button');
  const numbers = $$('dd'), plots = $$('.er-demo-plot svg');
  const open = ER.pose(cloud.X, cloud.side, openings[0], D), turned = normals(open, cloud.n, 3.2 * D.eps); // the jaws apart
  const still = { pivot: [0, 0], arm: D.arm };
  const bare = ER.pose(turned, cloud.side.map(s => -s), openings[0], still); // the normals of the closed clamp
  const centre = [0, 1, 2].map(a => { let low = Infinity, high = -Infinity; for (let i = a; i < open.length; i += 3) { low = Math.min(low, open[i]); high = Math.max(high, open[i]); } return (low + high) / 2; });
  let reach = [0, 0];
  for (const points of [open, cloud.X]) {
    for (let i = 0; i < cloud.n; i++) {
      const [x, y] = turnedPoint(points, i);
      reach = [Math.max(reach[0], Math.abs(x)), Math.max(reach[1], Math.abs(y))];
    }
  }

  let k = 0, play = null, frame = 0, closing = true; // closing: what the button does next
  const volts = new Map();

  const ask = worker('closer', answer => { volts.set(answer.opening, answer.volt); refresh(); }, question => question.data);
  ask({ data: { points: D.points, share: D.share, side: D.side, low: D.low, step: D.step, pivot: D.pivot, arm: D.arm, tips: D.tips, rho: D.rho, radius: D.radius } });

  function turnedPoint(P, i) {
    const x = P[3 * i] - centre[0], y = P[3 * i + 1] - centre[1], z = P[3 * i + 2] - centre[2], M = VIEW;
    return [M[0] * x + M[1] * y + M[2] * z, M[3] * x + M[4] * y + M[5] * z, M[6] * x + M[7] * y + M[8] * z];
  }

  function go(to) {
    k = clamp(to, 0, last);
    if (k === 0 || k === last) closing = k === 0;
    if (!volts.has(openings[k])) ask({ opening: openings[k] });
    refresh();
  }

  function drawClamp() {
    const width = stage.clientWidth, height = stage.clientHeight;
    if (!width) return;
    const pen = size(canvas, width, height), scale = 0.95 * Math.min(width / reach[0], height / reach[1]) / 2, opening = openings[k];
    const screen = P => { const S = new Float32Array(P.length); for (let i = 0; i < P.length / 3; i++) { const [x, y, z] = turnedPoint(P, i); S.set([width / 2 + scale * x, height / 2 - scale * y, z], 3 * i); } return S; };
    const S = screen(ER.pose(cloud.X, cloud.side, opening, D)), N = ER.pose(bare, cloud.side, opening, still);
    const tips = screen(ER.pose(D.tips.flat(), [1, -1], opening, D));
    // Until this voltage is there: that of the nearest opening that has one
    const near = volts.get(opening) || volts.get([...volts.keys()].sort((a, b) => Math.abs(a - opening) - Math.abs(b - opening))[0]);
    surface(pen, S, N, VIEW, cloud.n, D.eps * scale, i => (near ? toneOf(near[i]) : NO_TONE));

    const line = (points, colour, dash) => {
      pen.lineJoin = pen.lineCap = 'round';
      for (const [stroke, wide] of [['rgb(255 255 255 / 85%)', 5.5], [colour, 2.5]]) {
        pen.setLineDash(stroke === colour ? dash : []);
        pen.strokeStyle = stroke;
        pen.lineWidth = wide;
        pen.beginPath();
        points.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y)));
        pen.stroke();
      }
      pen.setLineDash([]);
    };
    line(D.routes[k].map(i => [S[3 * i], S[3 * i + 1]]), '#1a1a1a', []);
    const ends = [[tips[0], tips[1]], [tips[3], tips[4]]];
    line(ends, '#6b6b6b', [5, 5]);
    ends.forEach(([x, y], i) => {
      const radius = Math.max(10, D.radius * scale);
      pen.lineWidth = 2.5;
      pen.strokeStyle = '#1a1a1a';
      pen.beginPath();
      pen.arc(x, y, radius, 0, 7);
      pen.stroke();
      pen.font = '700 16px system-ui, sans-serif';
      pen.textAlign = 'center';
      pen.textBaseline = 'middle';
      pen.fillStyle = '#1a1a1a';
      pen.fillText(i ? 'B' : 'A', x, y + (i ? 1 : -1) * (radius + 12));
    });
  }

  function chart({ from, to, ticks }, W, H, full) {
    const left = 42, right = W - 14, top = 10, bottom = H - 26;
    if (right < left + 20 || bottom < top + 20) return '';
    const start = openings[from], end = openings[to];
    const across = v => left + (right - left) * (start - v) / (start - end), up = part => bottom - (bottom - top) * part / 1.02;
    const text = (x, y, words, anchor) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}">${words}</text>`;
    let out = '';
    for (const part of [0, 0.25, 0.5, 0.75, 1]) {
      out += `<path class="er-demo-grid" d="M${left} ${up(part).toFixed(1)}H${right}"/>`;
      if (part * 2 % 1 === 0) out += text(left - 5, up(part) + 4, percent(part), 'end');
    }
    if (full) { // where the second chart is
      const [a, b] = [CHARTS[1].from, CHARTS[1].to].map(i => across(openings[i]));
      out += `<rect class="er-demo-band" x="${(a - 1).toFixed(1)}" y="${top}" width="${(b - a + 2).toFixed(1)}" height="${bottom - top}"/>`;
    }
    out += `<path class="er-demo-axis" d="M${left} ${top}V${bottom}H${right}"/>`;
    for (const v of ticks) {
      if (v !== end && across(end) - across(v) < 52) continue; // no room beside the last one
      out += text(across(v), bottom + 18, `${10 * v}${v === ticks.at(-1) ? ' mm' : ''}`, v === end ? 'end' : v === start ? 'start' : 'middle');
    }
    const inside = k >= from && k <= to;
    if (inside) out += `<path class="er-demo-mark" d="M${across(openings[k]).toFixed(1)} ${top}V${bottom}"/>`;
    for (const { kind, part } of LINES) {
      const at = i => `${across(openings[i]).toFixed(1)} ${up(part[i]).toFixed(1)}`;
      out += `<path class="er-demo-line ${kind}" d="${Array.from({ length: to - from + 1 }, (_, i) => `${i ? 'L' : 'M'}${at(from + i)}`).join('')}"/>`;
      if (inside) { const [x, y] = at(k).split(' '); out += `<circle class="er-demo-dot ${kind}" cx="${x}" cy="${y}" r="4.5"/>`; }
    }
    return out;
  }

  const readout = () => [cm(D.straight[k]), cm(D.path[k]), `${percent(LINES[2].part[k])} of open`];
  const spoken = () => `${(openings[k] * 10).toFixed(1)} mm open. ${LINES.map((line, i) => `${line.name} ${readout()[i]}`).join(', ')}.`;
  const say = () => write($('[aria-live]'), spoken()); // for screen readers, when the clamp stops

  function refresh() { frame ||= requestAnimationFrame(draw); }

  function draw(now) {
    frame = 0;
    if (!stage.clientWidth) { play = null; return; } // the other tab is open
    if (play) {
      play.since ??= now;
      const t = (now - play.since) / 1000 / SECONDS, at = Math.round(play.from + (play.to - play.from) * Math.min(1, t * last / Math.abs(play.to - play.from)));
      if (at !== k) go(at);
      if (k === play.to) { play = null; say(); }
      refresh();
    }
    drawClamp();
    plots.forEach((svg, i) => { svg.innerHTML = chart(CHARTS[i], svg.parentNode.clientWidth, svg.parentNode.clientHeight, i === 0); });
    const words = readout();
    numbers.forEach((element, i) => write(element, words[i]));
    slider.value = k;
    write($('output'), `${(openings[k] * 10).toFixed(1)} mm`);
    slider.setAttribute('aria-valuetext', spoken());
    write(button, play ? 'Pause' : closing ? 'Close the clamp' : 'Open the clamp');
  }

  button.addEventListener('click', () => {
    if (play) { play = null; say(); refresh(); return; }
    const to = closing ? last : 0;
    if (reducedMotion.matches) { go(to); say(); return; }
    play = { from: k, to };
    refresh();
  });
  slider.addEventListener('input', () => { play = null; go(Number(slider.value)); });
  new ResizeObserver(refresh).observe(stage);
  plots.forEach(svg => new ResizeObserver(refresh).observe(svg.parentNode));
  go(0);
  return panel;
};
