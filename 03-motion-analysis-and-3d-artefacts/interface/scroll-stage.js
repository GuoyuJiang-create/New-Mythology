import {
  ACESFilmicToneMapping, AmbientLight, BufferAttribute, BufferGeometry, CanvasTexture,
  DirectionalLight, DoubleSide, DynamicDrawUsage, GLTFLoader, Group, Mesh, MeshStandardMaterial,
  PerspectiveCamera, Raycaster, Scene, SRGBColorSpace, Vector2, Vector3, WebGLRenderer
} from './vendor/scroll-three.js';
import { loadPaw, pawWidth, pawHeight } from './paw-relief.js';
import { calculateBirth, citySuggestions, loadCities } from './appointment/birth-chart.js';
import { mountChartPaper } from './appointment/chart-paper.js';
import { playChartWater } from './appointment/chart-water.js';
import { CelestialAppointment, appointmentDuties } from './appointment/appointment-engine.js';
import { officeArt } from './appointment/office-art.js';

const stage = document.querySelector('.scroll-stage');
const canvas = stage.querySelector('canvas');
const fallback = stage.querySelector('.scroll-portrait');
const artwork = stage.querySelector('.scroll-art');
const trigger = stage.querySelector('.scroll-trigger');
const birthTrigger = stage.querySelector('.birth-trigger');
const birthFields = stage.querySelector('.birth-fields');
const pawButton = stage.querySelector('.paw-press');
const sixthStage = document.querySelector('.sixth-stage');
const chart = sixthStage.querySelector('.bazi-chart');
const scrapTable = sixthStage.querySelector('.scrap-table');
const scraps = [...scrapTable.querySelectorAll('.scrap')];
const scrapCaptions = [...scrapTable.querySelectorAll('figcaption')];
const collageStage = sixthStage.querySelector('.collage-stage');
const collageArt = collageStage.querySelector('.collage-art');
const collageWhite = collageStage.querySelector('.collage-white');
const collageContinue = collageStage.querySelector('.collage-continue');
const eighthStage = document.querySelector('.eighth-stage');
const ninthStage = document.querySelector('.ninth-stage');
const tenthStage = document.querySelector('.tenth-stage');
const jadeSlot = eighthStage.querySelector('.jade-slot');
const jadeFigure = jadeSlot.querySelector('.appointment-jade');
const jadePoster = jadeFigure.querySelector('img');
const jadeOpen = jadeFigure.querySelector('.jade-open');
const jadeUpload = jadeFigure.querySelector('.jade-upload');
const videoInput = ninthStage.querySelector('.jade-video-file');
const uploadStatus = ninthStage.querySelector('.jade-upload-status');
const appointmentPattern = eighthStage.querySelector('.appointment-pattern');
const silk = document.querySelector('.waves');
const galaxy = document.querySelector('.galaxy-stage');
const galaxyTrigger = galaxy.querySelector('.galaxy-trigger');
const chartPaper = sixthStage.querySelector('.chart-paper');
const backButton = document.querySelector('.page-back');
const pagePicker = document.querySelector('.page-picker');
const cityField = birthFields.elements.namedItem('city');
const cityOptions = birthFields.querySelector('datalist');
const birthStatus = birthFields.querySelector('.birth-status');
const birthInputs = [...birthFields.querySelectorAll('input')];
const birthStorageKey = 'new-mythology.birth-details.v1';
const chartPreviewKey = 'new-mythology.chart-preview';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const modelURL = new URL('./rolled-scroll.glb', import.meta.url);
const labelFont = '40px Georgia, "Times New Roman", serif';
const labels = [...birthFields.querySelectorAll('label span')].map(field => field.textContent);
const fieldWeights = [1, 1.16, .82, .95, 1.20, 1.30];
const pawU = .454;
const pawV = .366;
const clamp = value => Math.min(1, Math.max(0, value));
const ease = value => value * value * (3 - 2 * value);
let modelPromise;
let artworkPromise;
let pawPromise;
let active = false;
let openedAt;
let birthAt;
let pawAt;
let calculating = false;
let pawHover = false;
let pawHolding = false;
let pawStart;
let hitPaw = () => false;
let fallbackObserver;
let paintScrollFrame;
let restartScrollArrival;
let redrawChartPaper;
let pendingSixth;
let collageAnimations;
let pageVersion = 0;
let chartWater;
let jadeDisplay;
let jadeViewer;
let jadeJourney = 0;

const collageLayout = [
  { piece: 'leaf', left: 49, top: 41, width: 89, angle: -19 },
  { piece: 'curl', left: 30, top: 53, width: 48, angle: -13 },
  { piece: 'blue', left: 66, top: 75, width: 62, angle: -13 },
  { piece: 'ochre', left: 36, top: 71, width: 60, angle: 8 },
  { piece: 'orange', left: 65, top: 33, width: 64, angle: 7 },
  { piece: 'wine', left: 51, top: 57, width: 50, angle: -9 },
  { piece: 'sliver', left: 68, top: 60, width: 47, angle: -39 },
];

try {
  const savedBirth = JSON.parse(localStorage.getItem(birthStorageKey));
  for (const field of birthInputs) {
    if (typeof savedBirth?.[field.name] === 'string') field.value = savedBirth[field.name];
  }
} catch {
  // The form remains usable if browser storage is unavailable.
}

function connectClick(button, activate) {
  let press;
  button.addEventListener('pointerdown', event => {
    if (event.isPrimary && event.button === 0) press = { x: event.clientX, y: event.clientY };
  });
  button.addEventListener('pointercancel', () => { press = undefined; });
  button.addEventListener('click', event => {
    const start = press;
    press = undefined;
    if (button.hidden || (event.detail !== 0 && (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 9))) return;
    activate(event);
  });
}

connectClick(trigger, () => {
  openedAt = performance.now();
  stage.classList.remove('scroll-stage--restored');
  document.body.dataset.page = 'unrolled';
  stage.setAttribute('aria-label', '展开的墨白丝绸手卷');
  trigger.hidden = true;
  if (stage.classList.contains('scroll-stage--fallback')) showFallback();
  stage.dispatchEvent(new Event('scroll:unfold'));
});

connectClick(birthTrigger, event => {
  birthAt = performance.now();
  document.body.dataset.page = 'birth';
  birthTrigger.hidden = true;
  birthFields.hidden = false;
  loadCities().catch(() => {});
  if (event.detail === 0) birthFields.focus({ preventScroll: true });
  if (stage.classList.contains('scroll-stage--fallback')) showFallback();
  stage.dispatchEvent(new Event('scroll:repaint'));
});

birthFields.addEventListener('submit', event => {
  event.preventDefault();
  pressPaw();
});

function resetPaw() {
  clearTimeout(pendingSixth);
  pawAt = undefined;
  pawStart = undefined;
  pawHover = false;
  pawHolding = false;
  pawButton.disabled = false;
  pawButton.classList.remove('is-down', 'is-over', 'is-pressed');
}

function resumeScroll(instant = true) {
  stage.hidden = false;
  if (!active) openScroll();
  else if (stage.classList.contains('scroll-stage--fallback')) showFallback(instant);
  else stage.dispatchEvent(new Event('scroll:resume'));
}

function resetScrapReveals() {
  scraps.forEach(scrap => scrap.classList.remove('is-revealed'));
}

function rewindScrapPreview() {
  clearCollage();
  resetScrapReveals();
  sixthStage.scrollTop = Math.max(0, scrapTable.offsetTop - sixthStage.clientHeight);
  document.body.dataset.page = 'sixth';
}

function clearCollage() {
  collageAnimations?.forEach(animation => animation.cancel());
  collageAnimations = undefined;
  collageStage.hidden = true;
  collageContinue.hidden = true;
  collageArt.replaceChildren();
  sixthStage.classList.remove('is-collaging', 'is-zooming');
}

async function assembleCollage(instant = false) {
  if (!collageStage.hidden) return;
  document.body.dataset.page = 'seventh';
  const height = sixthStage.clientHeight;
  const pieces = collageLayout.map(({ piece, left, top, width, angle }) => {
    const original = scrapTable.querySelector(`.scrap--${piece}`);
    const source = original.getBoundingClientRect();
    const sourceStyle = getComputedStyle(original);
    const cutout = original.cloneNode(true);
    cutout.classList.remove('is-revealed');
    cutout.style.setProperty('--left', `${left}%`);
    cutout.style.setProperty('--top', `${top}%`);
    cutout.style.setProperty('--width', `${width}%`);
    cutout.style.setProperty('--turn', `${angle}deg`);
    return { cutout, source, width: original.offsetWidth, angle: sourceStyle.getPropertyValue('--turn'), opacity: sourceStyle.opacity };
  });
  collageArt.replaceChildren(...pieces.map(({ cutout }) => cutout));
  collageStage.hidden = false;
  sixthStage.classList.add('is-collaging');
  if (instant || reducedMotion.matches) {
    collageContinue.hidden = false;
    return;
  }

  const falling = pieces.map(({ cutout, source, width, angle, opacity }, index) => {
    const rest = cutout.getBoundingClientRect();
    const restX = rest.left + rest.width / 2;
    const restY = rest.top + rest.height / 2;
    const onScreen = source.bottom > 0 && source.top < height;
    const fromY = onScreen ? Math.min(source.top + source.height / 2, restY - 64) : -source.height * .55;
    const dx = source.left + source.width / 2 - restX;
    const dy = fromY - restY;
    const scale = width / cutout.offsetWidth;
    const from = `translate(${dx}px, ${dy}px) translate(-50%, -50%) rotate(${angle}) scale(${scale})`;
    const to = `translate(-50%, -50%) rotate(${cutout.style.getPropertyValue('--turn')})`;
    return cutout.animate([
      { transform: from, opacity: onScreen ? opacity : 1 },
      { transform: to, opacity: 1 },
    ], { duration: onScreen ? 690 : 900, delay: index * 105, easing: 'cubic-bezier(.46,.08,.63,1)', fill: 'both' });
  });
  collageAnimations = falling;
  await Promise.allSettled(falling.map(animation => animation.finished));
  if (collageAnimations !== falling) return;
  falling.forEach(animation => animation.cancel());
  collageAnimations = undefined;
  collageContinue.hidden = false;
}

async function zoomIntoCollage() {
  collageContinue.hidden = true;
  sixthStage.classList.add('is-zooming');
  if (!reducedMotion.matches) {
    const bounds = collageArt.getBoundingClientRect();
    const focusX = .61;
    const focusY = .33;
    const dx = sixthStage.clientWidth / 2 - bounds.left - bounds.width * focusX;
    const dy = sixthStage.clientHeight / 2 - bounds.top - bounds.height * focusY;
    const frame = (scale, progress, blur, offset) => ({
      transform: `translate(${dx * progress}px, ${dy * progress}px) scale(${scale})`,
      transformOrigin: `${focusX * 100}% ${focusY * 100}%`,
      filter: `blur(${blur}px)`,
      offset,
    });
    const camera = collageArt.animate([
      frame(1, 0, 0, 0),
      frame(3.4, .74, 0, .56),
      frame(10, 1, 19, .82),
      frame(23, 1, 68, 1),
    ], { duration: 2700, easing: 'cubic-bezier(.38,.03,.74,1)', fill: 'both' });
    const whiteout = collageWhite.animate([
      { opacity: 0 },
      { opacity: 0, offset: .79 },
      { opacity: 1 },
    ], { duration: 2700, fill: 'both' });
    const zoom = [camera, whiteout];
    collageAnimations = zoom;
    await Promise.allSettled(zoom.map(animation => animation.finished));
    if (collageAnimations !== zoom) return;
  }
  showAppointment();
}

function showAppointment() {
  resetJadeJourney();
  tenthStage.hidden = true;
  eighthStage.hidden = false;
  sixthStage.hidden = true;
  document.body.dataset.page = 'eighth';
  clearCollage();
  const visit = jadeJourney;
  loadJadeDisplay().then(viewer => {
    if (visit === jadeJourney) viewer?.show();
  });
  eighthStage.focus({ preventScroll: true });
}

function loadJadeDisplay() {
  jadeDisplay ??= import('./jade-display.js')
    .then(async ({ mountJadeDisplay }) => {
      jadeViewer = await mountJadeDisplay(jadeFigure);
      return jadeViewer;
    })
    .catch(error => console.warn('青玉盒三维预览不可用，使用渲染图。', error));
  return jadeDisplay;
}

function resetJadeJourney() {
  ++jadeJourney;
  jadeViewer?.stop();
  jadeUpload.hidden = true;
  jadeUpload.disabled = false;
  videoInput.value = '';
  uploadStatus.textContent = '';
  if (jadeFigure.parentNode !== jadeSlot) jadeSlot.append(jadeFigure);
  if (ninthStage.hidden) {
    jadeOpen.hidden = false;
    return;
  }
  jadePoster.src = 'jade-casket-display.webp';
  jadeOpen.hidden = false;
  ninthStage.hidden = true;
  ninthStage.classList.remove('is-inward', 'is-interior');
}

async function enterJade(instant = false) {
  if (jadeOpen.hidden || eighthStage.hidden) return;
  const visit = ++jadeJourney;
  jadeOpen.hidden = true;
  const viewer = await loadJadeDisplay();
  if (visit !== jadeJourney) return;

  const origin = jadeFigure.getBoundingClientRect();
  jadePoster.src = 'jade-casket-interior.webp';
  ninthStage.append(jadeFigure);
  ninthStage.hidden = false;
  if (!instant && !reducedMotion.matches) {
    requestAnimationFrame(() => {
      if (visit === jadeJourney) ninthStage.classList.add('is-inward');
    });
  }
  if (viewer) await viewer.open(origin, instant);
  if (visit !== jadeJourney) return;
  eighthStage.hidden = true;
  ninthStage.classList.add('is-interior');
  document.body.dataset.page = 'ninth';
  jadeUpload.hidden = false;
  ninthStage.focus({ preventScroll: true });
}

connectClick(jadeOpen, () => enterJade());
connectClick(jadeUpload, () => videoInput.click());
videoInput.addEventListener('change', async () => {
  const file = videoInput.files[0];
  videoInput.value = '';
  if (!file || document.body.dataset.page !== 'ninth') return;
  if (!file.size) {
    uploadStatus.textContent = '这个视频是空文件，请重新选择。';
    return;
  }
  const visit = jadeJourney;
  const version = pageVersion;
  jadeUpload.disabled = true;
  uploadStatus.textContent = '正在上传视频…';
  try {
    const response = await fetch('/api/video-upload', {
      method: 'POST',
      headers: { 'X-Video-Name': encodeURIComponent(file.name) },
      body: file,
    });
    if (!response.ok) {
      const failure = await response.json();
      throw new Error(failure.error);
    }
    const receipt = await response.json();
    try {
      sessionStorage.setItem('new-mythology.uploaded-video', JSON.stringify(receipt));
    } catch {
      // The file is already saved on the local server.
    }
    if (visit === jadeJourney && version === pageVersion) showVideoPage(receipt);
  } catch (error) {
    if (visit === jadeJourney && version === pageVersion) {
      uploadStatus.textContent = error instanceof TypeError ? '暂时无法连接上传服务，请重试。' : error.message;
      jadeUpload.disabled = false;
    }
  }
});

function recentVideoUpload() {
  try {
    return JSON.parse(sessionStorage.getItem('new-mythology.uploaded-video'));
  } catch {
    return undefined;
  }
}

const videoPageLabels = {
  tenth: '第十页 · 视频分析',
  eleventh: '第十一页 · 三维生长',
  twelfth: '第十二页 · 青玉塑形',
};

function setVideoPage(page) {
  document.body.dataset.page = page;
  tenthStage.setAttribute('aria-label', videoPageLabels[page]);
  if (page === 'eleventh') {
    tenthStage.setAttribute('aria-description', '拖动旋转，单击画面或按回车继续。');
  } else {
    tenthStage.removeAttribute('aria-description');
  }
}

tenthStage.addEventListener('video-analysis-zoom', (event) => setVideoPage(event.detail ? 'eleventh' : 'tenth'));
tenthStage.addEventListener('video-analysis-continue', () => {
  if (document.body.dataset.page !== 'eleventh') return;
  setVideoPage('twelfth');
  tenthStage.focus({ preventScroll: true });
});

function showVideoPage(receipt = recentVideoUpload(), page = 'tenth') {
  resetJadeJourney();
  eighthStage.hidden = true;
  tenthStage.hidden = false;
  setVideoPage(page);
  tenthStage.dispatchEvent(new CustomEvent('video-analysis-open', { detail: { receipt, focused: page !== 'tenth' } }));
  tenthStage.focus({ preventScroll: true });
}

function prepareScrollPreview(page) {
  const open = page !== 'scroll';
  const writing = open && page !== 'unrolled';
  openedAt = open ? -Infinity : undefined;
  birthAt = writing ? -Infinity : undefined;
  trigger.hidden = open;
  birthTrigger.hidden = true;
  birthFields.hidden = !writing;
  pawButton.hidden = true;
  birthStatus.textContent = '';
  stage.setAttribute('aria-label', open ? '展开的墨白丝绸手卷' : '墨白丝绸手卷');
}

async function jumpToPage(page) {
  const version = ++pageVersion;
  chartWater?.abort();
  resetPaw();
  let birthChart;
  if (page === 'sixth' || page === 'seventh' || page === 'eighth' || page === 'ninth') {
    try {
      const raw = Object.fromEntries(new FormData(birthFields));
      birthChart = calculateBirth(raw, await loadCities());
    } catch {
      // The preview can still open before a valid birth date has been entered.
    }
  }
  if (version !== pageVersion) return;

  if (!tenthStage.hidden && Object.hasOwn(videoPageLabels, page)) {
    setVideoPage(page);
    tenthStage.dispatchEvent(new CustomEvent('video-analysis-reset-zoom', { detail: page !== 'tenth' }));
    tenthStage.focus({ preventScroll: true });
    return;
  }

  clearCollage();
  resetJadeJourney();
  eighthStage.hidden = true;
  tenthStage.hidden = true;
  sixthStage.hidden = true;
  stage.dispatchEvent(new Event('scroll:pause'));
  fallbackObserver?.disconnect();
  stage.hidden = true;

  if (Object.hasOwn(videoPageLabels, page)) {
    silk.inert = true;
    galaxy.hidden = true;
    showVideoPage(undefined, page);
    return;
  }

  if (page === 'silk') {
    rememberChartPreview(false);
    galaxy.hidden = true;
    galaxy.classList.remove('is-visible');
    document.body.dataset.page = 'silk';
    document.dispatchEvent(new Event('myth:silk-reset'));
    return;
  }

  silk.inert = true;
  document.dispatchEvent(new Event('myth:galaxy-open'));
  if (page === 'galaxy') {
    rememberChartPreview(false);
    return;
  }
  galaxyTrigger.hidden = true;
  document.body.dataset.page = page;
  prepareScrollPreview(page);
  if (page === 'scroll' || page === 'unrolled' || page === 'birth') {
    rememberChartPreview(false);
    if (page === 'scroll') openScroll();
    else resumeScroll();
    return;
  }

  if (birthChart) renderBirth(birthChart);
  else renderEmptyChart();
  await revealSixth({ previewPage: page });
  if (version === pageVersion && (page === 'eighth' || page === 'ninth')) {
    showAppointment();
    if (page === 'ninth') enterJade(true);
  }
}

pagePicker.addEventListener('click', event => {
  const entry = event.target.closest('button[data-page]');
  if (entry) jumpToPage(entry.dataset.page);
});
new MutationObserver(() => {
  const current = document.body.dataset.page ?? 'silk';
  for (const button of pagePicker.querySelectorAll('button')) {
    if (button.dataset.page === current) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}).observe(document.body, { attributes: true, attributeFilter: ['data-page'] });

function rememberChartPreview(enabled) {
  try {
    if (enabled) sessionStorage.setItem(chartPreviewKey, '1');
    else sessionStorage.removeItem(chartPreviewKey);
  } catch {
    // The chart is usable with browser storage disabled.
  }
}

function showPreviousPage() {
  ++pageVersion;
  const page = document.body.dataset.page;
  if (page === 'twelfth') {
    setVideoPage('eleventh');
    tenthStage.focus({ preventScroll: true });
    return;
  }
  if (page === 'eleventh') {
    setVideoPage('tenth');
    tenthStage.dispatchEvent(new Event('video-analysis-reset-zoom'));
    tenthStage.focus({ preventScroll: true });
    return;
  }
  if (page === 'tenth') {
    jumpToPage('ninth');
    return;
  }
  if (page === 'ninth') {
    showAppointment();
    jadeOpen.focus({ preventScroll: true });
    return;
  }
  if (page === 'eighth') {
    resetJadeJourney();
    eighthStage.hidden = true;
    sixthStage.hidden = false;
    sixthStage.scrollTop = sixthStage.scrollHeight - sixthStage.clientHeight;
    assembleCollage(true);
    collageContinue.focus({ preventScroll: true });
    return;
  }
  if (page === 'seventh') {
    rewindScrapPreview();
    return;
  }
  const previous = { galaxy: 'silk', scroll: 'galaxy', unrolled: 'scroll', birth: 'unrolled', sixth: 'birth' }[page];
  if (!previous || (page === 'sixth' && !sixthStage.classList.contains('is-quiet'))) return;
  resetPaw();
  document.body.dataset.page = previous;

  if (page === 'sixth') {
    rememberChartPreview(false);
    sixthStage.hidden = true;
    galaxy.hidden = false;
    resumeScroll();
  } else if (page === 'birth') {
    birthAt = undefined;
    birthFields.hidden = true;
    pawButton.hidden = true;
    birthStatus.textContent = '';
    resumeScroll();
  } else if (page === 'unrolled') {
    openedAt = undefined;
    birthTrigger.hidden = true;
    stage.setAttribute('aria-label', '墨白丝绸手卷');
    resumeScroll();
  } else if (page === 'scroll') {
    stage.dispatchEvent(new Event('scroll:pause'));
    stage.hidden = true;
    document.dispatchEvent(new Event('myth:galaxy-open'));
  } else {
    galaxy.hidden = true;
    galaxy.classList.remove('is-visible');
    document.dispatchEvent(new Event('myth:silk-reset'));
  }
}

connectClick(backButton, showPreviousPage);
connectClick(collageContinue, zoomIntoCollage);
connectClick(sixthStage, () => {
  if (!collageContinue.hidden) zoomIntoCollage();
});

function updateScrapReveals() {
  if (sixthStage.hidden || scrapTable.hidden || sixthStage.classList.contains('is-zooming')) return;
  const height = sixthStage.clientHeight;
  const remaining = sixthStage.scrollHeight - height - sixthStage.scrollTop;
  if (remaining <= 2) {
    assembleCollage();
    return;
  }
  if (!collageStage.hidden) {
    if (remaining < 16) return;
    clearCollage();
  }
  const tableTop = scrapTable.offsetTop - sixthStage.scrollTop;
  if (tableTop >= height) {
    resetScrapReveals();
    document.body.dataset.page = 'sixth';
    return;
  }

  let hasVisibleScrap = false;
  let entering = 0;
  for (const scrap of scraps) {
    const bounds = scrap.getBoundingClientRect();
    if (bounds.top >= height) {
      scrap.classList.remove('is-revealed');
      continue;
    }
    const visibleHeight = Math.min(bounds.bottom, height) - Math.max(bounds.top, 0);
    if (visibleHeight < bounds.height * .16) continue;
    hasVisibleScrap = true;
    if (scrap.classList.contains('is-revealed')) continue;
    scrap.style.setProperty('--reveal-delay', `${entering++ * 260}ms`);
    scrap.classList.add('is-revealed');
  }
  document.body.dataset.page = hasVisibleScrap || tableTop <= height * .48 ? 'seventh' : 'sixth';
}

sixthStage.addEventListener('scroll', updateScrapReveals, { passive: true });
window.addEventListener('resize', updateScrapReveals);

birthFields.addEventListener('input', () => {
  for (const input of birthInputs) input.setCustomValidity('');
  birthStatus.textContent = '';
  try {
    localStorage.setItem(birthStorageKey, JSON.stringify(Object.fromEntries(new FormData(birthFields))));
  } catch {
    // A storage failure does not prevent calculation.
  }
});
cityField.addEventListener('input', async () => {
  const text = cityField.value.trim();
  cityOptions.replaceChildren();
  if (text.length < 2) return;
  try {
    const cities = await loadCities();
    if (cityField.value.trim() !== text) return;
    const options = citySuggestions(text, cities).map(name => {
      const option = document.createElement('option');
      option.value = name;
      return option;
    });
    cityOptions.replaceChildren(...options);
  } catch (error) {
    console.warn('城市索引暂时无法加载。', error);
  }
});

function preloadPaw() {
  pawPromise ??= loadPaw().catch(error => {
    console.warn('爪印浮雕加载失败。', error);
    return null;
  });
  return pawPromise;
}

const chartRows = [
  ['主星', 'Main Star', 'mainStar'],
  ['天干', 'Heavenly Stem', 'stem', 'stemElement'],
  ['地支', 'Earthly Branch', 'branch', 'branchElement'],
  ['藏干', 'Hidden Stems', 'hiddenStems'],
  ['副星', '', 'secondaryStars'],
  ['星运', '', 'lifeStage'],
  ['自坐', '', 'ownStage'],
  ['空亡', '', 'voidBranches'],
  ['纳音', '', 'naYin'],
  ['神煞', 'Symbolic Stars', 'symbolicStars'],
];

const appointmentMinistries = {
  吏: 'Personnel', 户: 'Revenue', 礼: 'Rites', 兵: 'War', 刑: 'Justice', 工: 'Works',
};
const appointmentRoleNames = {
  'FS-080': 'Jiaomu Jiao, Dragon of the Horn Mansion',
};

function renderAppointment(pillars) {
  const result = eighthStage.querySelector('.appointment-result');
  const status = eighthStage.querySelector('.appointment-status');
  delete result.dataset.role;
  result.hidden = true;
  status.hidden = false;
  status.textContent = '请先在第五页填写有效的出生信息。';
  if (!pillars) {
    renderAppointmentPattern(['study-33.png', 'study-64.png', 'study-26.png']);
    return;
  }

  try {
    // The original rules take the year, month and day pillars in this order.
    const basis = pillars.slice(0, 3);
    const { job, department, tier } = CelestialAppointment.resolve(basis);
    const ranks = { L1: 'L1', L2: 'L2', L3: 'L3', U: '未入品' };
    result.querySelector('.appointment-title').textContent = job.role;
    const englishTitle = result.querySelector('.appointment-title-en');
    englishTitle.textContent = appointmentRoleNames[job.id] ?? '';
    englishTitle.hidden = !englishTitle.textContent;
    result.querySelector('.appointment-office').textContent = `${department}部 · ${ranks[tier]}`;
    const englishOffice = result.querySelector('.appointment-office-en');
    const rank = tier === 'U' ? 'Unranked' : `Rank ${tier}`;
    englishOffice.textContent = `Ministry of ${appointmentMinistries[department]} · ${rank}`;
    const [duty, translation] = appointmentDuties[job.id] ?? [job.reason, ''];
    result.querySelector('.appointment-duty').textContent = duty;
    const englishDuty = result.querySelector('.appointment-note');
    englishDuty.textContent = translation;
    englishDuty.hidden = !englishDuty.textContent;
    result.dataset.role = job.id;
    renderAppointmentPattern(officeArt[job.id]);
    result.hidden = false;
    status.hidden = true;
  } catch (error) {
    status.textContent = '暂时无法匹配官职。';
    console.warn('天庭定职计算失败。', error);
  }
}

function renderAppointmentPattern(files) {
  const positions = [
    [17, 70, 36, -12, .40], [82, 75, 27, 13, .25], [89, 44, 24, 9, .29],
    [9, 36, 21, -14, .17], [97, 19, 20, 14, .16],
    [7, 104, 26, 8, .14], [93, 104, 24, -11, .16],
  ];
  appointmentPattern.replaceChildren(...positions.map(([x, y, size, angle, opacity], index) => {
    const image = document.createElement('img');
    image.className = 'appointment-motif';
    image.alt = '';
    image.src = `office-patterns/${files[index % files.length]}`;
    image.style.cssText = `--x:${x}%;--y:${y}%;--size:clamp(9rem,${size}vmin,33rem);--angle:${angle}deg;--ink-opacity:${opacity}`;
    return image;
  }));
}

function renderEmptyChart() {
  chart.querySelector('.bazi-record').textContent = '请先在第五页填写有效的出生信息。';
  chart.querySelector('.bazi-table').hidden = true;
  scrapCaptions.forEach(caption => caption.replaceChildren());
  renderAppointment();
}

function renderBirth(birthChart) {
  chart.querySelector('.bazi-table').hidden = false;
  const table = chart.querySelector('tbody');
  table.replaceChildren();
  for (const [name, english, key, elementKey] of chartRows) {
    const row = table.insertRow();
    const label = document.createElement('th');
    label.scope = 'row';
    label.textContent = name;
    if (english) {
      const note = document.createElement('span');
      note.lang = 'en';
      note.textContent = english;
      label.append(note);
    }
    row.append(label);
    if (elementKey) row.classList.add('bazi-glyphs');
    row.dataset.category = key;
    for (const pillar of birthChart.details) {
      const cell = row.insertCell();
      if (elementKey) {
        const glyph = document.createElement('strong');
        const element = document.createElement('small');
        glyph.textContent = pillar[key];
        element.textContent = pillar[elementKey];
        cell.append(glyph, element);
      } else if (Array.isArray(pillar[key])) {
        if (!pillar[key].length) cell.textContent = '—';
        for (const detail of pillar[key]) {
          const line = document.createElement('span');
          line.textContent = detail;
          cell.append(line);
        }
      } else cell.textContent = pillar[key];
    }
  }
  const { year, month, day, hour, minute } = birthChart.input;
  const pad = value => String(value).padStart(2, '0');
  chart.querySelector('.bazi-record').textContent = `${year}-${pad(month)}-${pad(day)} · ${pad(hour)}:${pad(minute)} · ${birthChart.city}`;

  const [yearPillar, monthPillar, dayPillar, hourPillar] = birthChart.details;
  const [yearName, monthName, , hourName] = birthChart.pillars;
  const inscriptions = [
    [dayPillar.stem],
    [`日主${dayPillar.stem}${dayPillar.stemElement}`, `生于${monthPillar.branch}月`],
    [monthPillar.branch],
    [`月柱${monthName}`],
    [dayPillar.branch],
    [`年柱${yearName}`, `纳音${yearPillar.naYin}`],
    [`时柱${hourName}`, `自坐${hourPillar.ownStage}`],
  ];
  scrapCaptions.forEach((caption, index) => {
    const ink = document.createElement('div');
    ink.className = 'scrap-ink';
    ink.append(...inscriptions[index].map(text => {
      const column = document.createElement('span');
      column.textContent = text;
      return column;
    }));
    caption.style.setProperty('--paper-mask', `url("${caption.previousElementSibling.src}")`);
    caption.replaceChildren(ink);
  });
  renderAppointment(birthChart.pillars);
}

function captureScroll() {
  const { clientWidth: width, clientHeight: height } = document.documentElement;
  const ratio = Math.min(devicePixelRatio || 1, 1.4);
  const image = document.createElement('canvas');
  image.width = Math.round(width * ratio);
  image.height = Math.round(height * ratio);
  const ctx = image.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);

  const stars = galaxy.querySelector('canvas');
  galaxy.dispatchEvent(new Event('myth:chart-capture'));
  ctx.drawImage(stars, 0, 0, width, height);
  paintScrollFrame?.();
  const rect = stage.getBoundingClientRect();
  if (canvas.hidden) {
    const scale = Math.min(rect.width / artwork.naturalWidth, rect.height / artwork.naturalHeight);
    const w = artwork.naturalWidth * scale;
    const h = artwork.naturalHeight * scale;
    if (w > 0 && h > 0) ctx.drawImage(artwork, rect.x + (rect.width - w) / 2, rect.y + (rect.height - h) / 2, w, h);
    const clip = pawButton.getBoundingClientRect();
    const preview = pawButton.querySelector('img');
    if (preview.complete && preview.naturalWidth) ctx.drawImage(preview, clip.x, clip.y, clip.width, clip.height);
  } else {
    ctx.drawImage(canvas, rect.x, rect.y, rect.width, rect.height);
  }
  for (const field of birthFields.querySelectorAll('input')) {
    const box = field.getBoundingClientRect();
    const style = getComputedStyle(field);
    ctx.fillStyle = style.color;
    ctx.font = `${style.fontSize} ${style.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(field.value, box.x + box.width / 2, box.y + box.height / 2, box.width);
    ctx.fillStyle = '#75674e73';
    ctx.fillRect(box.x, box.bottom - 1, box.width, 1);
  }
  const paw = pawButton.getBoundingClientRect();
  const origin = { x: (paw.x + paw.width / 2) / width, y: (paw.y + paw.height / 2) / height };
  return { image, origin };
}

async function revealSixth({ previewPage } = {}) {
  let snapshot;
  if (!previewPage && !reducedMotion.matches) {
    try { snapshot = captureScroll(); }
    catch (error) { console.warn('无法截取入场画面。', error); }
  }
  document.body.dataset.page = 'sixth';
  clearCollage();
  sixthStage.classList.remove('is-quiet');
  scrapTable.hidden = true;
  resetScrapReveals();
  chart.inert = true;
  sixthStage.hidden = false;
  sixthStage.scrollTop = 0;
  if (redrawChartPaper) redrawChartPaper();
  else redrawChartPaper = mountChartPaper(chartPaper);
  stage.dispatchEvent(new Event('scroll:pause'));
  fallbackObserver?.disconnect();
  stage.hidden = true;
  galaxy.hidden = true;
  if (snapshot) {
    const controller = new AbortController();
    chartWater = controller;
    await playChartWater(document.querySelector('.chart-water'), snapshot.image, snapshot.origin, controller.signal);
    if (controller.signal.aborted) return;
    chartWater = undefined;
  }
  sixthStage.classList.add('is-quiet');
  chart.inert = false;
  scrapTable.hidden = false;
  if (previewPage === 'rewind') rewindScrapPreview();
  else {
    if (previewPage === 'seventh') {
      sixthStage.scrollTop = Math.max(0, scrapTable.offsetTop - sixthStage.clientHeight * .28);
    }
    updateScrapReveals();
  }
  rememberChartPreview(!chart.querySelector('.bazi-table').hidden);
  sixthStage.focus({ preventScroll: true });
}

async function restoreChartPreview() {
  if (performance.getEntriesByType('navigation')[0]?.type !== 'reload') return;
  const version = pageVersion;
  let birthChart;
  try {
    if (sessionStorage.getItem(chartPreviewKey) !== '1') return;
    const raw = Object.fromEntries(new FormData(birthFields));
    birthChart = calculateBirth(raw, await loadCities());
  } catch {
    rememberChartPreview(false);
    return;
  }
  if (version !== pageVersion || (document.body.dataset.page && document.body.dataset.page !== 'silk')) return;

  silk.inert = true;
  document.dispatchEvent(new Event('myth:galaxy-open'));
  galaxyTrigger.hidden = true;
  prepareScrollPreview('birth');
  renderBirth(birthChart);
  await revealSixth({ previewPage: 'rewind' });
}

async function pressPaw() {
  if (pawAt !== undefined || calculating || !birthFields.reportValidity()) return;
  const visit = birthAt;
  const version = pageVersion;
  calculating = true;
  try {
    const raw = Object.fromEntries(new FormData(birthFields));
    const cities = await loadCities();
    if (version !== pageVersion || visit !== birthAt || document.body.dataset.page !== 'birth') return;
    renderBirth(calculateBirth(raw, cities));
  } catch (error) {
    if (version !== pageVersion || visit !== birthAt || document.body.dataset.page !== 'birth') return;
    const field = error.field && birthFields.elements.namedItem(error.field);
    if (field) {
      field.setCustomValidity(error.message);
      field.reportValidity();
    } else {
      birthStatus.textContent = 'The birth chart could not be calculated. Try pressing the paw again.';
      console.warn('排盘失败。', error);
    }
    return;
  } finally {
    calculating = false;
  }
  pawAt = performance.now();
  pawButton.classList.add('is-pressed');
  pawButton.disabled = true;
  stage.dispatchEvent(new Event('scroll:repaint'));
  pendingSixth = window.setTimeout(revealSixth, reducedMotion.matches ? 140 : 270);
}

pawButton.addEventListener('pointermove', event => {
  pawHover = hitPaw(event);
  pawButton.classList.toggle('is-over', pawHover);
  stage.dispatchEvent(new Event('scroll:repaint'));
});
pawButton.addEventListener('pointerleave', () => {
  pawHover = false;
  pawButton.classList.remove('is-over');
  stage.dispatchEvent(new Event('scroll:repaint'));
});
pawButton.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0 || !hitPaw(event)) return;
  pawStart = { x: event.clientX, y: event.clientY };
  pawHolding = true;
  pawButton.classList.add('is-down');
  pawButton.setPointerCapture(event.pointerId);
  stage.dispatchEvent(new Event('scroll:repaint'));
});
function releasePaw() {
  pawHolding = false;
  pawButton.classList.remove('is-down');
  stage.dispatchEvent(new Event('scroll:repaint'));
}
pawButton.addEventListener('pointerup', releasePaw);
pawButton.addEventListener('pointercancel', () => { pawStart = undefined; releasePaw(); });
pawButton.addEventListener('focus', () => stage.dispatchEvent(new Event('scroll:repaint')));
pawButton.addEventListener('blur', () => stage.dispatchEvent(new Event('scroll:repaint')));
pawButton.addEventListener('click', event => {
  const start = pawStart;
  pawStart = undefined;
  if (event.detail !== 0 && (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12)) return;
  pressPaw();
});

function paintArtwork() {
  artworkPromise ??= artwork.decode().then(() => {
    const sheet = document.createElement('canvas');
    sheet.width = artwork.naturalWidth;
    sheet.height = artwork.naturalHeight;
    const context = sheet.getContext('2d');
    context.filter = 'grayscale(1) contrast(1.08)';
    context.drawImage(artwork, 0, 0);
    return sheet;
  });
  return artworkPromise;
}

function writeInk(context, source, elapsed) {
  const { width, height } = source;
  context.font = labelFont;
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  context.fillStyle = '#fff8e4';
  const span = width * .766;
  const gap = span * .021;
  const unit = (span - gap * (labels.length - 1)) / fieldWeights.reduce((sum, value) => sum + value, 0);
  let left = width * .069;
  labels.forEach((label, index) => {
    const cell = fieldWeights[index] * unit;
    const progress = clamp((elapsed - index * .12) / .58);
    if (progress > 0) {
      const center = left + cell / 2;
      const labelWidth = context.measureText(label).width + 12;
      const baseline = height * .286 + [1,-1,2,-2,1,0][index];
      context.save();
      context.beginPath();
      context.rect(center - labelWidth / 2, baseline - 54, labelWidth * progress, 73);
      context.clip();
      context.fillText(label, center, baseline);
      context.restore();
    }
    left += cell + gap;
  });
}

async function updateFallbackArt() {
  try {
    const sheet = await paintArtwork();
    if (birthAt === undefined) {
      artwork.src = sheet.toDataURL('image/png');
      return;
    }
    const written = document.createElement('canvas');
    written.width = sheet.width;
    written.height = sheet.height;
    const context = written.getContext('2d');
    context.drawImage(sheet, 0, 0);
    writeInk(context, sheet, Infinity);
    artwork.src = written.toDataURL('image/png');
  } catch (error) {
    console.warn('卷面预览无法更新。', error);
  }
}

function preload() {
  paintArtwork().catch(() => {});
  preloadPaw();
  modelPromise ??= new GLTFLoader().loadAsync(modelURL.href)
    .then(gltf => gltf.scene)
    .catch(error => {
      console.warn('卷轴 3D 模型加载失败，使用预览图。', error);
      return null;
    });
  return modelPromise;
}

function showFallback(instant = false) {
  canvas.hidden = true;
  stage.classList.add('scroll-stage--fallback');
  stage.classList.toggle('scroll-stage--restored', instant);
  if (openedAt !== undefined) {
    fallback.hidden = true;
    updateFallbackArt();
    artwork.hidden = false;
    const place = () => {
      const { width, height } = stage.getBoundingClientRect();
      const aspect = (artwork.naturalWidth / artwork.naturalHeight) || 1.56;
      const sheetWidth = Math.min(width, height * aspect);
      const sheetHeight = sheetWidth / aspect;
      birthTrigger.style.width = `${sheetWidth}px`;
      birthTrigger.style.height = `${sheetHeight}px`;
      birthTrigger.style.transform = 'translate(-50%,-50%)';
      birthFields.style.left = '50%';
      birthFields.style.top = `${(height - sheetHeight) / 2 + sheetHeight * .22}px`;
      birthFields.style.setProperty('--form-width', `${sheetWidth * .79}px`);
      birthFields.style.setProperty('--paper-angle', '0rad');
      positionPawButton((width - sheetWidth) / 2 + sheetWidth * pawU,
        (height - sheetHeight) / 2 + sheetHeight * (1 - pawV), sheetWidth * pawWidth / 1.68,
        sheetHeight * pawHeight / .865);
    };
    if (!fallbackObserver) {
      fallbackObserver = new ResizeObserver(place);
      fallbackObserver.observe(stage);
    }
    place();
    if (birthAt !== undefined) preloadPaw().then(relief => {
      if (!relief || stage.hidden) return;
      pawButton.querySelector('img').src = relief.preview;
      hitPaw = () => true;
      pawButton.hidden = false;
    });
    const ready = () => { if (birthAt === undefined) birthTrigger.hidden = false; };
    const animation = artwork.getAnimations()[0];
    if (animation && !reducedMotion.matches) animation.finished.then(ready, ready);
    else ready();
    return;
  }
  artwork.hidden = true;
  fallback.hidden = false;
  if (instant || reducedMotion.matches) trigger.hidden = false;
  else fallback.addEventListener('animationend', () => { trigger.hidden = false; }, { once: true });
}

function positionPawButton(x, y, width, height) {
  pawButton.style.left = `${x}px`;
  pawButton.style.top = `${y}px`;
  pawButton.style.width = `${Math.max(34, width)}px`;
  pawButton.style.height = `${Math.max(42, height)}px`;
}

function addLight(scene, color, power, x, y, z) {
  const light = new DirectionalLight(color, power);
  light.position.set(x, y, z);
  scene.add(light);
  return light;
}

function buildPaper() {
  const width = 80;
  const height = 14;
  const positions = new BufferAttribute(new Float32Array((width + 1) * (height + 1) * 3), 3).setUsage(DynamicDrawUsage);
  const uv = new BufferAttribute(new Float32Array(positions.count * 2), 2).setUsage(DynamicDrawUsage);
  const colors = new BufferAttribute(new Float32Array(positions.count * 3), 3);
  const faces = [];
  for (let row = 0; row <= height; row++) {
    for (let col = 0; col <= width; col++) {
      const index = row * (width + 1) + col;
      const edge = row === 0 || row === height || col === width;
      const shade = edge ? .80 : 1;
      colors.setXYZ(index, shade, shade, shade);
      if (row < height && col < width) {
        const next = index + width + 1;
        faces.push(index, index + 1, next, index + 1, next + 1, next);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setIndex(faces);
  geometry.setAttribute('position', positions);
  geometry.setAttribute('uv', uv);
  geometry.setAttribute('color', colors);

  const material = new MeshStandardMaterial({ color: 0xbebebe, roughness: .81, side: DoubleSide, vertexColors: true });
  let paperImage;
  let inkSurface;
  let lastInk = -1;
  paintArtwork().then(sheet => {
    paperImage = sheet;
    material.map = new CanvasTexture(sheet);
    material.map.colorSpace = SRGBColorSpace;
    const lightInk = document.createElement('canvas');
    lightInk.width = sheet.width * 2;
    lightInk.height = sheet.height * 2;
    inkSurface = lightInk.getContext('2d');
    inkSurface.scale(2, 2);
    inkSurface.fillStyle = '#000';
    inkSurface.fillRect(0, 0, sheet.width, sheet.height);
    material.emissive.setHex(0xffffff);
    material.emissiveIntensity = 3.2;
    material.emissiveMap = new CanvasTexture(lightInk);
    material.emissiveMap.colorSpace = SRGBColorSpace;
    material.emissiveMap.anisotropy = 4;
    material.needsUpdate = true;
    stage.dispatchEvent(new Event('scroll:repaint'));
  }).catch(error => console.warn('手卷画心贴图加载失败。', error));

  const mesh = new Mesh(geometry, material);
  mesh.visible = false;
  mesh.frustumCulled = false;

  function update(length, radius, placement, time, flutter) {
    const curledLength = Math.min(.141, length * .32);
    const flatLength = length - curledLength;
    const curlRadius = curledLength / 5.08;
    const coverage = clamp(length / 1.68);
    for (let row = 0; row <= height; row++) {
      const v = row / height;
      for (let col = 0; col <= width; col++) {
        const u = col / width;
        const station = length * u;
        const bend = Math.max(0, station - flatLength) / Math.max(curledLength, .0001) * 5.08;
        const distance = Math.min(flatLength, station) + curlRadius * Math.sin(bend);
        const lift = curlRadius * (1 - Math.cos(bend));
        const leavingRoll = (radius + .0025) * Math.exp(-((distance / .155) ** 2));
        const wave = Math.sin(u * Math.PI) * (.011 + flutter * .024) * Math.sin(u * 7 + v * 2.5 - time);
        const edgeRipple = (.002 + flutter * .004) * Math.sin(u * 16 + v * 10 - time) * u;
        const index = row * (width + 1) + col;
        positions.setXYZ(index, placement + distance, (v - .5) * .865 + edgeRipple, leavingRoll + lift + wave);
        uv.setXY(index, 1 - (1 - u) * coverage, v);
      }
    }
    positions.needsUpdate = true;
    uv.needsUpdate = true;
    geometry.computeVertexNormals();
  }
  function write(now) {
    if (!inkSurface) return;
    if (birthAt === undefined) {
      if (lastInk < 0) return;
      inkSurface.fillStyle = '#000';
      inkSurface.fillRect(0, 0, paperImage.width, paperImage.height);
      material.emissiveMap.needsUpdate = true;
      lastInk = -1;
      return;
    }
    const elapsed = reducedMotion.matches ? 1.2 : Math.min(1.2, (now - birthAt) * .001);
    if (elapsed > lastInk && (elapsed - lastInk >= .045 || elapsed === 1.2)) {
      inkSurface.fillStyle = '#000';
      inkSurface.fillRect(0, 0, paperImage.width, paperImage.height);
      writeInk(inkSurface, paperImage, elapsed);
      material.emissiveMap.needsUpdate = true;
      lastInk = elapsed;
    }
  }

  function pointAt(out, u, v) {
    const column = Math.min(width - 1, Math.floor(u * width));
    const row = Math.min(height - 1, Math.floor(v * height));
    const start = row * (width + 1) + column;
    const next = start + width + 1;
    const dx = u * width - column;
    const dy = v * height - row;
    function read(component) {
      return (positions.getComponent(start, component) * (1 - dx) + positions.getComponent(start + 1, component) * dx) * (1 - dy)
        + (positions.getComponent(next, component) * (1 - dx) + positions.getComponent(next + 1, component) * dx) * dy;
    }
    return out.set(read(0), read(1), read(2));
  }
  return { mesh, update, write, pointAt };
}

function animate(model) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.55));

  const scene = new Scene();
  const camera = new PerspectiveCamera(28, 1, .1, 30);
  const pose = new Group();
  const wrap = model.getObjectByName('连续纸卷与绢面');
  const paper = buildPaper();
  pose.add(model);
  pose.add(paper.mesh);
  scene.add(pose);
  const key = addLight(scene, 0xf7f9ff, 2.25, -2.7, 3.6, 4.1);
  const edge = addLight(scene, 0xe7edff, 2.45, 2.4, 2.2, -3.4);
  const fill = addLight(scene, 0xffffff, .78, 2.5, -.9, 3.2);
  const ambient = new AmbientLight(0xf1f1f1, .48);
  scene.add(ambient);

  let start = performance.now();
  const duration = 3.8;
  const unfoldDuration = 3.3;
  const top = new Vector3();
  const bottom = new Vector3();
  const left = new Vector3();
  const right = new Vector3();
  const pawCenter = new Vector3();
  const projectedPaw = new Vector3();
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  let relief;
  let pressure = 0;
  let rimLight = 0;
  let lastPaint = start;
  let viewportWidth;
  let viewportHeight;
  let raf;

  preloadPaw().then(model => {
    if (!model || stage.classList.contains('scroll-stage--fallback')) return;
    relief = model;
    pose.add(relief.group);
    hitPaw = event => {
      if (!relief.group.visible) return false;
      const rect = canvas.getBoundingClientRect();
      pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
      raycaster.setFromCamera(pointer, camera);
      return raycaster.intersectObjects(relief.hitMeshes, false).length > 0;
    };
    stage.dispatchEvent(new Event('scroll:repaint'));
  });

  function positionTrigger() {
    pose.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    top.set(0, .485, 0).applyMatrix4(pose.matrixWorld).project(camera);
    bottom.set(0, -.485, 0).applyMatrix4(pose.matrixWorld).project(camera);
    const lengthX = (top.x - bottom.x) * viewportWidth / 2;
    const lengthY = (top.y - bottom.y) * viewportHeight / 2;
    const length = Math.hypot(lengthX, lengthY);
    trigger.style.left = `${(1 + (top.x + bottom.x) / 2) * 50}%`;
    trigger.style.top = `${(1 - (top.y + bottom.y) / 2) * 50}%`;
    trigger.style.height = `${length}px`;
    trigger.style.width = `${Math.max(32, length * .245)}px`;
    trigger.style.transform = `translate(-50%,-50%) rotate(${Math.atan2(lengthX, lengthY)}rad)`;
    trigger.hidden = false;
  }

  function paperPoint(point, x, y, z) {
    point.set(x, y, z).applyMatrix4(pose.matrixWorld).project(camera);
    point.x = (1 + point.x) * viewportWidth / 2;
    point.y = (1 - point.y) * viewportHeight / 2;
  }

  function positionBirth() {
    if (birthAt === undefined) {
      paperPoint(left, -.91, 0, .034);
      paperPoint(right, .742, 0, .034);
      paperPoint(top, -.092, .427, .021);
      paperPoint(bottom, -.092, -.427, .021);
      birthTrigger.style.left = `${(left.x + right.x) / 2}px`;
      birthTrigger.style.top = `${(left.y + right.y) / 2}px`;
      birthTrigger.style.width = `${Math.hypot(right.x - left.x, right.y - left.y)}px`;
      birthTrigger.style.height = `${Math.hypot(bottom.x - top.x, bottom.y - top.y)}px`;
      birthTrigger.style.transform = `translate(-50%,-50%) rotate(${Math.atan2(right.y - left.y, right.x - left.x)}rad)`;
      birthTrigger.hidden = false;
    }
    paperPoint(left, -.724, .245, .031);
    paperPoint(right, .563, .245, .015);
    birthFields.style.left = `${(left.x + right.x) / 2}px`;
    birthFields.style.top = `${(left.y + right.y) / 2}px`;
    birthFields.style.setProperty('--form-width', `${Math.hypot(right.x - left.x, right.y - left.y)}px`);
    birthFields.style.setProperty('--paper-angle', `${Math.atan2(right.y - left.y, right.x - left.x)}rad`);
  }

  function placeRelief(dt) {
    if (!relief) return;
    if (birthAt === undefined) {
      relief.group.visible = false;
      pressure = 0;
      rimLight = 0;
      return;
    }
    const wantPress = pawHolding || pawAt !== undefined;
    const wantLight = pawHover || pawButton.matches(':focus-visible');
    const settle = reducedMotion.matches ? 1 : 1 - Math.exp(-dt * 16);
    pressure += ((wantPress ? 1 : 0) - pressure) * settle;
    rimLight += ((wantLight && pawAt === undefined ? 1 : 0) - rimLight) * settle;

    paper.pointAt(pawCenter, pawU, pawV);
    relief.group.visible = true;
    relief.group.position.set(pawCenter.x, pawCenter.y, pawCenter.z + .0025 - .007 * pressure);
    relief.group.scale.set(1 - .019 * pressure, 1 - .019 * pressure, 1 - .81 * pressure);
    relief.light(rimLight);

    pose.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    const front = pawCenter.z + .022;
    paperPoint(projectedPaw, pawCenter.x, pawCenter.y, front);
    paperPoint(left, pawCenter.x - pawWidth * .5, pawCenter.y, front);
    paperPoint(right, pawCenter.x + pawWidth * .5, pawCenter.y, front);
    paperPoint(top, pawCenter.x, pawCenter.y + pawHeight * .5, front);
    paperPoint(bottom, pawCenter.x, pawCenter.y - pawHeight * .5, front);
    positionPawButton(projectedPaw.x, projectedPaw.y, Math.hypot(right.x - left.x, right.y - left.y),
      Math.hypot(bottom.x - top.x, bottom.y - top.y));
    pawButton.hidden = false;
  }

  function paint(now) {
    const dt = Math.min(.048, Math.max(0, (now - lastPaint) * .001));
    lastPaint = now;
    const elapsed = (now - start) * .001;
    const time = reducedMotion.matches ? 1 : Math.min(1, elapsed / duration);
    const arrival = 1 - (1 - time) ** 2.55;
    const focus = time * time * (3 - 2 * time);
    const drift = reducedMotion.matches ? 0 : Math.max(0, elapsed - duration);
    const portraitDistance = Math.max(0, .68 - camera.aspect) * .95;
    const opening = openedAt !== undefined;
    const progress = opening ? (reducedMotion.matches ? 1 : clamp((now - openedAt) * .001 / unfoldDuration)) : 0;
    const orient = ease(clamp(progress / .63));
    const feed = ease(clamp((progress - .09) / .91));
    const pull = 1.68 * feed;
    const wideDistance = Math.max(3.05, 3.76 / camera.aspect);
    const closedDistance = 10.7 - arrival * 8.45 + portraitDistance;

    camera.position.set(0, .05, closedDistance + (wideDistance - closedDistance) * ease(progress));
    camera.lookAt(0, 0, 0);
    pose.position.set(-.38 * (1 - arrival), .23 * (1 - arrival) + (.020 - .010 * orient) * Math.sin(drift * 1.05), 0);
    pose.rotation.set(.40 + .12 * (1 - arrival) - .27 * orient,
      (.24 + 1.16 * (1 - arrival) + .095 * Math.sin(drift * .68)) * (1 - orient) - .045 * orient,
      -.25 - .28 * (1 - arrival) + .215 * orient + .025 * (1 - orient) * Math.sin(drift * .82));
    if (opening) {
      const radius = .1076 - .025 * feed;
      model.position.x = -.50 * pull;
      model.rotation.y = pull / .100;
      if (wrap) wrap.scale.set(radius / .1076, 1, radius / .1076);
      paper.mesh.visible = pull > .015;
      if (paper.mesh.visible) paper.update(pull, radius, model.position.x, elapsed, Math.sin(progress * Math.PI));
    } else {
      model.position.x = 0;
      model.rotation.y = 0;
      if (wrap) wrap.scale.set(1, 1, 1);
      paper.mesh.visible = false;
    }
    key.intensity = .07 + 2.85 * focus;
    edge.intensity = .10 + 2.65 * focus;
    fill.intensity = .06 + .82 * focus;
    ambient.intensity = .11 + .49 * focus;
    canvas.style.opacity = String(Math.min(1, focus * 1.21));
    canvas.style.filter = time < 1 ? `blur(${((1 - focus) * 13).toFixed(2)}px)` : 'none';
    paper.write(now);
    if (progress >= 1 || birthAt === undefined) placeRelief(dt);
    renderer.render(scene, camera);
    stage.classList.toggle('scroll-stage--settled', time >= 1);
    stage.classList.toggle('scroll-stage--unrolled', opening && progress >= 1);
    if (!opening && time >= 1) positionTrigger();
    if (opening && progress >= 1) positionBirth();
  }

  function resize() {
    const { width, height } = stage.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    viewportWidth = width;
    viewportHeight = height;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    paint(performance.now());
  }

  function tick(now) {
    raf = undefined;
    if (stage.hidden) return;
    paint(now);
    raf = reducedMotion.matches ? undefined : requestAnimationFrame(tick);
  }

  const resizeObserver = new ResizeObserver(resize);
  const repaintIfIdle = () => {
    if (reducedMotion.matches && !stage.hidden) paint(performance.now());
  };
  stage.addEventListener('scroll:repaint', repaintIfIdle);
  stage.addEventListener('scroll:unfold', () => {
    if (reducedMotion.matches) paint(performance.now());
  });
  const pause = () => {
    if (raf !== undefined) cancelAnimationFrame(raf);
    raf = undefined;
  };
  const resume = () => {
    if (stage.hidden) return;
    resize();
    if (raf === undefined && !reducedMotion.matches) raf = requestAnimationFrame(tick);
  };
  const onMotionChange = () => {
    pause();
    resume();
  };
  const stop = () => {
    pause();
    resizeObserver.disconnect();
    reducedMotion.removeEventListener('change', onMotionChange);
    stage.removeEventListener('scroll:repaint', repaintIfIdle);
    stage.removeEventListener('scroll:pause', pause);
    stage.removeEventListener('scroll:resume', resume);
  };
  stage.addEventListener('scroll:pause', pause);
  stage.addEventListener('scroll:resume', resume);
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    stop();
    showFallback();
  }, { once: true });
  reducedMotion.addEventListener('change', onMotionChange);
  resizeObserver.observe(stage);
  paintScrollFrame = () => paint(performance.now());
  restartScrollArrival = () => { start = performance.now(); };
  resume();
}

async function openScroll() {
  if (active) {
    restartScrollArrival?.();
    stage.classList.remove('scroll-stage--restored');
    resumeScroll(false);
    return;
  }
  active = true;
  stage.hidden = false;
  const model = await preload();
  if (!model) {
    showFallback();
    return;
  }
  try {
    animate(model);
  } catch (error) {
    console.warn('无法初始化卷轴 WebGL 预览。', error);
    showFallback();
  }
}

document.addEventListener('myth:galaxy-open', preload, { once: true });
document.addEventListener('myth:scroll-open', openScroll);
if (document.body.dataset.page === 'galaxy') preload();
if (document.body.dataset.page === 'scroll') openScroll();
restoreChartPreview();
