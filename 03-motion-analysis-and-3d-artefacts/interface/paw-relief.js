import {
  BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, Group, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, SRGBColorSpace
} from './vendor/scroll-three.js';

export const pawWidth = .25;
export const pawHeight = pawWidth * 982 / 802;
const crop = { x: 151, y: 177, width: 802, height: 982 };
const tips = [[281,500],[488,276],[622,247],[849,501]];
const pads = [[286,733],[476,541],[642,509],[838,697],[560,944]];
const samples = 72;
const clamp = value => Math.min(1, Math.max(0, value));

function drawSource(image) {
  const canvas = document.createElement('canvas');
  canvas.width = 240;
  canvas.height = Math.round(canvas.width * crop.height / crop.width);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
  const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
  const ink = new Float32Array(canvas.width * canvas.height);
  for (let i = 0; i < ink.length; i++) {
    const pixel = i * 4;
    ink[i] = 1 - imageData.data[pixel] / 255;
    const charcoal = 112 - ink[i] * 52;
    imageData.data[pixel] = charcoal + 3;
    imageData.data[pixel + 1] = charcoal + 1;
    imageData.data[pixel + 2] = charcoal - 1;
  }
  context.putImageData(imageData, 0, 0);
  return { canvas, ink };
}

function contours(source) {
  const { width, height } = source.canvas;
  function darkness(x, y) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    return ix >= 0 && ix < width && iy >= 0 && iy < height ? source.ink[iy * width + ix] : 0;
  }
  return [...pads, ...tips].map(([x, y], part) => {
    const cx = (x - crop.x) * width / crop.width;
    const cy = (y - crop.y) * height / crop.height;
    const cutoff = part < pads.length ? .42 : .44;
    const distances = Array.from({ length: samples }, (_, i) => {
      const angle = i * Math.PI * 2 / samples;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      let radius = 2;
      while (radius < 115) {
        const distance = radius + 2;
        if (darkness(cx + radius * dx, cy + radius * dy) < cutoff &&
            darkness(cx + distance * dx, cy + distance * dy) < cutoff) break;
        radius += .7;
      }
      return radius;
    });
    const points = distances.map((radius, i) => {
      const angle = i * Math.PI * 2 / samples;
      const length = (.29 * distances[(i + samples - 1) % samples] + .42 * radius + .29 * distances[(i + 1) % samples]);
      return [length * Math.cos(angle), length * Math.sin(angle)];
    });
    return { cx, cy, points, depth: part < pads.length ? 1 : .62 };
  });
}

function containGeometry(source, part, halo = false) {
  const {width, height} = source.canvas;
  const positions = [];
  const uv = [];
  const colors = [];
  const indices = [];
  const rings = halo
    ? [[.96,.025,0],[1.04,.024,.43],[1.15,.021,.15],[1.26,.018,0]]
    : [[.90,0],[.99,.005],[1,.016],[.98,.024],[.90,.032],[.64,.038],[.32,.040],[.01,.041]];

  for (const [size, z, alpha] of rings) {
    for (const [dx, dy] of part.points) {
      const u = (part.cx + dx * size) / width;
      const v = 1 - (part.cy + dy * size) / height;
      positions.push((u - .5) * pawWidth, (v - .5) * pawHeight, z * part.depth);
      uv.push(u, v);
      if (halo) colors.push(1,1,1,alpha);
    }
  }

  const geometry = new BufferGeometry();
  for (let ring = 0; ring < rings.length - 1; ring++) {
    const start = indices.length;
    for (let i = 0; i < samples; i++) {
      const a = ring * samples + i;
      const b = ring * samples + (i + 1) % samples;
      indices.push(a, a + samples, b, b, a + samples, b + samples);
    }
    if (!halo) geometry.addGroup(start, indices.length - start, ring === 2 || ring === 3 ? 1 : 0);
  }
  if (!halo) {
    const start = indices.length;
    const last = (rings.length - 1) * samples;
    for (let i = 1; i < samples - 1; i++) indices.push(last, last + i + 1, last + i);
    geometry.addGroup(start, indices.length - start, 0);
  }
  geometry.setIndex(indices);
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  if (halo) geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 4));
  geometry.computeVertexNormals();
  return geometry;
}

export async function loadPaw() {
  const image = new Image();
  image.src = new URL('./paw-print.jpg', import.meta.url).href;
  await image.decode();
  const source = drawSource(image);
  const outline = contours(source);
  const texture = new CanvasTexture(source.canvas);
  texture.colorSpace = SRGBColorSpace;

  const face = new MeshStandardMaterial({ map: texture, color: 0xc3beb4, roughness: .62, metalness: .12, side: DoubleSide });
  const edge = new MeshStandardMaterial({ color: 0x615d53, roughness: .43, metalness: .12, emissive: 0xfffcf4, emissiveIntensity: 0, side: DoubleSide });
  const glow = new MeshBasicMaterial({ color: 0xfffdf5, vertexColors: true, side: DoubleSide, transparent: true, opacity: 0, depthWrite: false });
  const group = new Group();
  const hitMeshes = [];
  const auraMeshes = [];
  for (const part of outline) {
    const relief = new Mesh(containGeometry(source, part), [face, edge]);
    const aura = new Mesh(containGeometry(source, part, true), glow);
    aura.renderOrder = 2;
    auraMeshes.push(aura);
    hitMeshes.push(relief);
    group.add(relief, aura);
  }
  group.visible = false;

  const silhouette = document.createElement('canvas');
  silhouette.width = source.canvas.width;
  silhouette.height = source.canvas.height;
  const context = silhouette.getContext('2d');
  for (const {cx, cy, points} of outline) {
    context.beginPath();
    points.forEach(([x,y], index) => {
      if (index) context.lineTo(cx + x, cy + y);
      else context.moveTo(cx + x, cy + y);
    });
    context.closePath();
    context.fill();
  }
  context.globalCompositeOperation = 'source-in';
  context.drawImage(source.canvas, 0, 0);

  return {
    group, hitMeshes, preview: silhouette.toDataURL('image/png'),
    light(amount) {
      edge.emissiveIntensity = 2.0 * clamp(amount);
      glow.opacity = .70 * clamp(amount);
      for (const aura of auraMeshes) aura.visible = amount > .01;
    }
  };
}
