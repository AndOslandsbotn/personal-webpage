// What the two tabs of the effective resistance demo share: the colours of the voltage, the light on the clamp, and the worker.
// Classic script; load er-core.js first.
self.ERPaint = (() => {
  'use strict';

  const RAMP = ['#12707a', '#8fb9b8', '#e9dccb', '#dc8f6f', '#b23a2e'].map(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)));
  const UNKNOWN = [200, 194, 186];
  const SHADES = 12, TONES = 64;
  const clamp = (x, low, high) => Math.min(high, Math.max(low, x));

  // Turned by `yaw` about the upright axis, then by `pitch` about the level one. Screen: x right, y up, z towards the viewer.
  function rotation([yaw, pitch]) {
    const c = Math.cos(yaw), s = Math.sin(yaw), d = Math.cos(pitch), t = Math.sin(pitch);
    return [c, 0, s, t * s, d, -t * c, -d * s, t, d * c];
  }

  // The direction in which the points around each point vary least: across the surface. Gives the clamp its light.
  function normals(X, n, radius) {
    const { start, to } = ER.links(X, n, 3, radius), N = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) {
      let xx = 1e-4, yy = 1e-4, zz = 1e-4, xy = 0, xz = 0, yz = 0, mx = 0, my = 0, mz = 0;
      const m = start[i + 1] - start[i] + 1;
      for (let k = start[i]; k < start[i + 1]; k++) {
        const x = X[3 * to[k]] - X[3 * i], y = X[3 * to[k] + 1] - X[3 * i + 1], z = X[3 * to[k] + 2] - X[3 * i + 2];
        mx += x; my += y; mz += z; xx += x * x; yy += y * y; zz += z * z; xy += x * y; xz += x * z; yz += y * z;
      }
      xx -= mx * mx / m; yy -= my * my / m; zz -= mz * mz / m; xy -= mx * my / m; xz -= mx * mz / m; yz -= my * mz / m;
      const a = yy * zz - yz * yz, b = xz * yz - xy * zz, c = xy * yz - xz * yy;
      const d = xx * zz - xz * xz, e = xy * xz - xx * yz, f = xx * yy - xy * xy;
      let v = a > d && a > f ? [a, b, c] : d > f ? [b, d, e] : [c, e, f];
      for (let round = 0; round < 6; round++) {
        v = [a * v[0] + b * v[1] + c * v[2], b * v[0] + d * v[1] + e * v[2], c * v[0] + e * v[1] + f * v[2]];
        const size = Math.hypot(...v) || 1;
        v = v.map(x => x / size);
      }
      N.set(v, 3 * i);
    }
    return N;
  }

  // Colours: PAINT[shade][tone] for the dots, with a paler one for the surface between them. The last tone is for no voltage.
  const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
  const css = c => `rgb(${c.map(Math.round)})`;
  const tones = [...Array.from({ length: TONES + 1 }, (_, tone) => {
    const at = tone / TONES * (RAMP.length - 1), i = Math.min(RAMP.length - 2, Math.floor(at));
    return mix(RAMP[i], RAMP[i + 1], at - i);
  }), UNKNOWN];
  const PAINT = Array.from({ length: SHADES + 1 }, (_, shade) => tones.map(c => css(c.map(x => x * (0.72 + 0.28 * shade / SHADES)))));
  const PALE = tones.map(c => css(mix(c, [255, 255, 255], 0.5)));

  const toneOf = volt => Math.round(TONES * clamp(volt, 0, 1));
  const NO_TONE = TONES + 1;

  function size(canvas, width, height) {
    const ratio = Math.min(2, window.devicePixelRatio || 1), w = Math.round(width * ratio), h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const pen = canvas.getContext('2d');
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.clearRect(0, 0, width, height);
    return pen;
  }

  function dot(pen, x, y, radius, colour) {
    pen.fillStyle = colour;
    pen.beginPath();
    pen.arc(x, y, radius, 0, 7);
    pen.fill();
  }

  // The first n points of a surface, from back to front. S: x and y on the screen and the depth, N: normals, M: the rotation,
  // side: px between two points, tone: the colour of a point.
  function surface(pen, S, N, M, n, side, tone) {
    const order = Uint32Array.from({ length: n }, (_, i) => i).sort((i, j) => S[3 * i + 2] - S[3 * j + 2]);
    for (const i of order) {
      // Light from above on the left. Normals point towards the viewer, as only that side is seen.
      const x = N[3 * i], y = N[3 * i + 1], z = N[3 * i + 2], depth = M[6] * x + M[7] * y + M[8] * z;
      const light = (-0.35 * (M[0] * x + M[1] * y + M[2] * z) + 0.5 * (M[3] * x + M[4] * y + M[5] * z) + 0.79 * depth) * Math.sign(depth || 1);
      const t = tone(i);
      dot(pen, S[3 * i], S[3 * i + 1], 0.62 * side, PALE[t]); // hides what is behind
      dot(pen, S[3 * i], S[3 * i + 1], 0.42 * side, PAINT[Math.round(SHADES * clamp(0.25 + 0.85 * light, 0, 1))][t]);
    }
  }

  // Calls `receive` with the answers of `${maker}(answer)`, a function of er-core.js. It runs in a worker, or here if the
  // browser gives none. `remembered(question)` says which questions it must get again if it has to move.
  function worker(maker, receive, remembered) {
    const kept = [];
    let question, ask;
    const here = () => { ask = ER[maker](receive); [...kept, question].forEach(q => q && ask(q)); };
    try {
      const url = URL.createObjectURL(new Blob([`const ask = ${ER.source}.${maker}(postMessage.bind(self)); onmessage = e => ask(e.data);`], { type: 'text/javascript' }));
      const apart = new Worker(url);
      apart.onmessage = event => receive(event.data);
      apart.onerror = event => { event.preventDefault(); apart.terminate(); here(); };
      ask = q => apart.postMessage(q);
    } catch { here(); }
    return q => {
      if (remembered(q)) kept.push(q); else question = q;
      ask(q);
    };
  }

  const credit = words => `3D scan: ${words.replace('CC BY 4.0', '<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>')}.`;

  return { clamp, rotation, normals, toneOf, NO_TONE, SHADES, PAINT, size, dot, surface, worker, credit };
})();
