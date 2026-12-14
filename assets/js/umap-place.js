// Places a new point in a map made with UMAP, to compare with lvm-charts.js.
//
// These are the steps of the transform in umap-learn (McInnes, Healy and Melville, 2018): compare the point with all the
// fitted ones, start at the weighted mean of its nearest neighbours' places, and then adjust the place by
// stochastic gradient descent while the map itself stays still. All distances are computed,
// as in NVIDIA's version. umap-learn uses a search index instead when the map is large.
//
//   const place = umapPlacer(pictureSearch(pictures, 784), map, 2, spec); // pictures.js. The map is x, y, x, y, ... in UMAP's own units
//   const { place: [x, y], near } = place(picture); // pixels from 0 to 1. `near` are the neighbours, the most similar first
function umapPlacer(search, map, dimension, { neighbours, a, b }) {
  const count = map.length / dimension;

  // How strongly the point belongs with each neighbour. The width is such that all but the nearest sum up to
  // log2(neighbours). For a new point, UMAP does not subtract the nearest distance first, as it does in the fit.
  function strengths(distances) {
    const target = Math.log2(neighbours);
    let [low, high, width] = [0, Infinity, 1];
    for (let step = 0; step < 64; step++) {
      const sum = distances.reduce((total, distance, rank) => total + (rank ? Math.exp(-distance / width) : 0), 0);
      if (Math.abs(sum - target) < 1e-5) break;
      if (sum > target) high = width; else low = width;
      width = high === Infinity ? width * 2 : (low + high) / 2;
    }
    return distances.map(distance => Math.exp(-distance / width));
  }

  return picture => {
    const { near, distances } = search(picture, neighbours);
    const weights = strengths(distances);
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    const place = new Array(dimension).fill(0);
    near.forEach((i, rank) => {
      for (let axis = 0; axis < dimension; axis++) place[axis] += weights[rank] / total * map[dimension * i + axis];
    });

    let seed = 1; // the same drawing always gets the same place
    const random = () => {
      seed = Math.imul(seed, 48271) % 2147483647;
      if (seed < 0) seed += 2147483647;
      return seed / 2147483647;
    };
    const limit = value => Math.max(-4, Math.min(4, value));
    const gap = new Array(dimension).fill(0);
    // The way from another dot to the point. Returns its length squared
    const gapTo = other => {
      let square = 0;
      for (let axis = 0; axis < dimension; axis++) {
        gap[axis] = place[axis] - map[dimension * other + axis];
        square += gap[axis] * gap[axis];
      }
      return square;
    };
    const step = (rate, force) => {
      for (let axis = 0; axis < dimension; axis++) place[axis] += rate * limit(force * gap[axis]);
    };
    const EPOCHS = 100;
    const REPELLERS = 5; // per pull from a neighbour
    const turns = weights.map(() => 0);
    for (let epoch = 0; epoch < EPOCHS; epoch++) {
      const rate = 0.25 * (1 - epoch / EPOCHS);
      for (let rank = 0; rank < near.length; rank++) {
        turns[rank] += weights[rank] / weights[0]; // the nearest pulls every time, the others less often
        if (turns[rank] < 1) continue;
        turns[rank] -= 1;
        let square = gapTo(near[rank]);
        if (square > 0) step(rate, -2 * a * b * square ** (b - 1) / (a * square ** b + 1));
        for (let k = 0; k < REPELLERS; k++) {
          square = gapTo(Math.floor(random() * count));
          step(rate, 2 * b / ((0.001 + square) * (a * square ** b + 1)));
        }
      }
    }
    return { place, near };
  };
}
