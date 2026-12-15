// The turning 3D pictures on the project cards (layouts/partials/project-cards.html).
//
// data-dots is a file from tools/export_turning_map.py or tools/export_turning_clamp.py: for each dot x, y and z from 0 to
// 65535 (16 bit), with one scale for all three, and then for each dot its digit (8 bit). With data-ramp, a list of colours, the
// last value is instead a place on that ramp, from 0 to 255. data-across is how many dots fit side by side. It is fetched when the card is almost in view. Until then, and if
// anything fails, the still picture below the canvas is there. It is the first moment of the turn.
document.querySelectorAll('canvas[data-dots]').forEach(canvas => {
  const TURN = 30000; // ms for one round
  const DEPTH = 5;    // distance from the eye to the middle, in half widths of the map
  const ramp = canvas.dataset.ramp?.split(' ');
  const COLOURS = ramp || DIGIT_COLOURS;
  const TILT = ramp ? 0.15 : 0.25; // seen a little from above
  const ACROSS = Number(canvas.dataset.across) || 190;
  const button = canvas.parentElement.querySelector('.project-pause');
  const gl = canvas.getContext('webgl', { antialias: false });
  if (!gl) return;

  let count = 0;
  let reach = [1, 1];  // of 99% of the dots: from the axis, and up and down
  let angle = 0;
  let last = null;     // time of the last picture
  let turning = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let visible = false;
  let queued = false;
  let uniform;

  const VERTEX = `
    attribute vec3 place;
    attribute float tone;
    uniform vec2 scale; // of the screen's x and y, per unit
    uniform float angle, dot;
    uniform vec3 colours[${COLOURS.length}];
    varying vec3 colour;
    void main() {
      float x = cos(angle) * place.x + sin(angle) * place.z;
      float depth = cos(angle) * place.z - sin(angle) * place.x;
      float y = cos(${TILT}) * place.y - sin(${TILT}) * depth;
      float z = sin(${TILT}) * place.y + cos(${TILT}) * depth;
      float w = 1.0 - z / ${DEPTH.toFixed(1)};
      gl_Position = vec4(vec2(x, y) * scale, -z / 3.0 * w, w);
      gl_PointSize = dot / w;
      float at = tone * ${(ramp ? (ramp.length - 1) / 255 : 1).toFixed(6)} + 0.0001;
      vec3 own = mix(colours[int(at)], colours[int(min(at + 1.0, ${COLOURS.length - 1}.0))], fract(at));
      colour = mix(own, vec3(1.0), 0.6 * clamp(${ramp ? '0.1' : '0.5'} - 0.6 * z, 0.0, 1.0)); // paler at the back
    }`;
  const FRAGMENT = `
    precision mediump float;
    varying vec3 colour;
    void main() {
      if (length(gl_PointCoord - 0.5) > 0.5) discard;
      gl_FragColor = vec4(colour, 1.0);
    }`;

  function prepare(buffer) {
    count = buffer.byteLength / 7;
    const packed = new Uint16Array(buffer, 0, 3 * count);
    const low = [65535, 65535, 65535];
    const high = [0, 0, 0];
    packed.forEach((value, i) => {
      low[i % 3] = Math.min(low[i % 3], value);
      high[i % 3] = Math.max(high[i % 3], value);
    });
    const places = Float32Array.from(packed, (value, i) => (2 * value - low[i % 3] - high[i % 3]) / 65535);
    const most = size => Float32Array.from({ length: count }, (_, i) => size(...places.subarray(3 * i, 3 * i + 3))).sort()[Math.floor(0.99 * count)];
    reach = [most((x, y, z) => Math.hypot(x, z)), most((x, y) => Math.abs(y))];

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
    uniform = Object.fromEntries(['scale', 'angle', 'dot', 'colours'].map(key => [key, gl.getUniformLocation(program, key)]));
    [['place', 3, gl.FLOAT, places], ['tone', 1, gl.UNSIGNED_BYTE, new Uint8Array(buffer, 6 * count)]].forEach(([name, size, type, data]) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const at = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, type, false, 0, 0);
    });
    gl.uniform3fv(uniform.colours, COLOURS.flatMap(colour => [1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16) / 255)));
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(1, 1, 1, 1);
  }

  function draw(now) {
    queued = false;
    if (!count || gl.isContextLost()) return;
    if (turning) {
      if (last !== null) angle = (angle + (now - last) / TURN * 2 * Math.PI) % (2 * Math.PI);
      last = now;
    }
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const [width, height] = [canvas.clientWidth, canvas.clientHeight].map(size => Math.round(size * ratio));
    if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // As large as fits at every angle
    const nearer = ramp ? 1 / (1 - reach[0] / DEPTH) : 1; // the near end looks larger; a map has few dots there
    const unit = 0.9 * Math.min(width / reach[0], height / nearer / (reach[1] + reach[0] * Math.sin(TILT))) / 2;
    gl.uniform2f(uniform.scale, 2 * unit / width, 2 * unit / height);
    gl.uniform1f(uniform.angle, angle);
    gl.uniform1f(uniform.dot, width / ACROSS);
    gl.drawArrays(gl.POINTS, 0, count);
    canvas.classList.add('is-ready');
    if (turning && visible) requestDraw();
  }

  function requestDraw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(draw);
  }

  function showButton() {
    button.hidden = false;
    button.classList.toggle('is-paused', !turning);
    button.setAttribute('aria-label', turning ? 'Pause the turning picture' : 'Turn the picture');
  }

  button.addEventListener('click', () => {
    turning = !turning;
    last = null;
    showButton();
    requestDraw();
  });

  canvas.addEventListener('webglcontextlost', () => {
    canvas.classList.remove('is-ready'); // the still picture is below it
    button.hidden = true;
  });

  new ResizeObserver(() => { if (count) requestDraw(); }).observe(canvas);

  new IntersectionObserver(entries => {
    visible = entries[entries.length - 1].isIntersecting;
    last = null;
    if (visible && count) requestDraw();
  }).observe(canvas);

  const near = new IntersectionObserver(async entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    near.disconnect();
    try {
      const response = await fetch(canvas.dataset.dots);
      if (!response.ok) throw new Error(`${canvas.dataset.dots}: ${response.status}`);
      prepare(await response.arrayBuffer());
      showButton();
      requestDraw();
    } catch (error) {
      console.error(error);
    }
  }, { rootMargin: '300px' });
  near.observe(canvas);
});
