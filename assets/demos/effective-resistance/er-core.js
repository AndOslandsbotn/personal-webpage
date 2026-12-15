// Effective resistance between places in a cloud of points. No dependencies.
// Classic script: works in a page opened from disk. ER.source is the same code as text, for a worker:
// a page opened from disk may not start a worker from a file, but it may start one from text.
(function (root) {
'use strict';

function core() {
  'use strict';

  const bytes = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

  // Turn a data file (half-moon.js, clamp.js) into coordinates and masses.
  // The nets are nested: level k is the first count[k] points.
  function unpack(data) {
    const { dims, low, step } = data;
    const raw = new Uint16Array(bytes(data.points).buffer);
    const X = new Float64Array(raw.length);
    for (let i = 0; i < raw.length; i++) X[i] = low[i % dims] + step * raw[i];
    const levels = data.levels.map(level => {
      const share = new Uint16Array(bytes(level.share).buffer);
      let total = 0;
      for (const s of share) total += s;
      return { n: share.length, eps: level.eps, mass: Float64Array.from(share, s => s / total) };
    });
    return { dims, X, levels };
  }

  // Every point is linked to all points within distance rho.
  // The links of point i are to[start[i]] ... to[start[i + 1] - 1].
  function links(X, n, dims, rho) {
    const low = [0, 0, 0], size = [1, 1, 1];
    for (let a = 0; a < dims; a++) {
      let min = Infinity, max = -Infinity;
      for (let i = 0; i < n; i++) { const x = X[dims * i + a]; if (x < min) min = x; if (x > max) max = x; }
      low[a] = min;
      size[a] = Math.floor((max - min) / rho) + 1;
    }
    // Sort the points into boxes of side rho, so only nearby boxes are searched.
    const box = (i, a) => (a < dims ? Math.floor((X[dims * i + a] - low[a]) / rho) : 0);
    const boxes = size[0] * size[1] * size[2];
    const first = new Int32Array(boxes + 1), order = new Int32Array(n), of = new Int32Array(n);
    for (let i = 0; i < n; i++) { of[i] = box(i, 0) + size[0] * (box(i, 1) + size[1] * box(i, 2)); first[of[i] + 1]++; }
    for (let b = 0; b < boxes; b++) first[b + 1] += first[b];
    const next = first.slice();
    for (let i = 0; i < n; i++) order[next[of[i]]++] = i;

    const start = new Int32Array(n + 1), rho2 = rho * rho;
    let to = new Int32Array(n * 64), m = 0;
    for (let i = 0; i < n; i++) {
      if (m + n > to.length) { const larger = new Int32Array(Math.max(2 * to.length, m + n)); larger.set(to); to = larger; }
      const bx = box(i, 0), by = box(i, 1), bz = box(i, 2);
      for (let z = Math.max(0, bz - 1); z <= Math.min(size[2] - 1, bz + 1); z++) {
        for (let y = Math.max(0, by - 1); y <= Math.min(size[1] - 1, by + 1); y++) {
          const row = size[0] * (y + size[1] * z);
          const end = first[row + Math.min(size[0] - 1, bx + 1) + 1];
          for (let k = first[row + Math.max(0, bx - 1)]; k < end; k++) {
            const j = order[k];
            if (j === i) continue;
            let d2 = 0;
            for (let a = 0; a < dims; a++) { const d = X[dims * j + a] - X[dims * i + a]; d2 += d * d; }
            if (d2 <= rho2) to[m++] = j;
          }
        }
      }
      start[i + 1] = m;
    }
    return { n, start, to: to.slice(0, m) };
  }

  // Squared distance from every point to a place.
  function distances2(X, n, dims, place) {
    const d2 = new Float64Array(n);
    for (let i = 0; i < n; i++) for (let a = 0; a < dims; a++) { const d = X[dims * i + a] - place[a]; d2[i] += d * d; }
    return d2;
  }
  function nearest(X, n, dims, place) {
    const d2 = distances2(X, n, dims, place);
    let best = 0;
    for (let i = 1; i < n; i++) if (d2[i] < d2[best]) best = i;
    return [best];
  }
  // All points within the radius. A net too coarse to have one gives its nearest point.
  function region(X, n, dims, place, radius) {
    const d2 = distances2(X, n, dims, place), inside = [];
    for (let i = 0; i < n; i++) if (d2[i] <= radius * radius) inside.push(i);
    return inside.length ? inside : nearest(X, n, dims, place);
  }

  // Hold `source` at 1 volt and `sink` at 0. The resistance is 1 / current.
  // The link between i and j conducts mass[i] * mass[j]; masses of 1 give the counting measure.
  // Solved by conjugate gradients, scaled by the diagonal.
  function resistance(graph, mass, source, sink, tolerance = 1e-6) {
    const { n, start, to } = graph;
    const volt = new Float64Array(n), held = new Uint8Array(n);
    for (const i of sink) held[i] = 1;
    for (const i of source) { if (held[i]) return { value: 0, volt: null, steps: 0 }; }
    for (const i of source) { held[i] = 1; volt[i] = 1; }

    const degree = new Float64Array(n), x = new Float64Array(n), r = new Float64Array(n);
    const u = new Float64Array(n), q = new Float64Array(n), mu = new Float64Array(n);
    let rr0 = 0, rz = 0, steps = 0;
    for (let i = 0; i < n; i++) {
      let all = 0, fromSource = 0;
      for (let k = start[i]; k < start[i + 1]; k++) { const j = to[k]; all += mass[j]; fromSource += mass[j] * volt[j]; }
      degree[i] = all * mass[i];
      if (held[i] || !degree[i]) { held[i] = 1; continue; }
      r[i] = fromSource * mass[i];
      u[i] = r[i] / degree[i];
      rr0 += r[i] * r[i];
      rz += r[i] * u[i];
    }
    for (let rr = rr0; rr > tolerance * tolerance * rr0 && steps < 5000; steps++) {
      for (let i = 0; i < n; i++) mu[i] = mass[i] * u[i];
      let uq = 0;
      for (let i = 0; i < n; i++) {
        if (held[i]) continue;
        let sum = 0;
        for (let k = start[i], end = start[i + 1]; k < end; k++) sum += mu[to[k]];
        q[i] = degree[i] * u[i] - mass[i] * sum;
        uq += u[i] * q[i];
      }
      const alpha = rz / uq;
      let rzNew = 0;
      rr = 0;
      for (let i = 0; i < n; i++) {
        if (held[i]) continue;
        x[i] += alpha * u[i];
        r[i] -= alpha * q[i];
        rr += r[i] * r[i];
        rzNew += r[i] * r[i] / degree[i];
      }
      const beta = rzNew / rz;
      rz = rzNew;
      for (let i = 0; i < n; i++) if (!held[i]) u[i] = r[i] / degree[i] + beta * u[i];
    }
    for (let i = 0; i < n; i++) if (!held[i]) volt[i] = x[i];

    let current = 0;
    for (const i of source) for (let k = start[i]; k < start[i + 1]; k++) current += mass[i] * mass[to[k]] * (1 - volt[to[k]]);
    return { value: current > 0 ? 1 / current : Infinity, volt, steps };
  }

  const WAYS = [
    { regions: false, weighted: false },
    { regions: false, weighted: true },
    { regions: true, weighted: false },
    { regions: true, weighted: true },
  ];

  // One net: the resistance from the first place to each of the others, in all four ways.
  // `volt` is the voltage from the first place to the last one, with regions and the Voronoi-mass measure.
  // `ends` is 1/deg + 1/deg of the two single points, for the same pairs: deg is the number of links at a point.
  // Pauses after every resistance, so that a long calculation can be dropped halfway.
  function* inSteps(cloud, k, places, { rho, radius, tolerance }) {
    const { X, dims } = cloud, { n, mass } = cloud.levels[k];
    const graph = links(X, n, dims, rho), plain = new Float64Array(n).fill(1);
    const single = places.map(p => nearest(X, n, dims, p));
    const regions = places.map(p => region(X, n, dims, p, radius));
    const values = [];
    let volt = null;
    for (const way of WAYS) {
      const sets = way.regions ? regions : single, row = [];
      for (const sink of sets.slice(1)) {
        yield;
        const out = resistance(graph, way.weighted ? mass : plain, sets[0], sink, tolerance);
        if (way.regions && way.weighted) volt = out.volt;
        row.push(out.value);
      }
      values.push(row);
    }
    const [first, ...others] = single.map(([i]) => 1 / (graph.start[i + 1] - graph.start[i]));
    return { n, links: graph.to.length / 2, values, volt, ends: others.map(other => first + other) };
  }
  function fourWays(...question) {
    const steps = inSteps(...question);
    for (;;) { const step = steps.next(); if (step.done) return step.value; }
  }

  // Answers questions from a page, net after net from the coarsest. A new question replaces the old one.
  //   ask({ name, cloud, rho, radius })    a cloud to remember
  //   ask({ id, name, places, quick })     gives { id, name, k, values, volt, ends, ms } for each net, then { id, name, reach }
  // `reach` is the last net. A quick answer stops after about 50 ms. Any other stops
  // before a net that would take more than 1.5 s by itself on this device.
  function calculator(answer, { slice = 25, quickly = 50, longest = 1500 } = {}) {
    const clouds = {};
    let latest = 0;
    return function ask({ id, name, places, quick, ...cloud }) {
      if (cloud.cloud) { clouds[name] = { ...cloud, times: [] }; return; }
      const mine = ++latest, about = clouds[name], { levels } = about.cloud, { times } = about;
      let k = 0, steps = null, spent = 0, ms = 0;
      // The number of links, and so the time, grows as the square of the number of points.
      const guess = () => times[k] || times[k - 1] * (levels[k].n / levels[k - 1].n) ** 2;
      const tooLong = () => k > 0 && (quick ? spent + guess() > quickly : guess() > (times[k] ? 2 : 1) * longest);
      function work() {
        if (mine !== latest) return;
        const start = performance.now();
        for (let now = start; now - start < slice;) {
          if (!steps) {
            if (k === levels.length || tooLong()) { answer({ id, name, reach: k - 1 }); return; }
            steps = inSteps(about.cloud, k, places, about);
            ms = 0;
          }
          const step = steps.next(), before = now;
          now = performance.now();
          ms += now - before;
          if (step.done) {
            times[k] = Math.min(ms, times[k] || Infinity);
            spent += times[k++];
            steps = null;
            answer({ id, name, k: k - 1, values: step.value.values, volt: step.value.volt, ends: step.value.ends, ms });
          }
        }
        setTimeout(work, 0);
      }
      work();
    };
  }

  /* The clamp that closes (clamp-closing.js) */

  function unpackClosing({ points, share, side, low, step }) {
    const X = Float64Array.from(new Uint16Array(bytes(points).buffer), (v, i) => low[i % 3] + step * v);
    const shares = new Uint16Array(bytes(share).buffer), all = shares.reduce((a, b) => a + b, 0);
    return { X, n: shares.length, mass: Float64Array.from(shares, v => v / all), side: Float64Array.from(new Int8Array(bytes(side).buffer), v => v / 127) };
  }

  // The points x, y, z in X, turned around the pivot for an opening in cm. `side` is 1 and -1 for the two rigid halves.
  function pose(X, side, opening, { pivot, arm }) {
    const out = Float64Array.from(X), half = Math.asin(opening / 2 / arm);
    for (let i = 0; i < side.length; i++) {
      const c = Math.cos(side[i] * half), s = Math.sin(side[i] * half), x = X[3 * i] - pivot[0], y = X[3 * i + 1] - pivot[1];
      out[3 * i] = pivot[0] + c * x - s * y;
      out[3 * i + 1] = pivot[1] + s * x + c * y;
    }
    return out;
  }

  // The resistance between the regions at the jaw tips, with the Voronoi-mass measure, and the voltage of every point.
  function closed(cloud, opening, data, tolerance) {
    const Y = pose(cloud.X, cloud.side, opening, data), tips = pose(data.tips.flat(), [1, -1], opening, data);
    const [a, b] = [0, 3].map(i => region(Y, cloud.n, 3, [...tips.subarray(i, i + 3)], data.radius));
    return resistance(links(Y, cloud.n, 3, data.rho), cloud.mass, a, b, tolerance);
  }

  // ask({ data }) first, then ask({ opening }) gives { opening, value, volt }. Only the latest question is answered.
  function closer(answer) {
    let data, cloud, latest = 0;
    return function ask(question) {
      if (question.data) { data = question.data; cloud = unpackClosing(data); return; }
      const mine = ++latest;
      setTimeout(() => {
        if (mine !== latest) return;
        const { value, volt } = closed(cloud, question.opening, data);
        answer({ opening: question.opening, value, volt });
      }, 0);
    };
  }

  return { unpack, links, nearest, region, resistance, fourWays, calculator, unpackClosing, pose, closed, closer };
}

root.ER = core();
root.ER.source = `(${core})()`;
})(typeof self !== 'undefined' ? self : globalThis);
