import { mountGrowthDisplay } from './head-growth-display.js';

const stage = document.querySelector('.tenth-stage');
const film = stage.querySelector('.video-analysis-film');
const space = stage.querySelector('.video-analysis-space');
const view = space.querySelector('.video-analysis-view');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const status = stage.querySelector('.video-analysis-status');
const demo = stage.querySelector('.video-analysis-demo');
const atlas = document.createElement('video');
const headCanvas = stage.querySelector('.head-growth-canvas');
const headStatus = stage.querySelector('.head-growth-status');
const headButton = stage.querySelector('.video-analysis-part-row .video-analysis-part-dot');
const studioStatus = stage.querySelector('.crown-studio-status');
const soloButtons = Object.fromEntries([['tail', '尾巴'], ['legs', '腿部'], ['waist', '腰部'], ['paws', '脚掌']].map(([part, label]) => [
  part, stage.querySelector(`.video-analysis-part-dot[aria-label="${label}"]`),
]));
let growthView;
let growth;
let growthParts = {};
let crownVisit = 0;
atlas.muted = true;
atlas.playsInline = true;
atlas.loop = true;
atlas.preload = 'none';

function mountCubeGrid(svg) {
  const divisions = 9;
  const azimuth = 30 * Math.PI / 180;
  const cos = Math.cos(azimuth);
  const sin = Math.sin(azimuth);
  const cameraDistance = 37;
  const eyeHeight = 8.4;
  const focalLength = 48 * cameraDistance;
  const center = divisions / 2;
  const paths = Object.fromEntries(['far', 'near', 'rear', 'face', 'outline'].map(layer => [
    layer, svg.querySelector(`.video-analysis-cube-${layer}`),
  ]));
  let basis = [[cos, 0, sin], [0, 1, 0], [-sin, 0, cos]];
  let pointer;
  let drawFrame;

  const cameraPoint = point => {
    const [u, v, toward] = [0, 1, 2].map(axis =>
      basis.reduce((value, direction, i) => value + direction[axis] * (point[i] - center), 0));
    const scale = focalLength / (cameraDistance - toward);
    return [u * scale, (eyeHeight - v) * scale];
  };
  const corners = [0, divisions].flatMap(x => [0, divisions].flatMap(
    y => [0, divisions].map(z => [x, y, z]),
  ));
  // Retain the initial framing so the box turns around a stable center.
  const initialCorners = corners.map(cameraPoint);
  const mid = [0, 1].map(axis => {
    const values = initialCorners.map(point => point[axis]);
    return (Math.min(...values) + Math.max(...values)) / 2;
  });

  const lines = [];
  for (let axis = 0; axis < 3; axis += 1) {
    const first = (axis + 1) % 3;
    const second = (axis + 2) % 3;
    for (let a = 0; a <= divisions; a += 1) {
      for (let b = 0; b <= divisions; b += 1) {
        const start = [0, 0, 0];
        start[first] = a;
        start[second] = b;
        const end = [...start];
        end[axis] = divisions;
        const outline = [a, b].every((coordinate) => coordinate === 0 || coordinate === divisions);
        lines.push({ start, end, first, second, outline });
      }
    }
  }

  function draw() {
    drawFrame = undefined;
    const layers = { far: [], near: [], rear: [], face: [], outline: [] };
    const maxExtent = Math.max(...corners.map(cameraPoint).flatMap(
      point => point.map((value, axis) => Math.abs(value - mid[axis])),
    ));
    const fit = Math.min(1, 336 / maxExtent);
    const project = point => cameraPoint(point)
      .map((value, axis) => (360 + (value - mid[axis]) * fit).toFixed(2)).join(' ');
    const camera = basis.map(([, up, toward]) => up * eyeHeight + toward * cameraDistance);
    const facing = camera.map(position => position > center ? divisions : position < -center ? 0 : -1);
    for (const { start, end, first, second, outline } of lines) {
      const front = start[first] === facing[first] || start[second] === facing[second];
      const depth = basis.reduce(
        (sum, direction, axis) => sum + direction[2] * ((start[axis] + end[axis]) / 2 - center), 0,
      );
      let layer = depth >= 0 ? 'near' : 'far';
      if (front) layer = outline ? 'outline' : 'face';
      else if (outline) layer = 'rear';
      layers[layer].push(`M${project(start)}L${project(end)}`);
    }
    for (const [layer, segments] of Object.entries(layers)) {
      paths[layer].setAttribute('d', segments.join(' '));
    }
    growthView = { basis, eyeHeight, cameraDistance, focalLength, mid, fit };
    growth?.view(growthView);
  }

  const dot = (a, b) => a.reduce((sum, value, axis) => sum + value * b[axis], 0);
  const cross = ([ax, ay, az], [bx, by, bz]) =>
    [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];

  function rotate(axis, sine, cosine) {
    basis = basis.map(vector => {
      const parallel = dot(axis, vector);
      const tangent = cross(axis, vector);
      return vector.map((value, i) =>
        value * cosine + tangent[i] * sine + axis[i] * parallel * (1 - cosine));
    });
    if (drawFrame === undefined) drawFrame = requestAnimationFrame(draw);
  }

  function spherePoint(event) {
    const rect = svg.getBoundingClientRect();
    const radius = Math.min(rect.width, rect.height) * .43;
    const x = (event.clientX - rect.left - rect.width / 2) / radius;
    const y = (rect.top + rect.height / 2 - event.clientY) / radius;
    const squared = x * x + y * y;
    const z = squared <= .5 ? Math.sqrt(1 - squared) : .5 / Math.sqrt(squared);
    const length = Math.hypot(x, y, z);
    return [x / length, y / length, z / length];
  }

  svg.addEventListener('pointerdown', event => {
    if (pointer || event.button !== 0) return;
    event.preventDefault();
    pointer = { id: event.pointerId, point: spherePoint(event) };
    svg.setPointerCapture(event.pointerId);
    svg.classList.add('is-rotating');
  });
  svg.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer?.id) return;
    const next = spherePoint(event);
    const axis = cross(pointer.point, next);
    const sine = Math.hypot(...axis);
    if (sine > 1e-6) rotate(axis.map(value => value / sine), sine, dot(pointer.point, next));
    pointer.point = next;
  });
  function release(event) {
    if (event.pointerId !== pointer?.id) return;
    pointer = undefined;
    svg.classList.remove('is-rotating');
  }
  for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    svg.addEventListener(eventName, release);
  }
  const arrows = { ArrowLeft: [0, -1, 0], ArrowRight: [0, 1, 0], ArrowUp: [-1, 0, 0], ArrowDown: [1, 0, 0] };
  svg.addEventListener('keydown', event => {
    const axis = arrows[event.key];
    if (!axis) return;
    event.preventDefault();
    rotate(axis, Math.sin(.15), Math.cos(.15));
  });
  draw();
}

const cube = view.querySelector('svg');
mountCubeGrid(cube);

let zoom = 0;
let zoomTarget = 0;
let zoomFrame;
let zoomTime;
let focusedView = false;

function paintZoom() {
  if (stage.hidden) return;
  const viewport = stage.getBoundingClientRect();
  const bounds = space.getBoundingClientRect();
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  const x = viewport.left + width / 2 - (bounds.left + bounds.width / 2);
  const y = viewport.top + height / 2 - (bounds.top + bounds.height / 2);
  const fullScale = Math.max(1, 1.02 * Math.min(width, height) / Math.min(bounds.width, bounds.height));
  view.style.transform = `translate(${x * zoom}px, ${y * zoom}px) scale(${1 + (fullScale - 1) * zoom})`;
  film.style.transform = `translateX(${-(film.offsetLeft + film.offsetWidth + 28) * zoom}px)`;
  film.style.opacity = String((1 - zoom) ** 1.35);
  if (zoom === 1 && film.contains(document.activeElement)) cube.focus({ preventScroll: true });
  film.inert = zoom === 1;
}

function resetZoom(focused = false) {
  cancelAnimationFrame(zoomFrame);
  zoomFrame = undefined;
  focusedView = focused;
  zoom = zoomTarget = Number(focused);
  paintZoom();
}

function animateZoom(now) {
  const elapsed = Math.min(now - zoomTime, 50);
  zoomTime = now;
  if (reducedMotion.matches || Math.abs(zoomTarget - zoom) < .004) {
    zoom = zoomTarget;
  } else {
    zoom += (zoomTarget - zoom) * (1 - Math.exp(-elapsed / 92));
  }
  paintZoom();
  zoomFrame = zoom === zoomTarget ? undefined : requestAnimationFrame(animateZoom);
  if (zoom === 1 && !focusedView) {
    focusedView = true;
    stage.dispatchEvent(new CustomEvent('video-analysis-zoom', { detail: true }));
  }
}

function changeZoom(distance) {
  if (document.body.dataset.page === 'twelfth') return;
  const next = Math.min(1, Math.max(0, zoomTarget + distance));
  if (next === zoomTarget) return;
  zoomTarget = next;
  if (focusedView) {
    focusedView = false;
    stage.dispatchEvent(new CustomEvent('video-analysis-zoom', { detail: false }));
  }
  if (zoomFrame === undefined) {
    zoomTime = performance.now();
    zoomFrame = requestAnimationFrame(animateZoom);
  }
}

stage.addEventListener('wheel', event => {
  if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY) || !event.deltaY) return;
  if (!zoomTarget && stage.scrollHeight > stage.clientHeight && !space.contains(event.target)) return;
  event.preventDefault();
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1;
  changeZoom(-event.deltaY * unit / 820);
}, { passive: false });
stage.addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || !['+', '-', '='].includes(event.key)) return;
  event.preventDefault();
  changeZoom(event.key === '-' ? -.2 : .2);
});
stage.addEventListener('video-analysis-reset-zoom', event => resetZoom(Boolean(event.detail)));
stage.addEventListener('scroll', paintZoom, { passive: true });
new ResizeObserver(paintZoom).observe(space);

// The cube has pointer capture for rotation. A release still counts as a
// click only when the pointer stayed within the tap distance.
let continuePointer;
stage.addEventListener('pointerdown', event => {
  if (document.body.dataset.page !== 'eleventh' || !event.isPrimary || event.button !== 0) return;
  continuePointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
}, true);
function movedBeyondTap(event) {
  return Math.hypot(event.clientX - continuePointer.x, event.clientY - continuePointer.y) > 6;
}
stage.addEventListener('pointermove', event => {
  if (event.pointerId === continuePointer?.id && movedBeyondTap(event)) continuePointer = undefined;
}, true);
stage.addEventListener('pointerup', event => {
  if (event.pointerId !== continuePointer?.id) return;
  const tapped = !movedBeyondTap(event);
  continuePointer = undefined;
  if (tapped) stage.dispatchEvent(new Event('video-analysis-continue'));
});
stage.addEventListener('pointercancel', event => {
  if (event.pointerId === continuePointer?.id) continuePointer = undefined;
});
stage.addEventListener('keydown', event => {
  if (document.body.dataset.page !== 'eleventh' || event.repeat ||
      (event.key !== 'Enter' && event.key !== ' ')) return;
  event.preventDefault();
  stage.dispatchEvent(new Event('video-analysis-continue'));
});

const regions = {
  scene: [0, 0, 640, 360],
  head: [0, 360, 320, 120],
  tail: [320, 360, 320, 120],
  legs: [0, 480, 320, 120],
  waist: [320, 480, 320, 120],
  paws: [0, 600, 320, 120],
};
const panels = [...stage.querySelectorAll('[data-video-panel]')].map((canvas) => ({
  context: canvas.getContext('2d', { alpha: false }),
  region: regions[canvas.dataset.videoPanel],
}));
let frame;
let playback = 0;
let statusRequest;
let nextCheck;

function paint() {
  if (stage.hidden) return;
  if (atlas.readyState >= 2 && !atlas.seeking) {
    for (const { context, region } of panels) {
      context.drawImage(atlas, ...region, 0, 0, region[2], region[3]);
    }
    growth?.frame(atlas.currentTime);
  }
  if (!atlas.paused && frame === undefined) {
    frame = atlas.requestVideoFrameCallback(() => {
      frame = undefined;
      paint();
    });
  }
}

function stop() {
  playback += 1;
  statusRequest?.abort();
  clearTimeout(nextCheck);
  if (frame !== undefined) atlas.cancelVideoFrameCallback(frame);
  frame = undefined;
  atlas.pause();
}

function clearGrowth() {
  ++crownVisit;
  headStatus.hidden = true;
  headCanvas.hidden = true;
  growth?.load(null);
  growthParts = {};
  for (const button of Object.values(soloButtons)) button.setAttribute('aria-pressed', 'false');
}

async function loadGrowth(sources, visit) {
  if (!sources) return;
  try {
    const profiles = await Promise.allSettled(Object.entries(sources).map(async ([part, source]) => {
      if (!source) return [part, null];
      const response = await fetch(source);
      if (!response.ok) throw new Error(`${part} measurements unavailable`);
      return [part, await response.json()];
    }));
    if (stage.hidden || visit !== playback) return;
    growth ??= mountGrowthDisplay(headCanvas);
    growth.view(growthView);
    growthParts = growth.load(Object.fromEntries(profiles.flatMap(result =>
      result.status === 'fulfilled' ? [result.value] : [])));
    if (!Object.values(growthParts).some(Boolean)) {
      headStatus.textContent = '这段视频里可辨认的肢体动作太少。';
      headStatus.hidden = false;
      updateCrown();
      return;
    }
    growth.frame(atlas.currentTime);
    updateCrown();
  } catch {
    if (stage.hidden || visit !== playback) return;
    headStatus.textContent = '暂时无法呈现这段视频的生长形态。';
    headStatus.hidden = false;
  }
}

function playVideo(source, growthSources) {
  stop();
  clearGrowth();
  const visit = playback;
  status.hidden = false;
  status.textContent = '正在载入视觉效果…';
  demo.hidden = true;
  if (atlas.getAttribute('src') !== source) atlas.src = source;
  else if (atlas.readyState >= 2) atlas.currentTime = 0;
  void loadGrowth(growthSources, visit);
  atlas.play().then(() => {
    if (stage.hidden || visit !== playback) return;
    status.hidden = true;
    paint();
  }).catch(() => {
    if (stage.hidden || visit !== playback) return;
    status.textContent = '分析画面暂时无法播放。';
    demo.hidden = false;
  });
}

function playSample() {
  playVideo('/dog-motion-sample.mp4', {
    head: '/head-growth-sample.json', tail: '/tail-growth-sample.json', legs: '/leg-growth-sample.json',
    waist: '/waist-growth-sample.json', paws: '/paw-growth-sample.json',
  });
}

function analyze(receipt) {
  stop();
  clearGrowth();
  const visit = playback;
  for (const { context } of panels) {
    context.clearRect(0, 0, context.canvas.width, context.canvas.height);
  }
  status.textContent = '正在准备分析上传的视频…';
  status.hidden = false;
  demo.hidden = true;
  statusRequest = new AbortController();
  const signal = statusRequest.signal;
  const phases = {
    queued: '视频已上传，正在排队',
    decoding: '正在读取视频',
    scanning: '正在寻找狗狗',
    segmenting: '正在分离画面和主体',
    posing: '正在追踪肢体',
    rendering: '正在生成五种动效',
  };
  const errors = {
    'no-dog': '这段视频没有识别到狗。可以换一段狗清楚可见的视频。',
    missing: '找不到这次上传的视频，请从第九页重新上传。',
    error: '这段视频处理失败，请回第九页重试。',
  };
  let failures = 0;
  async function poll() {
    if (stage.hidden || visit !== playback) return;
    try {
      const response = await fetch(`/api/video-analysis/${encodeURIComponent(receipt.id)}`, { signal });
      const job = await response.json();
      if (stage.hidden || visit !== playback) return;
      failures = 0;
      if (job.state === 'ready' && job.url) {
        return playVideo(job.url, {head: job.headUrl, tail: job.tailUrl, legs: job.legsUrl,
          waist: job.waistUrl, paws: job.pawsUrl});
      }
      if (errors[job.state] || !response.ok) {
        status.textContent = errors[job.state] || errors.error;
        demo.hidden = false;
        return;
      }
      status.textContent = `${phases[job.state] || phases.queued} · ${job.progress || 0}%`;
    } catch {
      if (signal.aborted || stage.hidden || visit !== playback) return;
      if (++failures >= 3) {
        status.textContent = '暂时无法连接本地分析服务。';
        demo.hidden = false;
        return;
      }
    }
    nextCheck = setTimeout(poll, 1100);
  }
  void poll();
}

function updateCrown() {
  const visit = ++crownVisit;
  if (stage.hidden || document.body.dataset.page !== 'twelfth') {
    void growth?.showCrown(false);
    return;
  }
  studioStatus.hidden = true;
  if (!growthParts.head) {
    studioStatus.textContent = status.hidden ? '这段视频没有足够的头部轨迹。' : '正在载入头部轨迹…';
    studioStatus.hidden = false;
    return;
  }
  void growth?.showCrown(true).catch(() => {
    if (visit !== crownVisit) return;
    studioStatus.textContent = '冠饰模型暂时无法载入。';
    studioStatus.hidden = false;
    void growth.showCrown(false);
  });
}

stage.querySelector('.crown-studio-replay').addEventListener('click', updateCrown);
let studioVisible = false;
new MutationObserver(() => {
  const visible = document.body.dataset.page === 'twelfth';
  if (studioVisible === visible) return;
  studioVisible = visible;
  updateCrown();
}).observe(document.body, { attributes: true, attributeFilter: ['data-page'] });

stage.addEventListener('video-analysis-open', (event) => {
  const { receipt, focused } = event.detail;
  resetZoom(focused);
  if (receipt?.id) analyze(receipt);
  else playSample();
  if (focused) updateCrown();
});
demo.addEventListener('click', playSample);
function replayGrowth() {
  if (headCanvas.hidden || atlas.readyState < 2) return;
  const visit = playback;
  growth.restart();
  atlas.currentTime = 0;
  void atlas.play().then(() => {
    if (visit === playback) paint();
  }).catch(() => {});
}
headButton.addEventListener('click', () => {
  if (!growthParts.head) return;
  for (const button of Object.values(soloButtons)) button.setAttribute('aria-pressed', 'false');
  growth.show();
  replayGrowth();
});
for (const [part, button] of Object.entries(soloButtons)) {
  button.addEventListener('click', () => {
    if (!growthParts[part]) {
      if (atlas.readyState >= 2 && status.hidden) {
        headStatus.textContent = `本段视频里可辨认的${button.getAttribute('aria-label')}动作太少。`;
        headStatus.hidden = false;
      }
      return;
    }
    headStatus.hidden = true;
    const solo = button.getAttribute('aria-pressed') !== 'true';
    for (const option of Object.values(soloButtons)) {
      option.setAttribute('aria-pressed', String(solo && option === button));
    }
    growth.show(solo ? part : 'all');
    if (solo) replayGrowth();
  });
}
new MutationObserver(() => {
  if (stage.hidden) {
    resetZoom();
    stop();
  }
}).observe(stage, { attributes: true, attributeFilter: ['hidden'] });
