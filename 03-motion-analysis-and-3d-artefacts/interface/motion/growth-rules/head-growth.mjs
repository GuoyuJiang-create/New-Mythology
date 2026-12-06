// Head only. Measurements are seconds and image distances in torso lengths.
import { heightAtVideoTime } from './video-time.mjs';

export const HEAD_RULE = Object.freeze({
  smoothingSeconds: .27,
  maxGapSeconds: .48,
  spatialGain: 1.88,
  minHalfWidth: .075,
  maxHalfWidth: .74,
  minThickness: .022,
  maxThickness: .155,
  maxBendFraction: .52,
});

// The crown uses the same longitudinal clock as the existing head sculpture.
// Each mesh UV ring samples a single instant along that sculpture.
export function headCrownSections(runs, duration, sectionCount = 61) {
  if (!runs.length || !Number.isFinite(duration) || duration <= 0) return [];
  const rows = runs.flatMap(run => resampleHeadGrowth(run));
  let next = 0;
  return Array.from({ length: sectionCount }, (_, i) => {
    const t = i / (sectionCount - 1);
    const time = t * duration;
    while (next < rows.length && rows[next].time < time) next++;
    const left = rows[next - 1];
    const right = rows[next];
    const nearest = !left || (right && time - left.time > right.time - time) ? right : left;
    const interpolate = left && right && right.time - left.time <= HEAD_RULE.maxGapSeconds;
    const influence = interpolate ? 1 : Math.max(0, 1 - Math.abs(time - nearest.time) / .28);
    const u = interpolate ? (time - left.time) / (right.time - left.time) : 0;
    const read = key => interpolate ? mix(left[key], right[key], u) : nearest[key];
    const grip = Math.min(1, t / .29);
    const strength = grip * grip * (3 - 2 * grip) * influence;
    return {
      x: read('x') * strength,
      z: read('z') * strength,
      twist: read('twist') * strength,
      bend: read('bend') * strength,
      width: read('width') * strength,
      thickness: read('thickness') * strength,
    };
  });
}

export function reshapeCrownVertex(x, y, z, t, side, section) {
  if (t === 0) return [x, y, z];
  const centerX = side * (.77 + 1.45 * t + .37 * Math.sin(Math.PI * t));
  const centerZ = -(.12 + .32 * t - .64 * t * t);
  const across = (x - centerX) * (1 + .78 * section.width);
  const depth = (z - centerZ) * (1 + 3.2 * section.thickness);
  const angle = 1.02 * Math.tanh(.72 * section.twist + side * .38 * section.z);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [
    centerX + across * cos - depth * sin + .55 * section.x + side * .33 * section.z,
    y + .38 * section.bend + side * .16 * section.x,
    centerZ + across * sin + depth * cos + .56 * section.z + side * .22 * section.twist,
  ];
}

const mix = (a, b, u) => a + (b - a) * u;
const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
};

function smooth(group, window) {
  return group.map(row => {
    const weights = group.map(other => Math.exp(-.5 * ((row[0] - other[0]) / window) ** 2));
    const total = weights.reduce((sum, value) => sum + value, 0);
    return row.map((value, i) => i === 0 ? value :
      group.reduce((sum, observation, j) => sum + observation[i] * weights[j], 0) / total);
  });
}

function rate(rows, index, columns) {
  const a = rows[Math.max(0, index - 1)];
  const b = rows[Math.min(rows.length - 1, index + 1)];
  const dt = Math.max(.001, b[0] - a[0]);
  return columns.map(column => (b[column] - a[column]) / dt);
}

export function calculateHeadGrowth(profile, rule = HEAD_RULE) {
  const source = profile?.samples;
  if (!Array.isArray(source) || !Number.isFinite(profile.duration) || profile.duration <= 0) return [];
  const runs = [];
  let previous = -Infinity;
  for (const row of source) {
    if (!Array.isArray(row) || row.length !== 6 || !row.every(Number.isFinite) ||
        row[0] < 0 || row[0] > profile.duration || row[0] <= previous) continue;
    if (row[0] - previous > rule.maxGapSeconds) runs.push([]);
    runs.at(-1).push(row);
    previous = row[0];
  }
  const tracks = runs.filter(run => run.length > 1).map(run => smooth(run, rule.smoothingSeconds));
  const measured = tracks.flat();
  if (!measured.length) return [];
  const home = [1, 2, 3, 5].map(column => median(measured.map(row => row[column])));
  return tracks.map(track => {
    const velocities = track.map((row, i) => [row[0], ...rate(track, i, [1, 2, 3, 4])]);
    return track.map(([time, x, y, facingX, facingY, reach], i) => {
      const [, vx, vy, turnX, turnY] = velocities[i];
      const speed = Math.hypot(vx, vy);
      const turning = Math.hypot(turnX, turnY);
      const acceleration = Math.hypot(...rate(velocities, i, [1, 2]));
      return {
        time,
        x: rule.spatialGain * Math.tanh((x - home[0]) / .24),
        y: heightAtVideoTime(time, profile.duration),
        z: rule.spatialGain * Math.tanh((facingX - home[2]) / .16 + .62 * (reach - home[3]) / .18),
        width: mix(rule.minHalfWidth, rule.maxHalfWidth, Math.tanh(1.1 * reach + .29 * turning + .32 * speed)),
        thickness: mix(rule.minThickness, rule.maxThickness, Math.tanh(.22 * acceleration)),
        twist: 1.63 * Math.tanh(facingX / .17) + .86 * Math.tanh(facingY / .14),
        bend: .39 * Math.tanh(1.8 * (y - home[1]) + .54 * turnY),
      };
    });
  });
}

// Cubic centerline interpolation at intermediate times. Physical dimensions
// use linear interpolation so the sweep never overshoots their measured range.
export function resampleHeadGrowth(run, rate = 34, rule = HEAD_RULE) {
  const result = [run[0]];
  const cubic = (a, b, c, d, u) => .5 * ((2 * b) + (-a + c) * u +
    (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
  for (let i = 0; i < run.length - 1; i += 1) {
    const a = run[Math.max(0, i - 1)];
    const b = run[i];
    const c = run[i + 1];
    const d = run[Math.min(run.length - 1, i + 2)];
    const count = Math.ceil((c.time - b.time) * rate);
    for (let j = 1; j <= count; j += 1) {
      const u = j / count;
      const row = {};
      for (const key of ['time', 'y', 'width', 'thickness', 'twist', 'bend']) row[key] = mix(b[key], c[key], u);
      row.x = cubic(a.x, b.x, c.x, d.x, u);
      row.z = cubic(a.z, b.z, c.z, d.z, u);
      result.push(row);
    }
  }
  const look = Math.max(2, Math.round(rate * .095));
  const widthLimit = result.map((row, i) => {
    const before = result[Math.max(0, i - look)];
    const after = result[Math.min(result.length - 1, i + look)];
    const incoming = ['x', 'y', 'z'].map(axis => row[axis] - before[axis]);
    const outgoing = ['x', 'y', 'z'].map(axis => after[axis] - row[axis]);
    const a = Math.hypot(...incoming);
    const b = Math.hypot(...outgoing);
    if (a * b < 1e-6) return row.width;
    const cosine = incoming.reduce((sum, coordinate, j) => sum + coordinate * outgoing[j], 0) / (a * b);
    const turn = Math.acos(Math.max(-1, Math.min(1, cosine)));
    const curvature = 2 * turn / (a + b);
    return Math.min(row.width, rule.maxBendFraction / Math.max(curvature, .001));
  });
  return result.map((row, i) => {
    const limit = widthLimit.slice(Math.max(0, i - 2), i + 3);
    const width = Math.min(row.width, limit.reduce((a, b) => a + b, 0) / limit.length);
    return {...row, width, thickness: Math.min(row.thickness, width * .34)};
  });
}
