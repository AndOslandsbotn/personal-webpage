// LVM and UMAP side by side, in 2D and 3D (layouts/projects/embedding-zoom.html).
//
// Both show the same 50,000 digits, and both place the same new ones: a digit that the visitor draws (lvm-charts.js and
// umap-place.js, here in the browser), or 5,000 that were placed in advance and are replayed at the measured speeds.
// The data comes from tools/export_embedding_demo.py.
//
// Places have x, y and z, where 2D maps have z = 0. A camera looks at `target`, with `turn` (3 x 3, by rows) from the
// data's directions to the screen's: x to the right, y up and z towards the viewer. `scale` is px per unit.
//
// LVM's map has two levels, and its dots move from one to the other while one zooms. So a zoom holds on to a dot, and keeps
// that dot where it is on the screen.
(() => {
  const page = document.querySelector('.duo');
  if (!page) return;

  const $ = selector => page.querySelector(selector);
  const $$ = selector => [...page.querySelectorAll(selector)];
  const { files } = page.dataset;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const mix = (a, b, t) => a + (b - a) * t;
  const ease = t => t * t * (3 - 2 * t);
  // Screen readers may read a line again when it is written again, also with the same words
  const write = (line, words) => { if (line.textContent !== words) line.textContent = words; };

  const STEP = [1.3, 2.4];   // zoom where the dots leave level 1 and arrive at level 2
  const MAX_ZOOM = 40;
  const CLOSE = 7;           // zoom of the button "Zoom to it"
  const GLIDE = 900;         // ms
  const SWAY = 5000;         // ms
  const DEPTH = 2.5;         // distance from the eye to the target, in heights of the map
  const NEAR = 10;
  const PIXELS = 784;
  const SLOWER = 50;         // the 5,000 digits are in slow motion
  const PAUSE = 150;         // ms between UMAP's runs while the pen moves, so that slow phones keep up
  const COLOURS = DIGIT_COLOURS.map(colour => [1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16) / 255));

  let info, labels, truths, guesses; // labels of the dots and of the 5,000 digits, and what both methods say these are
  let dimension = 2;
  let drawing = null;        // { pixels, truth, similar, lvm, umap }
  let race = null;           // { start, done }
  let lit = null;            // the digit that the legend highlights

  /* Files */

  const cache = new Map();

  function fetchBuffer(name) {
    if (!cache.has(name)) {
      cache.set(name, fetch(files + name).then(response => {
        if (!response.ok) throw new Error(`${name}: ${response.status}`);
        return response.arrayBuffer();
      }));
      cache.get(name).catch(() => cache.delete(name));
    }
    return cache.get(name);
  }

  // 16 bit to places with x, y and z
  function unpack(packed, dims, { low, span }) {
    const places = new Float32Array(packed.length / dims * 3);
    for (let i = 0; i < packed.length / dims; i++) {
      for (let axis = 0; axis < dims; axis++) places[3 * i + axis] = low[axis] + packed[dims * i + axis] / 65535 * span;
    }
    return places;
  }

  // Both levels of LVM, or UMAP's one map twice. With the places of the 5,000 digits in each
  async function loadMaps(name) {
    const dims = dimension;
    const boxes = info.views[`${name}-${dims}d`].maps;
    const names = name === 'lvm' ? [`lvm-${dims}d-0.bin`, `lvm-${dims}d-1.bin`] : [`umap-${dims}d.bin`];
    const [news, ...packed] = await Promise.all([`new-${dims}d.bin`, ...names].map(fetchBuffer));
    const first = name === 'lvm' ? 0 : 2; // in the file with the new digits: LVM's two levels, and then UMAP
    const size = info.unseen * dims;
    const maps = packed.map((buffer, i) => unpack(new Uint16Array(buffer), dims, boxes[i]));
    const places = packed.map((_, i) => unpack(new Uint16Array(news, 2 * size * (first + i), size), dims, boxes[i]));
    return { maps: [maps[0], maps[maps.length - 1]], news: [places[0], places[places.length - 1]] };
  }

  /* 3 x 3 matrices, by rows */

  const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const times = (a, b) => Array.from({ length: 9 }, (_, at) => {
    const [row, column] = [Math.floor(at / 3), at % 3];
    return a[3 * row] * b[column] + a[3 * row + 1] * b[3 + column] + a[3 * row + 2] * b[6 + column];
  });
  const sideways = angle => [Math.cos(angle), 0, Math.sin(angle), 0, 1, 0, -Math.sin(angle), 0, Math.cos(angle)];
  const upwards = angle => [1, 0, 0, 0, Math.cos(angle), -Math.sin(angle), 0, Math.sin(angle), Math.cos(angle)];

  // A label of 10 or more is a digit placed among the wrong ones. It is black
  const VERTEX = `
    attribute vec3 map0, map1;
    attribute float label;
    uniform mat3 turn;
    uniform vec3 target;
    uniform vec2 size; // of the map in px
    uniform float scale, dot, ratio, opened, fade, lit, onlyWrong;
    uniform mediump float flatMap;
    uniform vec3 colours[10];
    varying vec3 colour;
    void main() {
      bool wrong = label > 9.5;
      vec3 p = turn * (mix(map0, map1, opened) - target) * scale;
      float w = 1.0 - (1.0 - flatMap) * p.z / (${DEPTH.toFixed(1)} * size.y);
      if (w < 0.15 || (onlyWrong > 0.5 && !wrong)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
      gl_Position = vec4(p.xy * 2.0 / size, -p.z / (4.0 * scale) * w, w);
      gl_PointSize = dot * ratio / w;
      // In 3D, dots fade with the distance
      float far = clamp(0.5 - p.z / min(1.3 * scale, 2.0 * size.y), 0.0, 1.0) * (1.0 - flatMap);
      float pale = max(0.75 * far, fade);
      if (lit > -0.5 && abs(lit - label) > 0.5) pale = 0.88;
      colour = wrong ? vec3(0.1) : mix(colours[int(mod(label, 10.0) + 0.5)], vec3(1.0), pale);
    }`;

  const FRAGMENT = `
    precision mediump float;
    uniform float flatMap;
    varying vec3 colour;
    void main() {
      if (length(gl_PointCoord - 0.5) > 0.5) discard;
      float alpha = mix(1.0, 0.8, flatMap);
      gl_FragColor = vec4(colour * alpha, alpha);
    }`;

  function createView(part) {
    const name = part.dataset.view;
    const levels = name === 'lvm' ? 2 : 1;
    const dots = part.querySelector('.view-dots');
    const marks = part.querySelector('.view-marks');
    const message = part.querySelector('.view-message');
    const gl = dots.getContext('webgl', { antialias: false });
    if (!gl) throw Object.assign(new Error('no WebGL'), { text: 'These maps need WebGL, which this browser does not offer.' });

    let maps = null;
    let borders = [];
    let width = 0;
    let height = 0;
    let box = null;         // of all the maps of this view
    let camera = null;
    let glide = null;       // { anchor, from: { seen, scale }, to: { seen, scale }, start }
    let level = 'zoom';     // of LVM: 0, 1 for the regions, or as the zoom says
    let levelGlide = null;  // { from, along, start }
    let held = null;        // what the wheel or fingers zoom around: { anchor, at, time }
    let mine = null;        // the drawn digit's places at both levels. The second may still be missing
    let newcomers = null;   // how many of the 5,000 digits are placed
    let swaying = true;     // 3D maps turn a little at first, to show their depth
    let swayed = 0;
    let swayStart = null;
    let broken = false;     // the map could not be loaded
    let visible = true;
    let queued = false;
    let resting;            // timer: the map has come to rest

    /* Drawing */

    const program = gl.createProgram();
    [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]].forEach(([type, source]) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    });
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const uniform = Object.fromEntries(['turn', 'target', 'size', 'scale', 'dot', 'ratio', 'opened', 'fade', 'lit', 'onlyWrong', 'flatMap', 'colours']
      .map(key => [key, gl.getUniformLocation(program, key)]));
    const attributes = [['map0', 3, gl.FLOAT], ['map1', 3, gl.FLOAT], ['label', 1, gl.UNSIGNED_BYTE]]
      .map(([key, size, type]) => [key, gl.getAttribLocation(program, key), size, type]);
    attributes.forEach(([, at]) => gl.enableVertexAttribArray(at));
    const bufferSet = () => Object.fromEntries(attributes.map(([key]) => [key, gl.createBuffer()]));
    const old = bufferSet();
    const fresh = bufferSet();
    const fill = (buffer, data) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    };
    fill(old.label, labels);
    gl.uniform3fv(uniform.colours, COLOURS.flat());
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(1, 1, 1, 1);

    const wholeScale = () => Math.min(width / box.size[0], height / box.size[1]) * (dimension === 3 ? 0.8 : 0.94);
    const zoom = () => camera.scale / wholeScale();

    // 0 at level 1, 1 at level 2, and everything between while the dots move
    function opened() {
      if (levels === 1) return 0;
      const wanted = level === 'zoom' ? between(camera.scale) : level;
      return levelGlide ? mix(levelGlide.from, wanted, levelGlide.along) : wanted;
    }

    const between = scale => ease(clamp((scale / wholeScale() - STEP[0]) / (STEP[1] - STEP[0]), 0, 1));

    // The level on the screen, or the one that the map is on its way to
    function levelShown() {
      if (levels === 1) return 0;
      if (!maps || !camera) return Number(level === 1); // still loading: it will start at this level
      return level === 'zoom' ? Math.round(between(glide ? glide.to.scale : camera.scale)) : level;
    }

    // The map must not rest between the levels, where the dots are at places that no fit gave
    function settle() {
      if (!maps || pointers.size || glide || levels === 1 || level !== 'zoom') return;
      const part = between(camera.scale);
      if (part === 0 || part === 1) return;
      const anchor = held ? held.anchor : middleAnchor();
      glideTo(anchor, wholeScale() * STEP[Math.round(part)], seenFrom(placeOfAnchor(anchor)));
    }

    function placeOf(i, now = opened()) {
      const [a, b] = maps;
      return [0, 1, 2].map(axis => mix(a[3 * i + axis], b[3 * i + axis], now));
    }

    // Null while the model of its region is not there yet
    function placeOfMine(now = opened(), guess = false) {
      if (!mine || (now > 0.01 && !mine[1] && !guess)) return null;
      const [a, b] = [mine[0], mine[1] || mine[0]];
      return [0, 1, 2].map(axis => mix(a[axis], b[axis], now));
    }

    // Px to the right, up and towards the viewer, from the middle and before the perspective
    function seenFrom([x, y, z]) {
      const { target, turn, scale } = camera;
      const [dx, dy, dz] = [x - target[0], y - target[1], z - target[2]];
      return [0, 3, 6].map(row => (turn[row] * dx + turn[row + 1] * dy + turn[row + 2] * dz) * scale);
    }

    const perspective = depth => (dimension === 3 ? 1 - depth / (DEPTH * height) : 1);

    // To px on the map, with the depth, and null behind the eye
    function toScreen(place) {
      const [x, y, z] = seenFrom(place);
      const w = perspective(z);
      return w < 0.15 ? null : [x / w + width / 2, height / 2 - y / w, z];
    }

    // The way back: the place that is seen like that
    function placeSeen([x, y, z]) {
      const { target, turn, scale } = camera;
      return target.map((value, axis) => value + (turn[axis] * x + turn[3 + axis] * y + turn[6 + axis] * z) / scale);
    }

    // Moves the camera so that this place is seen like that
    function lookSo(place, seen) {
      const now = placeSeen(seen);
      camera.target = camera.target.map((value, axis) => value + place[axis] - now[axis]);
    }

    function drawDots(buffers, count, { dot, fade = 0, onlyWrong = 0 }) {
      attributes.forEach(([key, at, size, type]) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffers[key]);
        gl.vertexAttribPointer(at, size, type, false, 0, 0);
      });
      gl.uniform1f(uniform.dot, dot);
      gl.uniform1f(uniform.fade, fade);
      gl.uniform1f(uniform.onlyWrong, onlyWrong);
      gl.drawArrays(gl.POINTS, 0, count);
    }

    function draw() {
      if (!maps || !width) return;
      const ratio = dots.width / width;
      const flat = dimension === 2 ? 1 : 0;
      const now = opened();
      gl.viewport(0, 0, dots.width, dots.height);
      gl[flat ? 'disable' : 'enable'](gl.DEPTH_TEST);
      gl[flat ? 'enable' : 'disable'](gl.BLEND);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const [a, b, c, d, e, f, g, h, i] = camera.turn;
      gl.uniformMatrix3fv(uniform.turn, false, [a, d, g, b, e, h, c, f, i]); // WebGL wants columns
      gl.uniform3fv(uniform.target, camera.target);
      gl.uniform2f(uniform.size, width, height);
      gl.uniform1f(uniform.scale, camera.scale);
      gl.uniform1f(uniform.ratio, ratio);
      gl.uniform1f(uniform.opened, now);
      gl.uniform1f(uniform.flatMap, flat);
      gl.uniform1f(uniform.lit, lit ?? -1);
      const dot = clamp(0.085 * Math.sqrt(camera.scale), 1.3, 8);
      if (newcomers === null) {
        drawDots(old, labels.length, { dot });
      } else {
        gl.depthMask(false); // the pale dots of the map hide none of the new ones
        drawDots(old, labels.length, { dot, fade: 0.82 });
        gl.depthMask(true);
        drawDots(fresh, newcomers, { dot: dot * 1.4 });
        drawDots(fresh, newcomers, { dot: dot * 2, onlyWrong: 1 }); // the wrong ones once more, on top
      }

      const context = marks.getContext('2d');
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      if (now > 0) drawBorders(context, now);
      if (mine) drawMine(context, now);
    }

    // What one sees of a rounded region is the outline around its corners
    function drawBorders(context, strength) {
      context.lineWidth = 1.5;
      borders.forEach(corners => {
        const seen = corners.map(toScreen);
        if (seen.includes(null)) return; // the eye is inside or next to it
        const depth = seen.reduce((sum, p) => sum + p[2], 0) / seen.length;
        const far = dimension === 3 ? clamp(0.5 - depth / (1.3 * camera.scale), 0, 1) : 0.35;
        context.strokeStyle = `rgba(60,60,60,${mix(0.75, 0.2, far) * strength})`;
        context.beginPath();
        outline(seen).forEach(([x, y]) => context.lineTo(x, y));
        context.closePath();
        context.stroke();
      });
    }

    // The drawn digit, with lines to the pictures that are most similar to it
    function drawMine(context, now) {
      const place = placeOfMine(now);
      const middle = place && toScreen(place);
      if (!middle) return;
      const near = (drawing?.similar || []).map(i => toScreen(placeOf(i, now)));
      context.lineWidth = 1.5;
      context.strokeStyle = 'rgba(26,26,26,0.8)';
      near.forEach(p => {
        if (!p) return;
        context.beginPath();
        context.moveTo(middle[0], middle[1]);
        context.lineTo(p[0], p[1]);
        context.stroke();
      });
      const small = width < 260; // on phones
      [...near.map(p => [p, small ? 2.5 : 4]), [middle, small ? 5 : 7]].forEach(([p, radius]) => {
        if (!p) return;
        context.beginPath();
        context.arc(p[0], p[1], radius, 0, 7);
        context.fillStyle = 'white';
        context.fill();
        context.lineWidth = (p === middle ? 4 : 2.5) * (small ? 0.7 : 1);
        context.strokeStyle = '#1a1a1a';
        context.stroke();
      });
    }

    function blank() {
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      marks.getContext('2d').clearRect(0, 0, marks.width, marks.height);
    }

    function stopped() {
      maps = null;
      broken = true;
      blank();
      message.textContent = 'The browser stopped this map. Please reload the page.';
    }

    dots.addEventListener('webglcontextlost', () => {
      stopped();
      allowRace();
      showResults();
    });

    function requestDraw() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(now => {
        queued = false;
        if (!maps || !width) return;
        const along = since => (reducedMotion.matches ? 1 : clamp((now - since) / GLIDE, 0, 1));
        let arrived = false;
        if (levelGlide) {
          levelGlide.start ??= now;
          levelGlide.along = ease(along(levelGlide.start));
          if (levelGlide.along === 1) {
            levelGlide = null;
            arrived = true;
          }
        }
        if (glide) {
          glide.start ??= now;
          const t = along(glide.start);
          const { from, to, anchor } = glide;
          camera.scale = from.scale * (to.scale / from.scale) ** ease(t);
          // Tie the movement to the zoom, so that the map grows out of one fixed point
          const portion = Math.abs(to.scale / from.scale - 1) < 1e-3 ? ease(t) : (camera.scale - from.scale) / (to.scale - from.scale);
          lookSo(placeOfAnchor(anchor), from.seen.map((value, axis) => mix(value, to.seen[axis], portion)));
          if (t === 1) {
            glide = null;
            arrived = true;
          }
        }
        if (dimension === 3 && swaying && visible && !reducedMotion.matches) {
          swayStart ??= now;
          const part = Math.min(1, (now - swayStart) / SWAY);
          const angle = 0.45 * Math.sin(2 * Math.PI * part);
          camera.turn = times(sideways(angle - swayed), camera.turn);
          swayed = angle;
          if (part === 1) swaying = false;
          else requestDraw();
        }
        if (level === 0 && !levelGlide && zoom() <= STEP[0]) level = 'zoom'; // both are level 1 here
        if (glide || levelGlide) requestDraw();
        draw();
        if (arrived) showResults();
      });
    }

    function resize() {
      const before = camera && width ? zoom() : 1;
      width = marks.clientWidth;
      height = marks.clientHeight;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      [dots, marks].forEach(canvas => {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
      });
      if (!maps || !width) return;
      if (camera) camera.scale = wholeScale() * before;
      requestDraw();
    }

    /* Camera */

    // An anchor is a dot (its number), the drawn digit ('mine') or nothing (null), and a fixed distance from it
    function placeOfAnchor({ dot, offset }) {
      const base = dot === null ? [0, 0, 0] : dot === 'mine' ? placeOfMine(opened(), true) : placeOf(dot);
      return base.map((value, axis) => value + offset[axis]);
    }

    // What is at these px, held by the drawn digit if that is near, or else by a dot. Dots that are close together may part
    // when the level changes, so it is the one of the nearest 10 that goes where most of them go.
    function anchorAt({ x, y }) {
      const ring = placeOfMine();
      const seen = ring && toScreen(ring);
      if (seen && Math.hypot(seen[0] - x, seen[1] - y) < 40) return heldBy('mine', ring, x, y);
      const now = opened();
      const [a, b] = maps;
      const { target, turn, scale } = camera;
      const place = [0, 0, 0];
      const near = [];
      for (let i = 0; i < labels.length; i++) { // 50,000 dots at every turn of the wheel, so no new arrays here
        for (let axis = 0, at = 3 * i; axis < 3; axis++, at++) place[axis] = mix(a[at], b[at], now) - target[axis];
        const depth = (turn[6] * place[0] + turn[7] * place[1] + turn[8] * place[2]) * scale;
        const w = perspective(depth);
        if (w < 0.15) continue;
        const right = (turn[0] * place[0] + turn[1] * place[1] + turn[2] * place[2]) * scale / w + width / 2 - x;
        const down = height / 2 - (turn[3] * place[0] + turn[4] * place[1] + turn[5] * place[2]) * scale / w - y;
        const distance = Math.sqrt(right * right + down * down) - (dimension === 3 ? depth / scale * 20 : 0); // rather one in front
        if (near.length === NEAR && distance >= near[NEAR - 1][0]) continue;
        near.push([distance, i]);
        near.sort((p, q) => p[0] - q[0]);
        near.length = Math.min(near.length, NEAR);
      }
      if (!near.length) return { dot: null, offset: target }; // all dots are behind the viewer
      const later = near.map(([, i]) => placeOf(i, 1));
      const [, dot] = near[later.indexOf(middleOne(later))];
      return heldBy(dot, placeOf(dot), x, y);
    }

    function heldBy(dot, base, x, y) {
      const [, , depth] = seenFrom(base);
      const w = perspective(depth);
      const there = placeSeen([(x - width / 2) * w, (height / 2 - y) * w, depth]);
      return { dot, offset: there.map((value, axis) => value - base[axis]) };
    }

    const ringAnchor = { dot: 'mine', offset: [0, 0, 0] };
    const middleAnchor = () => anchorAt({ x: width / 2, y: height / 2 });

    function glideTo(anchor, scale, seen) {
      glide = { anchor, from: { seen: seenFrom(placeOfAnchor(anchor)), scale: camera.scale }, to: { seen, scale } };
      requestDraw();
    }

    function whole(now) {
      if (!maps) return;
      if (now || !camera) {
        camera = { target: [...box.middle], scale: wholeScale(), turn: dimension === 3 ? times(upwards(0.25), IDENTITY) : IDENTITY };
        glide = held = null;
        swaying = true;
        swayed = 0;
        swayStart = null;
        requestDraw();
      } else {
        glideTo({ dot: null, offset: box.middle }, wholeScale(), [0, 0, 0]);
      }
    }

    function rest() {
      clearTimeout(resting);
      resting = setTimeout(() => {
        settle();
        showResults();
      }, 300);
    }

    // Drag what is at `a` to `b` (px), and zoom around it
    function move(a, b, factor) {
      rest();
      glide = null;
      if (factor === 1) {
        const now = placeSeen([b.x - a.x, a.y - b.y, 0]);
        camera.target = camera.target.map((value, axis) => 2 * value - now[axis]);
      } else {
        const time = performance.now();
        if (!held || time - held.time > 600 || Math.hypot(a.x - held.at.x, a.y - held.at.y) > 30) held = { anchor: anchorAt(a) };
        Object.assign(held, { at: b, time });
        const [x, y, depth] = seenFrom(placeOfAnchor(held.anchor));
        const w = perspective(depth);
        const nearer = depth * (factor > 1 ? 0.85 : 1); // so that what one zooms in on ends up in the middle of the depth
        const change = perspective(nearer) / w;
        camera.scale = clamp(camera.scale * factor, wholeScale() * 0.7, wholeScale() * MAX_ZOOM);
        lookSo(placeOfAnchor(held.anchor), [(x + (b.x - a.x) * w) * change, (y + (a.y - b.y) * w) * change, nearer]);
      }
      requestDraw();
    }

    function turnBy(x, y) {
      camera.turn = times(times(upwards(y), sideways(x)), camera.turn);
      requestDraw();
    }

    function mineInView() {
      const place = placeOfMine();
      const p = place && toScreen(place);
      return Boolean(p && p[0] > 10 && p[0] < width - 10 && p[1] > 10 && p[1] < height - 10);
    }

    // Around the drawn digit if one sees it, or else around the dot nearest to the middle
    function stepZoom(factor) {
      if (!maps) return;
      swaying = false;
      let scale = clamp((glide ? glide.to.scale : camera.scale) * factor, wholeScale() * 0.7, wholeScale() * MAX_ZOOM);
      if (level === 'zoom' && levels === 2 && between(scale) % 1) scale = wholeScale() * STEP[factor > 1 ? 1 : 0];
      if (factor < 1 && scale < wholeScale() * 1.1) whole();
      else if (factor > 1 && (mineInView() || glide?.anchor.dot === 'mine')) glideTo(ringAnchor, scale, [0, 0, 0]);
      else glideTo(glide && glide.anchor.dot !== null ? glide.anchor : middleAnchor(), scale, [0, 0, 0]);
    }

    function zoomToMine() {
      if (!maps || !mine) return;
      swaying = false;
      glideTo(ringAnchor, wholeScale() * CLOSE, [0, 0, 0]);
    }

    function setLevel(wanted) {
      if (levels === 1 || level === wanted) return;
      if (!maps) { // still loading: it will start at this level
        level = wanted;
        return;
      }
      const from = opened();
      const anchor = mineInView() ? ringAnchor : middleAnchor();
      level = wanted;
      levelGlide = { from, along: 0 };
      if (zoom() > STEP[0]) glideTo(anchor, glide ? glide.to.scale : camera.scale, seenFrom(placeOfAnchor(anchor)));
      requestDraw();
    }

    // The drawn digit moves to its new place, or goes away. `places` are those at both levels
    function setMine(places) {
      if (!maps || !places) {
        mine = null;
        if (glide?.anchor.dot === 'mine') glide = null;
      } else {
        if (!mine) swaying = false;
        mine = places.map(place => place && [...place, 0].slice(0, 3));
        if (zoom() > STEP[0] && !glide && !mineInView() && placeOfMine()) glideTo(ringAnchor, camera.scale, [0, 0, 0]);
      }
      requestDraw();
    }

    function setNewcomers(count) {
      if (count !== null) swaying = false;
      newcomers = count;
      requestDraw();
    }

    // The numbers of the dots nearest to a place, at level 1 (0) or 2 (1)
    function nearestDotsTo([x, y, z = 0], at) {
      const map = maps[at];
      const best = [];
      for (let i = 0; i < labels.length; i++) {
        const distance = (map[3 * i] - x) ** 2 + (map[3 * i + 1] - y) ** 2 + (map[3 * i + 2] - z) ** 2;
        if (best.length === NEAR && distance >= best[NEAR - 1][0]) continue;
        best.push([distance, i]);
        best.sort((p, q) => p[0] - q[0]);
        best.length = Math.min(best.length, NEAR);
      }
      return best.map(([, i]) => i);
    }

    /* Mouse, touch and keys */

    const pointers = new Map();
    let wheelZooms = false;

    const positionOf = e => {
      const edge = marks.getBoundingClientRect();
      return { x: e.clientX - edge.left, y: e.clientY - edge.top };
    };
    const grip = () => {
      const [a, b = a] = pointers.values();
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
    };

    marks.style.touchAction = 'pan-y';
    marks.addEventListener('pointerdown', e => {
      if (e.button || !maps) return;
      swaying = false;
      pointers.set(e.pointerId, positionOf(e));
      if (e.pointerType !== 'touch') {
        marks.setPointerCapture(e.pointerId);
        wheelZooms = true;
      }
    });
    marks.addEventListener('pointermove', e => {
      if (!pointers.has(e.pointerId) || !maps) return;
      const before = grip();
      pointers.set(e.pointerId, positionOf(e));
      const after = grip();
      const one = pointers.size === 1;
      if (one && dimension === 3 && !e.shiftKey) turnBy((after.x - before.x) / 150, (after.y - before.y) / 150);
      else if (!one || e.pointerType !== 'touch') move(before, after, after.spread / before.spread); // one finger scrolls the page
    });
    ['pointerup', 'pointercancel'].forEach(type => marks.addEventListener(type, e => {
      if (pointers.delete(e.pointerId)) rest();
    }));
    marks.addEventListener('wheel', e => {
      if (!maps || (!wheelZooms && !e.ctrlKey && !e.metaKey)) return;
      e.preventDefault();
      swaying = false;
      const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      move(positionOf(e), positionOf(e), Math.exp(-clamp(pixels * 0.006, -0.3, 0.3)));
    }, { passive: false });
    ['touchstart', 'touchmove'].forEach(type => marks.addEventListener(type, e => {
      if (e.touches.length > 1 && e.cancelable) e.preventDefault(); // two fingers belong to the map
    }, { passive: false }));
    marks.addEventListener('focus', () => { wheelZooms = true; });
    marks.addEventListener('blur', () => { wheelZooms = false; });
    marks.addEventListener('keydown', e => {
      if (!maps || e.ctrlKey || e.metaKey || e.altKey) return;
      const step = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (step) {
        const [x, y] = step;
        const middle = { x: width / 2, y: height / 2 };
        if (dimension === 3 && !e.shiftKey) turnBy(x * 0.2, y * 0.2);
        else move(middle, { x: middle.x + x * width / 6, y: middle.y + y * height / 6 }, 1);
      } else if (e.key === '+' || e.key === '=') stepZoom(1.5);
      else if (e.key === '-') stepZoom(1 / 1.5);
      else if (e.key === 'Escape') wheelZooms = false;
      else return;
      swaying = false;
      e.preventDefault();
    });
    part.querySelectorAll('[data-zoom]').forEach(button => button.addEventListener('click', () => stepZoom(Number(button.dataset.zoom))));

    new ResizeObserver(resize).observe(marks);
    new IntersectionObserver(entries => {
      visible = entries[entries.length - 1].isIntersecting;
      if (visible) requestDraw();
    }).observe(part);

    return {
      name, part, whole, zoomToMine, setLevel, setMine, setNewcomers, nearestDotsTo, requestDraw,
      ready: () => Boolean(maps),
      level: levelShown,
      zoomed: () => Boolean(maps && camera) && zoom() > STEP[0],
      failed: () => broken,
      async load() {
        if (gl.isContextLost()) {
          stopped();
          return;
        }
        const wanted = dimension;
        broken = false;
        message.textContent = 'Loading…';
        maps = mine = glide = levelGlide = held = null;
        blank();
        let loaded;
        try {
          loaded = await loadMaps(name);
        } catch (error) {
          console.error(error);
          if (wanted !== dimension) return;
          broken = true;
          message.textContent = 'The map could not be loaded. Choose 2D or 3D to try again.';
          return;
        }
        if (wanted !== dimension || gl.isContextLost()) return; // the visitor has already changed it back
        maps = loaded.maps;
        const guess = guesses[`${name}-${dimension}d`];
        maps.forEach((map, number) => {
          fill(old[`map${number}`], map);
          fill(fresh[`map${number}`], loaded.news[number]);
        });
        fill(fresh.label, truths.map((digit, i) => (guess[i] === digit ? digit : digit + 10)));
        borders = (info.views[`${name}-${dimension}d`].borders || []).map(corners => corners.map(([x, y, z = 0]) => [x, y, z]));
        const low = [Infinity, Infinity, Infinity];
        const high = low.map(value => -value);
        [...maps, Float32Array.from(borders.flat(2))].forEach(map => map.forEach((value, at) => {
          low[at % 3] = Math.min(low[at % 3], value);
          high[at % 3] = Math.max(high[at % 3], value);
        }));
        box = { middle: low.map((value, axis) => (value + high[axis]) / 2), size: low.map((value, axis) => high[axis] - value) };
        message.textContent = '';
        camera = null;
        resize();
        whole(true);
      },
    };
  }

  // The points on the outside, in order (Andrew's monotone chain)
  function outline(points) {
    const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = list => {
      const chain = [];
      list.forEach(p => {
        while (chain.length > 1) {
          const [a, b] = chain.slice(-2);
          if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
          chain.pop();
        }
        chain.push(p);
      });
      return chain.slice(0, -1);
    };
    return [...half(sorted), ...half(sorted.reverse())];
  }

  // The place with the shortest way to all the others
  function middleOne(places) {
    const far = places.map(p => places.reduce((sum, q) => sum + Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), 0));
    return places[far.indexOf(Math.min(...far))];
  }

  /* What both methods need to place a digit */

  let lvm, umap;             // the two views
  const models = new Map();  // LVM's, by number: 0 is level 1, and then the regions. A placer, 'loading' or 'failed'
  let pictures = null;       // UMAP's: { all, search }, 'loading' or 'failed'
  const umapPlacers = {};    // by dimension
  let umapRanAt = -Infinity;
  let umapTimer;
  let waiting = 0;
  let penDown = false;
  let pause = { number: 0, timer: 0 }; // the region model to fetch when the pen rests

  const modelNow = number => (typeof models.get(number) === 'function' ? models.get(number) : null);

  function fetchModel(number) {
    if (models.has(number)) return;
    models.set(number, 'loading');
    fetchBuffer(`model-${String(number).padStart(2, '0')}.bin`).then(buffer => {
      models.set(number, chartPlacer(buffer, info.cells[number]));
    }).catch(error => {
      console.error(error);
      models.set(number, 'failed');
    }).then(place);
  }

  function fetchPictures() {
    if (pictures) return;
    pictures = 'loading';
    const { sheet } = info;
    const urls = Array.from({ length: labels.length / sheet.digits }, (_, i) => `${files}pictures/${String(i).padStart(2, '0')}.png`);
    loadPictures(urls, sheet).then(all => {
      pictures = { all, search: pictureSearch(all, PIXELS) };
    }).catch(error => {
      console.error(error);
      pictures = 'failed';
    }).then(place);
  }

  // Before the first digit, and again at a new stroke or example for what could not be loaded
  function prepare() {
    if (!labels) return;
    models.forEach((model, number) => { if (model === 'failed') models.delete(number); });
    if (pictures === 'failed') pictures = null;
    fetchModel(0);
    fetchPictures();
  }

  // A digit passes through other regions while it is drawn. Their models are not worth fetching
  function fetchRegion(number) {
    if (models.has(number) || !penDown) {
      clearTimeout(pause.timer);
      pause = { number: 0, timer: 0 };
      fetchModel(number);
    } else if (pause.number !== number) {
      clearTimeout(pause.timer);
      pause = { number, timer: setTimeout(fetchModel, 250, number) };
    }
  }

  /* One digit */

  // It is too fast to time just once
  function timed(run) {
    const RUNS = 10;
    const before = performance.now();
    let result;
    for (let i = 0; i < RUNS; i++) result = run();
    return [result, (performance.now() - before) / RUNS];
  }

  // `places` and `took` have one for each level. The second may be missing
  function placeWithLvm(pixels) {
    const first = modelNow(0);
    if (!first) return { failed: models.get(0) === 'failed' };
    const [spot, short] = timed(() => first(pixels));
    const number = spot.region + 1;
    fetchRegion(number);
    const second = modelNow(number);
    if (!second) return { places: [spot.places, null], took: [short], failed: models.get(number) === 'failed' };
    const [inRegion, long] = timed(() => {
      first(pixels);
      return second(pixels);
    });
    return { places: [spot.places, inRegion.places], took: [short, long] };
  }

  // UMAP's own steps need its own units. The page shows its map 1 wide
  async function makeUmapPlacer() {
    const dims = dimension;
    if (umapPlacers[dims]) return;
    umapPlacers[dims] = 'loading';
    const { span } = info.views[`umap-${dims}d`].maps[0];
    const packed = new Uint16Array(await fetchBuffer(`umap-${dims}d.bin`));
    const run = umapPlacer(pictures.search, Float32Array.from(packed, value => value / 65535 * info.umap.span[`${dims}d`]), dims, info.umap);
    const { low } = info.views[`umap-${dims}d`].maps[0];
    const some = pictures.all.slice(0, PIXELS).map(Number);
    for (let i = 0; i < 3; i++) run(some); // the first runs are slower, which would not be fair
    umapPlacers[dims] = pixels => {
      const { place: own, near } = run(pixels);
      return { place: own.map((value, axis) => low[axis] + value / info.umap.span[`${dims}d`] * span), near };
    };
    place();
  }

  function placeWithUmap(pixels) {
    if (!pictures?.all) return { failed: pictures === 'failed' };
    const run = umapPlacers[dimension];
    if (typeof run !== 'function') {
      makeUmapPlacer().catch(error => {
        console.error(error);
        delete umapPlacers[dimension];
      });
      return {};
    }
    const before = performance.now();
    const { place: spot, near } = run(pixels);
    umapRanAt = performance.now();
    return { places: [spot, spot], near, took: [umapRanAt - before] };
  }

  // Places the drawing with both methods, as far as their data is there
  function place() {
    if (!drawing) return;
    drawing.lvm = placeWithLvm(drawing.pixels);
    clearTimeout(umapTimer);
    const wait = umapRanAt + PAUSE - performance.now();
    if (penDown && drawing.umap?.places && wait > 0) {
      umapTimer = setTimeout(place, wait);
    } else {
      drawing.umap = placeWithUmap(drawing.pixels);
      if (drawing.umap.near) Object.assign(drawing, { similar: drawing.umap.near.slice(0, NEAR), similarTo: drawing.pixels });
      else if (drawing.similarTo !== drawing.pixels) drawing.similar = null; // those of an earlier stroke
    }
    showDrawing();
  }

  const milliseconds = time => (time < 0.1 ? 'less than 0.1 ms' : `${time < 1 ? time.toFixed(1) : Math.round(time)} ms`);
  const thousands = number => number.toLocaleString('en-GB');

  function show(view, answer, note, time = '', share = 0) {
    write(view.part.querySelector('.view-answer'), answer);
    write(view.part.querySelector('.view-note'), note);
    write(view.part.querySelector('.view-time'), time);
    view.part.querySelector('.view-time-bar').style.width = `${100 * share}%`;
  }

  // For the level on the screen, and undefined before there is an answer
  const tookBy = view => drawing?.[view.name]?.took?.[view.level()];

  // The lines below the maps
  function showResults() {
    $$('[data-level]').forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.level) === lvm.level())));
    if (race) return; // runRace() writes them
    if (!drawing) {
      show(lvm, '', lvm.level() ? 'Level 2: 14 regions, and each is a fit of its own.' : 'Level 1: the whole map. Zoom in, and the regions open.');
      show(umap, '', 'Zooming in only enlarges the map.');
      return;
    }
    const { truth, similar } = drawing;
    const tooks = [lvm, umap].map(tookBy);
    const longest = tooks.includes(undefined) ? 0 : Math.max(...tooks);
    [lvm, umap].forEach((view, number) => {
      const { places, failed } = drawing[view.name] || {};
      const level = view.level();
      const took = tooks[number];
      const spot = places?.[level];
      if (!view.ready()) { // its map says what is going on
        show(view, '', '');
        return;
      }
      if (!spot) {
        const { error, loading } = view.part.dataset;
        show(view, '…', failed ? error : loading);
        return;
      }
      const near = view.nearestDotsTo(view === lvm ? spot[dimension] : spot, level);
      const { digit, votes } = mostCommon(near, labels);
      const verdict = truth === undefined ? '' : digit === truth ? ' Right.' : ` Wrong, it is a ${truth}.`;
      const found = similar ? ` ${near.filter(i => similar.includes(i)).length} of the ${NEAR} most similar pictures are among them.` : '';
      show(view, String(digit), `${votes} of the ${NEAR} nearest dots${view === umap ? '' : ` at level ${level + 1}`} are ${digit}s.${verdict}${found}`,
        milliseconds(took), longest ? took / longest : 0);
    });
  }

  function showDrawing() {
    const at = drawing?.lvm?.places;
    lvm.setMine(at ? at.map(places => places && places[dimension]) : null);
    umap.setMine(drawing?.umap?.places || null);
    $('[data-do="closer"]').disabled = !at;
    showSimilar();
    showResults();
  }

  function showSimilar() {
    const canvas = $('.duo-similar canvas');
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!drawing?.similar) return;
    const { size } = info.sheet;
    drawing.similar.forEach((number, at) => {
      const image = new ImageData(size, size);
      for (let i = 0; i < PIXELS; i++) image.data.set([26, 26, 26, pictures.all[number * PIXELS + i] / PICTURE_LEVELS * 255], 4 * i);
      context.putImageData(image, at % 5 * (size + 4), Math.floor(at / 5) * (size + 4));
    });
  }

  /* For screen readers, once things have come to rest */

  let sayTimer;
  const say = text => write($('.duo-spoken'), text);

  function sayLater() {
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => {
      if (!drawing) return;
      const line = (view, key) => view.part.querySelector(`.view-${key}`).textContent;
      if ([lvm, umap].some(view => !view.failed() && tookBy(view) === undefined && !drawing[view.name]?.failed)) sayLater();
      else say([lvm, umap].map(view => `${view.name.toUpperCase()}: ${view.failed() ? line(view, 'message') : `${line(view, 'answer')}. ${line(view, 'note')}`.replace('…. ', '')}`).join(' '));
    }, 600);
  }

  /* The pad */

  let pad;
  let asked = 0; // examples asked for. Clear takes the last one back

  function clear() {
    asked++;
    pad.clear();
    drawing = null;
    stopRace();
    clearTimeout(umapTimer);
    clearTimeout(sayTimer);
    say('');
    showDrawing();
  }

  function setUpPad() {
    pad = digitBox($('.demo-pad-canvas'), $('.demo-pad-seen'), {
      start() {
        penDown = true;
        prepare();
        if (race || drawing?.truth !== undefined) clear(); // an example, not the visitor's own strokes
      },
      draw(pixels) {
        drawing = { ...drawing, pixels };
        if (waiting) return;
        waiting = setTimeout(() => {
          waiting = 0;
          place();
        }, 60);
      },
      end() {
        penDown = false;
        openRegions();
        place();
        sayLater();
      },
    });
    $('[data-do="clear"]').addEventListener('click', clear);

    let next = 0;
    $('[data-do="example"]').addEventListener('click', async () => {
      const before = drawing;
      const mine = ++asked;
      prepare();
      let examples;
      try {
        examples = new Uint8Array(await fetchBuffer('examples.bin'));
      } catch (error) {
        console.error(error);
        if (drawing === before) {
          const words = 'The example could not be loaded. Press Try one again.';
          show(lvm, '', words);
          say(words);
        }
        return;
      }
      if (asked !== mine || drawing !== before || penDown) return; // the visitor has drawn something in the meantime
      const count = examples.length / (PIXELS + 1);
      const pixels = Float32Array.from(examples.subarray(next * PIXELS, (next + 1) * PIXELS), value => value / 255);
      clear();
      pad.show(pixels);
      drawing = { pixels, truth: examples[count * PIXELS + next] };
      next = (next + 1) % count;
      openRegions();
      place();
      sayLater();
    });

    // What a digit needs is several MB, so it is fetched when the visitor gets to the pad
    ['pointerenter', 'focusin'].forEach(type => $('.duo-pad').addEventListener(type, prepare, { once: true }));
  }

  /* LVM's levels, and the 5,000 digits */

  let chosen = false; // the visitor has chosen a level

  // 0 is level 1, until a new zoom from the whole map. 1 is level 2, the regions
  function showLevel(level) {
    lvm.setLevel(level || (lvm.zoomed() ? 0 : 'zoom'));
    showResults();
  }

  // With the first digit, because that is where LVM has its best answer
  function openRegions() {
    if (drawing && !chosen) showLevel(1);
  }

  function allowRace() {
    $('[data-do="race"]').disabled = !lvm.ready() || !umap.ready();
  }

  function startRace() {
    if (!lvm.ready() || !umap.ready()) return;
    clear();
    showLevel(1); // that is where LVM has its answer
    [lvm, umap].forEach(view => {
      view.whole();
      view.setNewcomers(0);
    });
    $('.duo-sides').scrollIntoView({ block: 'nearest', behavior: reducedMotion.matches ? 'auto' : 'smooth' });
    race = { start: null, done: false };
    requestAnimationFrame(runRace);
  }

  function stopRace() {
    if (!race) return;
    race = null;
    [lvm, umap].forEach(view => view.setNewcomers(null));
  }

  function runRace(now) {
    if (!race || race.done) return;
    race.start ??= now;
    const needs = info.measured[`${dimension}d`].place;
    const longest = Math.max(...needs);
    const time = reducedMotion.matches ? longest : (now - race.start) / 1000 / SLOWER; // seconds
    [lvm, umap].forEach((view, number) => {
      const placed = Math.min(info.unseen, Math.floor(time / needs[number] * info.unseen));
      const guess = guesses[`${view.name}-${dimension}d`];
      let wrong = 0;
      for (let i = 0; i < placed; i++) wrong += guess[i] !== truths[i];
      const took = Math.min(time, needs[number]);
      view.setNewcomers(placed);
      show(view, thousands(placed), `placed${view === lvm ? ' at level 2' : ''}, ${thousands(wrong)} of them wrong.`, `${took.toFixed(3)} s`, took / longest);
    });
    race.done = time >= longest;
    if (!race.done) requestAnimationFrame(runRace);
    else say([lvm, umap].map(view => `${view.name.toUpperCase()}: ${['answer', 'note'].map(key => view.part.querySelector(`.view-${key}`).textContent).join(' ')} ${view.part.querySelector('.view-time').textContent}.`).join(' '));
  }

  /* Start */

  async function setDimension(wanted) {
    stopRace();
    dimension = wanted;
    page.dataset.dimension = wanted;
    $$('[data-dims]').forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.dims) === wanted)));
    if (drawing) drawing.umap = null; // LVM has placed it in both
    $('[data-do="race"]').disabled = true;
    await Promise.all([lvm, umap].map(view => view.load()));
    if (dimension !== wanted) return;
    allowRace();
    if (drawing) place();
    else showResults();
  }

  async function start() {
    $$('.view-message').forEach(message => { message.textContent = 'Loading…'; });
    const [text, bytes] = await Promise.all(['demo.json', 'labels.bin'].map(fetchBuffer));
    info = JSON.parse(new TextDecoder().decode(text));
    const all = new Uint8Array(bytes);
    const { unseen } = info;
    const count = all.length - 5 * unseen;
    const news = number => all.slice(count + number * unseen, count + (number + 1) * unseen);
    labels = all.slice(0, count);
    truths = news(0);
    guesses = { 'lvm-2d': news(1), 'umap-2d': news(2), 'lvm-3d': news(3), 'umap-3d': news(4) };
    $$('.demo-swatch').forEach((swatch, digit) => { swatch.style.background = DIGIT_COLOURS[digit]; });
    [lvm, umap] = $$('.view').map(createView);
    setUpPad();
    await setDimension(2);

    $$('[data-dims]').forEach(button => button.addEventListener('click', () => {
      const wanted = Number(button.dataset.dims);
      if (dimension !== wanted || !lvm.ready() || !umap.ready()) setDimension(wanted);
    }));
    $('[data-do="whole"]').addEventListener('click', () => [lvm, umap].forEach(view => view.whole()));
    $('[data-do="closer"]').addEventListener('click', () => [lvm, umap].forEach(view => view.zoomToMine()));
    $$('[data-level]').forEach(button => button.addEventListener('click', () => {
      const level = Number(button.dataset.level);
      chosen = true;
      if (level === 0) stopRace(); // its right and wrong are those of level 2
      showLevel(level);
    }));
    $('[data-do="race"]').addEventListener('click', startRace);
    $$('[data-digit]').forEach(button => button.addEventListener('click', () => {
      const digit = Number(button.dataset.digit);
      lit = lit === digit ? null : digit;
      $$('[data-digit]').forEach(other => other.setAttribute('aria-pressed', String(Number(other.dataset.digit) === lit && lit !== null)));
      [lvm, umap].forEach(view => view.requestDraw());
    }));
    $$('button:not([data-do="closer"]):not([data-do="race"])').forEach(button => { button.disabled = false; });
  }

  start().catch(error => {
    console.error(error);
    $$('.view-message').forEach(message => { message.textContent = error.text || 'The maps could not be shown. Please reload the page to try again.'; });
  });
})();
