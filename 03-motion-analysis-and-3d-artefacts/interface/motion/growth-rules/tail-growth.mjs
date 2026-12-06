import { heightAtVideoTime } from './video-time.mjs';

export const TAIL_RULE = Object.freeze({
  smoothingSeconds: .205,
  maxGapSeconds: .46,
  angularGain: 2.6,
  centerX: 1.25,
  minOrbit: .4,
  maxOrbit: 2.45,
  minRadius: .032,
  maxRadius: .098,
});

export function calculateTailGrowth(profile, rule = TAIL_RULE) {
  const source = profile?.samples;
  if (!Array.isArray(source) || !Number.isFinite(profile.duration) || profile.duration <= 0) return [];
  const runs = [];
  let previous = -Infinity;
  for (const row of source) {
    if (!Array.isArray(row) || row.length !== 3 || !row.every(Number.isFinite) ||
        row[0] < 0 || row[0] > profile.duration || row[0] <= previous) continue;
    if (row[0] - previous > rule.maxGapSeconds) runs.push([]);
    const [time, along, across] = row;
    runs.at(-1).push({time, angle: Math.atan2(across, along), reach: Math.hypot(along, across)});
    previous = time;
  }

  return runs.filter(run => run.length > 1).map(run => {
    const angles = [run[0].angle];
    for (let i = 1; i < run.length; i += 1) {
      const delta = run[i].angle - run[i - 1].angle;
      angles.push(angles.at(-1) + Math.atan2(Math.sin(delta), Math.cos(delta)));
    }
    const filtered = run.map(({time}) => {
      let total = 0;
      let angle = 0;
      let reach = 0;
      for (const [i, row] of run.entries()) {
        const weight = Math.exp(-.5 * ((time - row.time) / rule.smoothingSeconds) ** 2);
        total += weight;
        angle += weight * angles[i];
        reach += weight * row.reach;
      }
      return {time, angle: angle / total, reach: reach / total};
    });
    return filtered.map(({time, angle, reach}, i) => {
      const before = filtered[Math.max(0, i - 1)];
      const after = filtered[Math.min(filtered.length - 1, i + 1)];
      const speed = (after.angle - before.angle) / (after.time - before.time);
      const phase = rule.angularGain * angle;
      const sweep = rule.minOrbit + (rule.maxOrbit - rule.minOrbit) * Math.tanh(1.45 * reach);
      const radius = rule.minRadius + (rule.maxRadius - rule.minRadius) *
        Math.tanh(2.35 * reach) / (1 + .37 * Math.abs(speed));
      return {
        time,
        x: rule.centerX + sweep * Math.sin(phase),
        y: heightAtVideoTime(time, profile.duration),
        z: sweep * Math.cos(phase) + .27 * Math.tanh(speed),
        radius,
      };
    });
  });
}

export function resampleTailGrowth(run, rate = 40) {
  const sections = [run[0]];
  for (let i = 0; i < run.length - 1; i += 1) {
    const a = run[Math.max(i - 1, 0)];
    const b = run[i];
    const c = run[i + 1];
    const d = run[Math.min(i + 2, run.length - 1)];
    const count = Math.ceil((c.time - b.time) * rate);
    for (let j = 1; j <= count; j += 1) {
      const u = j / count;
      const row = {};
      for (const key of ['time', 'y', 'radius']) row[key] = b[key] + (c[key] - b[key]) * u;
      for (const axis of ['x', 'z']) {
        const m0 = (c[axis] - a[axis]) * (c.time - b.time) / (c.time - a.time);
        const m1 = (d[axis] - b[axis]) * (c.time - b.time) / (d.time - b.time);
        row[axis] = (2 * u ** 3 - 3 * u ** 2 + 1) * b[axis] + (u ** 3 - 2 * u ** 2 + u) * m0 +
          (-2 * u ** 3 + 3 * u ** 2) * c[axis] + (u ** 3 - u ** 2) * m1;
      }
      sections.push(row);
    }
  }
  return sections;
}
