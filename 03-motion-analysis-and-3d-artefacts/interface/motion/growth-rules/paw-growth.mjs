import { heightAtVideoTime } from './video-time.mjs';

export const PAW_RULE = Object.freeze({
  maxGapSeconds: .38,
  smoothingSeconds: .12,
  minStepInterval: .45,
  minContactScore: .51,
});

const BASE = {
  front_left: [-2.22, 1.74],
  front_right: [1.89, 1.81],
  back_left: [-2.06, -.98],
  back_right: [2.18, -.87],
};
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const percentile = (values, quantile) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.round((sorted.length - 1) * quantile)];
};

function contacts(rows, rule) {
  const low = percentile(rows.map(row => row[2]), .22);
  const high = percentile(rows.map(row => row[2]), .84);
  const range = Math.max(.10, high - low);
  const smoothed = rows.map(row => {
    let weight = 0;
    let drop = 0;
    for (const sample of rows) {
      const factor = Math.exp(-.5 * ((row[0] - sample[0]) / rule.smoothingSeconds) ** 2);
      drop += sample[2] * factor;
      weight += factor;
    }
    return drop / weight;
  });
  const scores = rows.map(([time], i) => {
    if (i === 0 || i === rows.length - 1) return 0;
    const before = Math.max(0, i - 2);
    const incoming = (smoothed[i] - smoothed[before]) / (time - rows[before][0]);
    const outgoing = (smoothed[i + 1] - smoothed[i]) / (rows[i + 1][0] - time);
    const below = clamp((smoothed[i] - low) / range, 0, 1);
    if (below < .48 || incoming < .045) return 0;
    const imageDescent = (rows[i][5] - rows[before][5]) / (time - rows[before][0]);
    if (imageDescent < .015 && incoming < .19) return 0;
    const settle = Math.tanh(Math.max(0, incoming - outgoing) * 1.6);
    return .42 * below + .31 * settle + .20 * Math.tanh(incoming * 1.45) +
      .07 * Math.tanh(8 * Math.max(0, imageDescent));
  });
  return scores.flatMap((score, i) => score >= rule.minContactScore &&
    score >= (scores[i - 1] ?? 0) && score > (scores[i + 1] ?? 0)
    ? [{row: rows[i], score}] : []);
}

export function calculatePawGrowth(profile, rule = PAW_RULE) {
  const [width, height] = profile?.patchSize ?? [];
  if (!profile?.limbs || !Number.isFinite(profile.duration) || profile.duration <= 0 ||
      !Number.isInteger(width) || !Number.isInteger(height) || width < 3 || height < 3 ||
      width * height > 1024) return [];
  const prints = [];
  for (const [limb, [baseX, baseZ]] of Object.entries(BASE)) {
    const runs = [];
    let previous = -Infinity;
    for (const row of profile.limbs[limb] ?? []) {
      if (!Array.isArray(row) || row.length !== 7 || !row.slice(0, 6).every(Number.isFinite) ||
          typeof row[6] !== 'string' || row[6].length !== width * height ||
          row[0] <= previous || row[0] < 0 || row[0] > profile.duration) continue;
      if (row[0] - previous > rule.maxGapSeconds) runs.push([]);
      runs.at(-1).push(row);
      previous = row[0];
    }
    const candidates = runs.filter(run => run.length >= 3).flatMap(run => contacts(run, rule))
      .sort((a, b) => b.score - a.score || a.row[0] - b.row[0]);
    const chosen = [];
    for (const candidate of candidates) {
      const [time, stride, drop, lean, size, , patch] = candidate.row;
      if (chosen.some(contact => Math.abs(contact.time - time) < rule.minStepInterval)) continue;
      const x = baseX + .63 * Math.tanh(stride * 1.8);
      const z = baseZ + .49 * Math.tanh((drop - .6) * 2.7) + .31 * Math.tanh(lean);
      chosen.push({
        time, limb, width, height, patch,
        x,
        y: heightAtVideoTime(time, profile.duration),
        z,
        turn: .76 * Math.tanh(lean) + .31 * Math.tanh(stride),
        footprintSize: Math.min(.76 + .76 * Math.tanh(size * 8.8), (4.30 - Math.max(Math.abs(x), Math.abs(z))) / 1.17),
        relief: .115 + .35 * candidate.score,
        energy: candidate.score,
      });
    }
    prints.push(...chosen);
  }
  return prints.sort((a, b) => a.time - b.time);
}

// A fixed hash gives the grains a natural irregularity while keeping each
// imprint exactly reproducible from its own measured patch.
function noise(seed) {
  const value = Math.sin((seed + 1) * 78.233) * 43758.5453123;
  return value - Math.floor(value);
}

export function grainsForPaw(print) {
  const grains = [];
  const {patch, width, height, energy, footprintSize, relief, turn} = print;
  const duration = .27 + .25 * (1 - energy);
  const phase = Math.round(print.time * 1000);
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  for (let iy = 0; iy < height; iy += 1) {
    for (let ix = 0; ix < width; ix += 1) {
      const i = iy * width + ix;
      const occupied = patch[i] === '1';
      const close = [[ix - 1, iy], [ix + 1, iy], [ix, iy - 1], [ix, iy + 1]].some(([x, y]) =>
        x >= 0 && x < width && y >= 0 && y < height && patch[y * width + x] === '1');
      if (!occupied && !close) continue;
      const count = occupied ? (noise(i + phase) < .58 + energy * .26 ? 3 : 2)
        : (noise(i + phase) > .47 ? 1 : 0);
      for (let j = 0; j < count; j += 1) {
        const seed = i * 3 + j + phase;
        const u = (ix + noise(seed * 7) - .5) / (width - 1) * 2 - 1;
        const v = (iy + noise(seed * 13) - .5) / (height - 1) * 2 - 1;
        const px = u * footprintSize;
        const pz = v * footprintSize * .82;
        const heightWeight = Math.max(.17, 1 - .62 * Math.hypot(u, v));
        const size = (.019 + .033 * noise(seed * 19)) * (occupied ? 1 : .69);
        const delay = duration * (.57 * Math.hypot(u, v) + .27 * noise(seed * 27));
        grains.push({
          x: print.x + px * cos - pz * sin,
          y: print.y + (noise(seed * 23) - .4) * relief * heightWeight,
          z: print.z + px * sin + pz * cos,
          born: print.time + delay,
          settle: .14 + .18 * noise(seed * 29),
          driftX: (px * cos - pz * sin) * (.15 + .11 * noise(seed * 37)),
          driftY: (.17 + .38 * noise(seed * 41)) * (.55 + .45 * energy),
          driftZ: (px * sin + pz * cos) * (.15 + .11 * noise(seed * 37)),
          size,
          light: (occupied ? .57 : .22) + noise(seed * 31) * (occupied ? .41 : .28),
        });
      }
    }
  }
  return grains.sort((a, b) => a.born - b.born);
}
