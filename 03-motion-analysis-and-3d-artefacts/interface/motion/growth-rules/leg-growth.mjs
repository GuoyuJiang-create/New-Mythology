import { heightAtVideoTime } from './video-time.mjs';

export const LEG_RULE = Object.freeze({
  smoothingSeconds: .31,
  maxSupportSeconds: .38,
  maxBridgeSeconds: .65,
  openingSpacing: .92,
  openingGate: .12,
  samplesPerSecond: 36,
});

const LIMBS = ['front_left', 'front_right', 'back_left', 'back_right'];
const lerp = (a, b, ratio) => a + (b - a) * ratio;
const smooth = value => value * value * (3 - 2 * value);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function samplePair(tracks, time, rule) {
  const sum = Array(6).fill(0);
  let legs = 0;
  for (const measurements of tracks) {
    const average = Array(6).fill(0);
    let weight = 0;
    for (const row of measurements) {
      const distance = Math.abs(row[0] - time);
      if (distance > rule.maxSupportSeconds) continue;
      const strength = Math.exp(-.5 * (distance / rule.smoothingSeconds) ** 2);
      weight += strength;
      for (let i = 0; i < average.length; i += 1) average[i] += row[i + 1] * strength;
    }
    if (weight <= 0) continue;
    for (let i = 0; i < average.length; i += 1) sum[i] += average[i] / weight;
    legs += 1;
  }
  return legs ? sum.map(value => value / legs) : null;
}

function apertures(run, rule) {
  const score = run.map(({front, hind, time}, i) => {
    const before = run[Math.max(0, i - 1)];
    const after = run[Math.min(run.length - 1, i + 1)];
    const differential = ((after.front[0] - before.front[0]) -
      (after.hind[0] - before.hind[0])) / (after.time - before.time);
    return .8 * Math.abs(front[2] - hind[2]) + .47 * Math.abs(front[0] - hind[0]) +
      .29 * Math.abs(front[3] - hind[3]) + .17 * Math.tanh(.45 * Math.abs(differential));
  });
  const values = [...score].sort((a, b) => a - b);
  const threshold = Math.max(rule.openingGate, values[Math.floor(values.length * .55)]);
  const peaks = score.flatMap((value, i) =>
    i > 0 && i < score.length - 1 && value >= threshold && value >= score[i - 1] &&
    value > score[i + 1] ? [i] : []).sort((a, b) => score[b] - score[a] || a - b);
  const chosen = [];
  for (const i of peaks) {
    const time = run[i].time;
    if (chosen.some(peak => Math.abs(peak.time - time) < rule.openingSpacing)) continue;
    const strength = Math.tanh(score[i] * 2.45);
    const radius = .34 + .23 * strength;
    const start = Math.max(run[0].time, time - radius);
    const end = Math.min(run.at(-1).time, time + radius);
    if (end - start < .34) continue;
    chosen.push({time, start, end, width: .65 + .24 * strength});
  }
  return chosen;
}

export function calculateLegGrowth(profile, rule = LEG_RULE) {
  if (!profile?.limbs || !Number.isFinite(profile.duration) || profile.duration <= 0) return [];
  const tracks = LIMBS.map(limb => (profile.limbs[limb] ?? []).filter(row =>
    Array.isArray(row) && row.length === 7 && row.every(Number.isFinite) &&
    row[0] >= 0 && row[0] <= profile.duration));
  const times = [...new Set(tracks.flat().map(row => row[0]))].sort((a, b) => a - b);
  const runs = [];
  let previous = -Infinity;
  for (const time of times) {
    const front = samplePair(tracks.slice(0, 2), time, rule);
    const hind = samplePair(tracks.slice(2), time, rule);
    if (!front || !hind) continue;
    if (time - previous > rule.maxBridgeSeconds) runs.push([]);
    runs.at(-1).push({time, front, hind});
    previous = time;
  }
  return runs.filter(run => run.length >= 3 && run.at(-1).time - run[0].time >= .48).map(run => {
    const gaps = apertures(run, rule);
    const start = run[0].time;
    const end = run.at(-1).time;
    return run.map(({time, front, hind}) => {
      const taperLength = Math.min(.56, (end - start) * .28);
      const taper = .13 + .87 * smooth(clamp(Math.min(time - start, end - time) / taperLength, 0, 1));
      const [frontStride, frontDrop, frontExtension, frontHinge, frontReach, frontRadius] = front;
      const [hindStride, hindDrop, hindExtension, hindHinge, hindReach, hindRadius] = hind;
      const stride = (frontStride + hindStride) * .5;
      const reach = (frontReach + hindReach) * .5;
      const opening = gaps.reduce((width, gap) => {
        if (time <= gap.start || time >= gap.end) return width;
        const progress = (time - gap.start) / (gap.end - gap.start);
        return Math.max(width, gap.width * Math.sin(Math.PI * progress) ** 1.4);
      }, 0);
      return {
        time,
        y: heightAtVideoTime(time, profile.duration),
        x: -1.27 + .93 * Math.tanh(stride * 2.3) + .54 * Math.tanh((frontHinge + hindHinge) * .7),
        z: -.76 + .89 * Math.tanh((frontDrop - hindDrop) * 2.2),
        spread: taper * (.68 + 1.11 * Math.tanh(reach * 1.3)),
        opening,
        roll: 1.18 * Math.tanh((frontStride - hindStride) * 1.65 + .4 * (frontHinge - hindHinge)),
        curl: .41 * Math.tanh((frontExtension - hindExtension) * 2.1 + (frontHinge - hindHinge) * .85),
        rim: .28 * Math.tanh(frontDrop - hindDrop + .5 * (frontHinge + hindHinge)),
        thickness: (.035 + .21 * Math.tanh((frontRadius + hindRadius) * 4.4)) * Math.sqrt(taper),
      };
    });
  });
}

export function resampleLegGrowth(run, rate = LEG_RULE.samplesPerSecond) {
  const rows = [run[0]];
  for (let i = 0; i < run.length - 1; i += 1) {
    const a = run[Math.max(i - 1, 0)];
    const b = run[i];
    const c = run[i + 1];
    const d = run[Math.min(i + 2, run.length - 1)];
    const count = Math.ceil((c.time - b.time) * rate);
    for (let j = 1; j <= count; j += 1) {
      const u = j / count;
      const row = {};
      for (const key of ['time', 'y', 'spread', 'thickness']) {
        row[key] = lerp(b[key], c[key], u);
      }
      for (const axis of ['x', 'z', 'opening', 'curl', 'rim', 'roll']) {
        const m0 = (c[axis] - a[axis]) * (c.time - b.time) / (c.time - a.time);
        const m1 = (d[axis] - b[axis]) * (c.time - b.time) / (d.time - b.time);
        row[axis] = (2 * u ** 3 - 3 * u ** 2 + 1) * b[axis] + (u ** 3 - 2 * u ** 2 + u) * m0 +
          (-2 * u ** 3 + 3 * u ** 2) * c[axis] + (u ** 3 - u ** 2) * m1;
      }
      row.opening = clamp(row.opening, 0, .92);
      rows.push(row);
    }
  }
  return rows;
}
