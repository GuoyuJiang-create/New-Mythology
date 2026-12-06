import { heightAtVideoTime } from './video-time.mjs';

export const WAIST_RULE = Object.freeze({
  smoothingSeconds: .21,
  baselineSeconds: .81,
  maxGapSeconds: .56,
  minimumContraction: .018,
  minimumClosingRate: .055,
  minimumPulseInterval: .78,
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
};

function measureContractions(run, rule) {
  const smoothed = run.map(([time]) => {
    const total = Array(5).fill(0);
    let weightSum = 0;
    for (const [other, ...sample] of run) {
      const weight = Math.exp(-.5 * ((other - time) / rule.smoothingSeconds) ** 2);
      weightSum += weight;
      sample.forEach((value, index) => { total[index] += weight * value; });
    }
    return [time, ...total.map(value => value / weightSum)];
  });
  return smoothed.map((row, i) => {
    const [time, , , girth] = row;
    const neighborhood = smoothed.filter(other => Math.abs(other[0] - time) <= rule.baselineSeconds);
    const baseline = median(neighborhood.map(other => other[3]));
    const before = smoothed.filter(other => other[0] >= time - .36 && other[0] < time);
    const reference = before[0] ?? row;
    const closingRate = Math.max(0, (reference[3] - girth) / Math.max(.1, time - reference[0]));
    const compression = Math.max(0, baseline - girth);
    return {row, compression, closingRate, score: compression + .14 * closingRate};
  });
}

export function calculateWaistGrowth(profile, rule = WAIST_RULE) {
  if (!Array.isArray(profile?.samples) || !Number.isFinite(profile.duration) || profile.duration <= 0) return [];
  const runs = [];
  let previous = -Infinity;
  for (const row of profile.samples) {
    if (!Array.isArray(row) || row.length !== 6 || !row.every(Number.isFinite) ||
        row[0] <= previous || row[0] < 0 || row[0] > profile.duration) continue;
    if (row[0] - previous > rule.maxGapSeconds) runs.push([]);
    runs.at(-1).push(row);
    previous = row[0];
  }
  const candidates = runs.filter(run => run.length >= 4).flatMap(run => {
    const signal = measureContractions(run, rule);
    return signal.filter((point, i) => i > 0 &&
      (point.compression >= rule.minimumContraction || point.closingRate >= rule.minimumClosingRate) &&
      point.score >= signal[i - 1].score && point.score > (signal[i + 1]?.score ?? 0));
  }).sort((a, b) => b.score - a.score || a.row[0] - b.row[0]);
  const measurement = runs.filter(run => run.length >= 4).flat();
  if (!measurement.length) return [];
  const [restArch, restBend, restOffset, restFraction] = [1, 2, 4, 5].map(
    column => median(measurement.map(row => row[column])));
  const pulses = [];
  for (const {row, compression, closingRate} of candidates) {
    const [time, arch, bend, , offset, fraction] = row;
    if (pulses.some(pulse => Math.abs(pulse.time - time) < rule.minimumPulseInterval)) continue;
    const energy = Math.tanh(compression * 9.5 + closingRate * 1.8);
    const x = .20 + 1.09 * Math.tanh(7.2 * (arch - restArch) + .71 * (bend - restBend));
    const z = -.45 + .94 * Math.tanh(4.2 * (offset - restOffset) + 3.4 * (fraction - restFraction));
    const radius = Math.min(.91 + 2.41 * energy, (4.10 - Math.max(Math.abs(x), Math.abs(z))) / 1.15);
    const waveSpeed = 1.42 + 4.1 * Math.tanh(closingRate * 2.6);
    pulses.push({
      time, x, y: heightAtVideoTime(time, profile.duration), z,
      radius, waveSpeed, energy,
      skew: clamp(1.04 - .37 * Math.tanh(Math.abs(bend) * 1.3), .70, 1.04),
      angle: Math.tanh(bend * 1.15) * 1.16,
      eccentricity: .033 + .093 * Math.tanh(Math.abs(arch) * 4.4 + Math.abs(bend) * .6),
      tilt: .31 * Math.tanh(1.25 * (bend - restBend) + 4 * (arch - restArch)),
      crestWidth: .082 + .14 * energy,
      crestHeight: .045 + .12 * energy,
    });
  }
  return pulses.sort((a, b) => a.time - b.time);
}

export function ripplesForWaist(pulse, duration) {
  const count = pulse.energy > .61 ? 3 : 2;
  return Array.from({length: count}, (_, index) => {
    const radius = pulse.radius * (1 - index * (count === 3 ? .245 : .34));
    const born = Math.min(duration, pulse.time + index * (.11 + .14 * (1 - pulse.energy)));
    const travelTime = Math.max(.06, Math.min(radius / pulse.waveSpeed, duration - born));
    return {
      radius, born, travelTime,
      width: pulse.crestWidth * (1 - index * .17),
      height: pulse.crestHeight * (1 - index * .17),
      opacity: .56 - index * .10,
    };
  });
}
