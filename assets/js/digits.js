// Parts of the embedding demo: the colours of the digits, and a box to draw one in.

const DIGIT_COLOURS = ['#56b4e9', '#009e73', '#cc79a7', '#0059b2', '#8c6d31',
  '#e8590c', '#7b3fa0', '#c9a800', '#8b1a3a', '#17a2a2'];

// The strokes are kept as lines, from 0 to 1 across the box, and turned into a picture like those in the data:
// 28 x 28 pixels, the digit 20 pixels large, with its mass in the middle. `seen` shows that picture.
// Calls start(), draw(pixels from 0 to 1) and end().
function digitBox(canvas, seen, { start, draw, end }) {
  const SIZE = 28;   // pixels across a picture
  const DIGIT = 20;  // pixels across the digit in it
  const PEN = 2.6;   // width of the pen in pixels, about that of the digits in the data
  const FINE = 8;    // steps per pixel while drawing the picture, for soft edges

  const fine = document.createElement('canvas');
  fine.width = fine.height = SIZE * FINE;
  let strokes = [];
  let pen = null;    // the finger or mouse button that draws

  function drawStrokes(context, toX, toY, width) {
    context.lineWidth = width;
    context.lineCap = context.lineJoin = 'round';
    strokes.forEach(stroke => {
      context.beginPath();
      stroke.forEach(([x, y]) => context.lineTo(toX(x), toY(y)));
      context.stroke();
    });
  }

  // Null when there is too little to be a digit
  function pictureOfStrokes() {
    const xs = strokes.flat().map(([x]) => x);
    const ys = strokes.flat().map(([, y]) => y);
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const large = Math.max(right - left, bottom - top);
    if (!(large > 0.12)) return null;

    const scale = (DIGIT - PEN) * FINE / large;
    const context = fine.getContext('2d', { willReadFrequently: true });
    const render = (middleX, middleY) => {
      context.clearRect(0, 0, fine.width, fine.height);
      drawStrokes(context, x => (x - middleX) * scale + fine.width / 2, y => (y - middleY) * scale + fine.width / 2, PEN * FINE);
      const ink = context.getImageData(0, 0, fine.width, fine.height).data;
      const pixels = new Float32Array(SIZE * SIZE);
      for (let i = 0; i < fine.width * fine.height; i++) {
        pixels[Math.floor(i / fine.width / FINE) * SIZE + Math.floor(i % fine.width / FINE)] += ink[4 * i + 3] / 255 / FINE ** 2;
      }
      return pixels;
    };
    const pixels = render((left + right) / 2, (top + bottom) / 2);
    let [sum, sumX, sumY] = [0, 0, 0];
    pixels.forEach((value, i) => {
      sum += value;
      sumX += value * (i % SIZE + 0.5);
      sumY += value * (Math.floor(i / SIZE) + 0.5);
    });
    const shift = middle => (middle - SIZE / 2) * FINE / scale;
    return render((left + right) / 2 + shift(sumX / sum), (top + bottom) / 2 + shift(sumY / sum));
  }

  function showPixels(target, pixels) {
    const context = target.getContext('2d');
    const image = new ImageData(SIZE, SIZE);
    pixels.forEach((value, i) => image.data.set([26, 26, 26, value * 255], 4 * i));
    const small = document.createElement('canvas');
    small.width = small.height = SIZE;
    small.getContext('2d').putImageData(image, 0, 0);
    context.clearRect(0, 0, target.width, target.height);
    context.imageSmoothingEnabled = false;
    context.drawImage(small, 0, 0, target.width, target.height);
  }

  function repeat() {
    const pixels = strokes.length ? pictureOfStrokes() : null;
    if (!pixels) return;
    showPixels(seen, pixels);
    draw(pixels);
  }

  function add(e) {
    const box = canvas.getBoundingClientRect();
    strokes[strokes.length - 1].push([(e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height]);
    const context = canvas.getContext('2d');
    const size = canvas.width;
    context.clearRect(0, 0, size, size);
    context.strokeStyle = '#1a1a1a';
    drawStrokes(context, x => x * size, y => y * size, size / 14);
    repeat();
  }

  canvas.addEventListener('pointerdown', e => {
    if (e.button || pen !== null) return;
    e.preventDefault();
    start();
    pen = e.pointerId;
    canvas.setPointerCapture(pen);
    strokes.push([]);
    add(e);
  });
  canvas.addEventListener('pointermove', e => { if (e.pointerId === pen) add(e); });
  ['pointerup', 'pointercancel'].forEach(type => canvas.addEventListener(type, e => {
    if (e.pointerId !== pen) return;
    pen = null;
    const [[x, y], ...rest] = strokes[strokes.length - 1];
    if (rest.every(point => point[0] === x && point[1] === y)) strokes.pop(); // a tap leaves no ink, so it must not count
    end();
  }));

  return {
    clear() {
      strokes = [];
      pen = null;
      [canvas, seen].forEach(target => target.getContext('2d').clearRect(0, 0, target.width, target.height));
    },
    show(pixels) { // a ready-made digit
      [canvas, seen].forEach(target => showPixels(target, pixels));
    },
  };
}

// The digit that most of these dots show, and how many do
function mostCommon(dots, labels) {
  const counts = new Array(10).fill(0);
  dots.forEach(i => { counts[labels[i]]++; });
  const votes = Math.max(...counts);
  return { digit: counts.indexOf(votes), votes };
}
