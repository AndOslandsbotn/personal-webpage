// Places a new digit in an LVM map, with LVM's local chart: the last step of the method.
//
// The digit goes to its nearest cell, and then from that cell's own place along three directions. Those directions and numbers
// come from the fit. Nothing is fitted here. One file serves the 2D and the 3D map. tools/export_embedding_demo.py writes
// and describes it.
//
//   const place = chartPlacer(buffer, cells);
//   const { region, places } = place(picture); // pixels from 0 to 1
//   places[2]; // [x, y]
//   places[3]; // [x, y, z]
function chartPlacer(buffer, cells) {
  const PIXELS = 784;
  const NUMBERS = 20; // per cell
  const regions = new Uint8Array(buffer, 0, cells);
  let at = Math.ceil(cells / 4) * 4;
  const numbers = new Float32Array(buffer, at, NUMBERS * cells);
  at += 4 * NUMBERS * cells;
  const centres = new Uint8Array(buffer, at, PIXELS * cells);
  const directions = new Int8Array(buffer, at + PIXELS * cells, 3 * PIXELS * cells);

  return picture => {
    let cell = 0;
    let shortest = Infinity;
    for (let i = 0; i < cells; i++) {
      let sum = 0;
      for (let pixel = 0, start = i * PIXELS; pixel < PIXELS; pixel++) {
        const difference = picture[pixel] - centres[start + pixel] / 255;
        sum += difference * difference;
      }
      if (sum < shortest) [cell, shortest] = [i, sum];
    }

    const along = [0, 1, 2].map(direction => {
      const start = (3 * cell + direction) * PIXELS;
      let sum = 0;
      for (let pixel = 0; pixel < PIXELS; pixel++) sum += picture[pixel] * directions[start + pixel];
      return sum;
    });
    // For each map: where the directions start, and then how far each of them leads along each axis
    const put = (first, axes) => Array.from({ length: axes }, (_, axis) => along.reduce(
      (sum, value, direction) => sum + value * numbers[first + axes + direction * axes + axis], numbers[first + axis]));
    return { region: regions[cell], places: { 2: put(NUMBERS * cell, 2), 3: put(NUMBERS * cell + 8, 3) } };
  };
}
