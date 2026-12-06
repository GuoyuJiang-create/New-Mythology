function seeded(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function makeTexture() {
  const size = 376;
  const tile = document.createElement('canvas');
  tile.width = tile.height = size;
  const ctx = tile.getContext('2d');
  const grains = ctx.createImageData(size, size);
  const random = seeded(3510);
  const cloud = count => Array.from({ length: count * count }, () => random() - .5);
  const broad = cloud(8);
  const fine = cloud(24);
  function uneven(grid, count, x, y) {
    const u = x * count / size;
    const v = y * count / size;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const smooth = value => value * value * (3 - 2 * value);
    const a = smooth(u - i);
    const b = smooth(v - j);
    const mix = (p, q, t) => p * (1 - t) + q * t;
    const sample = (col, row) => grid[(row % count) * count + col % count];
    return mix(mix(sample(i, j), sample(i + 1, j), a), mix(sample(i, j + 1), sample(i + 1, j + 1), a), b);
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = 4 * (y * size + x);
      const tone = 12 + (random() + random() - 1) * 9 + uneven(broad, 8, x, y) * 7 + uneven(fine, 24, x, y) * 3.5;
      grains.data[i] = grains.data[i + 1] = grains.data[i + 2] = tone;
      grains.data[i + 3] = 255;
    }
  }
  ctx.putImageData(grains, 0, 0);
  for (let i = 0; i < 4100; i++) {
    const x = random() * size;
    const y = random() * size;
    const d = (random() - .52) * .6;
    const length = 1 + random() ** 3 * 10;
    ctx.strokeStyle = `rgba(190,188,182,${.012 + random() ** 3 * .07})`;
    ctx.lineWidth = .3 + random() * .42;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + length * .4, y + d * length + random(), x + length, y + d * length);
    ctx.stroke();
  }
  return tile;
}

export function mountChartPaper(canvas) {
  const ctx = canvas.getContext('2d');
  const tile = makeTexture();
  function draw() {
    const {width, height} = canvas.getBoundingClientRect();
    const pixelRatio = Math.min(devicePixelRatio || 1, 1.8);
    canvas.width = Math.max(1, Math.round(width * pixelRatio));
    canvas.height = Math.max(1, Math.round(height * pixelRatio));
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    const random = seeded(861504);
    const margin = Math.max(4, Math.min(10, width * .012));
    const edges = [width, height, width, height].map((length, side) => {
      const steps = Math.ceil(length / .85);
      return Array.from({length: steps + 1}, (_, step) => {
        const along = step / steps * length;
        const depth = margin * (.76 + .17 * Math.sin(along * .025 + side) + .13 * Math.sin(along * .092))
          + (random() - .52) * 2.35 + random() ** 10 * 3.15;
        if (side === 0) return [along, depth];
        if (side === 1) return [width - depth, along];
        if (side === 2) return [width - along, height - depth];
        return [depth, height - along];
      });
    });
    ctx.fillStyle = '#deddd7';
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.beginPath();
    for (const edge of edges) {
      for (const [x, y] of edge) ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = ctx.createPattern(tile, 'repeat');
    ctx.fillRect(0, 0, width, height);
    const shade = ctx.createRadialGradient(width * .46, height * .37, 0, width * .55, height * .46, Math.max(width, height) * .67);
    shade.addColorStop(0, 'rgba(79,76,70,.09)');
    shade.addColorStop(1, 'rgba(0,0,0,.44)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    ctx.lineCap = 'round';
    const normals = [[0,1],[-1,0],[0,-1],[1,0]];
    edges.forEach((edge, side) => {
      const [nx, ny] = normals[side];
      const [tx, ty] = [-ny, nx];
      for (let i = 5; i < edge.length - 5; i++) {
        if (random() > .30) continue;
        const [x, y] = edge[i];
        const length = 1.1 + random() ** 3.8 * 18;
        const tilt = (random() - .5) * length * 1.9;
        const outset = random() * 3.6;
        ctx.strokeStyle = `rgba(242,240,232,${.22 + random() * .66})`;
        ctx.lineWidth = .25 + random() * .58;
        ctx.beginPath();
        ctx.moveTo(x - nx * outset, y - ny * outset);
        ctx.quadraticCurveTo(x + nx * length * .31 + tx * tilt * .3, y + ny * length * .31 + ty * tilt * .3,
          x + nx * length + tx * tilt, y + ny * length + ty * tilt);
        ctx.stroke();
      }
    });
  }
  draw();
  window.addEventListener('resize', draw, { passive: true });
  return draw;
}
