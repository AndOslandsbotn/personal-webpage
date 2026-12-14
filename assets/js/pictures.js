// The digit pictures of the demo, and which of them are most like a new one.
//
//   const pictures = await loadPictures(urls, sheet);
//   const search = pictureSearch(pictures, sheet.size ** 2);
//   const { near, distances } = search(picture, 10); // pixels from 0 to 1. Their numbers, the most similar first

const PICTURE_LEVELS = 3; // the pictures have 4 shades: 0 to 3

// The sheets that the page also shows its digits from, as one long list of shades
async function loadPictures(urls, { digits, columns, size }) {
  const pictures = new Uint8Array(urls.length * digits * size * size);
  const canvas = document.createElement('canvas');
  canvas.width = columns * size;
  canvas.height = Math.ceil(digits / columns) * size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  // Downloaded together, but unpacked one by one, to save memory
  const sheets = urls.map(url => {
    const sheet = new Image();
    const loaded = new Promise((resolve, reject) => {
      sheet.onload = () => resolve(sheet);
      sheet.onerror = () => reject(new Error(`${url} could not be loaded`));
    });
    loaded.catch(() => {}); // reported below, when its turn comes
    sheet.src = url;
    return loaded;
  });
  for (let number = 0; number < sheets.length; number++) {
    context.drawImage(await sheets[number], 0, 0);
    sheets[number] = null;
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < digits; i++) {
      const left = i % columns * size;
      const top = Math.floor(i / columns) * size;
      const start = (number * digits + i) * size * size;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const red = data[4 * ((top + y) * canvas.width + left + x)];
          pictures[start + y * size + x] = Math.round((255 - red) / 255 * PICTURE_LEVELS);
        }
      }
    }
  }
  return pictures;
}

// Compares with every picture
function pictureSearch(pictures, pixels) {
  const count = pictures.length / pixels;
  const norms = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    let sum = 0;
    for (let at = i * pixels; at < (i + 1) * pixels; at++) sum += pictures[at] * pictures[at];
    norms[i] = sum / PICTURE_LEVELS ** 2;
  }

  // Squared distances, from |x|^2 + |p|^2 - 2 x.p, so that empty pixels cost nothing
  return (picture, wanted) => {
    const ink = [];
    let norm = 0;
    picture.forEach((value, at) => {
      if (!value) return;
      ink.push(at);
      norm += value * value;
    });
    const places = Int32Array.from(ink);
    const values = Float32Array.from(ink, at => 2 * picture[at] / PICTURE_LEVELS);
    const near = [];      // the nearest so far, in order
    const distances = [];
    for (let i = 0; i < count; i++) {
      const start = i * pixels;
      let product = 0;
      for (let k = 0; k < places.length; k++) product += values[k] * pictures[start + places[k]];
      const distance = norm + norms[i] - product;
      if (near.length === wanted && distance >= distances[wanted - 1]) continue;
      let rank = Math.min(near.length, wanted - 1);
      for (; rank > 0 && distances[rank - 1] > distance; rank--) {
        near[rank] = near[rank - 1];
        distances[rank] = distances[rank - 1];
      }
      near[rank] = i;
      distances[rank] = distance;
    }
    return { near, distances: distances.map(distance => Math.sqrt(Math.max(0, distance))) };
  };
}
