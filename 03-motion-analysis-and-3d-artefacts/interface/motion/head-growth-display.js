import {
  ACESFilmicToneMapping, AmbientLight, BufferAttribute, BufferGeometry, DirectionalLight, DoubleSide,
  GLTFLoader, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, PMREMGenerator, RoomEnvironment, Scene,
  SRGBColorSpace, Vector3, WebGLRenderer,
} from '../vendor/scroll-three.js';
import { calculateHeadGrowth, resampleHeadGrowth } from './growth-rules/head-growth.mjs';
import { calculateTailGrowth, resampleTailGrowth } from './growth-rules/tail-growth.mjs';
import { calculateLegGrowth, resampleLegGrowth } from './growth-rules/leg-growth.mjs';
import { calculateWaistGrowth, ripplesForWaist } from './growth-rules/waist-growth.mjs';
import { calculatePawGrowth, grainsForPaw } from './growth-rules/paw-growth.mjs';

const HEAD_SHEET_ACROSS = 14;
const HEAD_SHEET_PERIMETER = HEAD_SHEET_ACROSS * 2 + 2;
const CROWN_RING_COUNT = 61;
const CONTACT_CELL = .17;
const CONTACT_GAP = .025;

function cellKey(x, y) {
  return (y + 128) * 256 + x + 128;
}

function triangleCells(vertices, i, j, k, visit) {
  const x0 = Math.floor(Math.min(vertices[i], vertices[j], vertices[k]) / CONTACT_CELL);
  const x1 = Math.floor(Math.max(vertices[i], vertices[j], vertices[k]) / CONTACT_CELL);
  const y0 = Math.floor(Math.min(vertices[i + 1], vertices[j + 1], vertices[k + 1]) / CONTACT_CELL);
  const y1 = Math.floor(Math.max(vertices[i + 1], vertices[j + 1], vertices[k + 1]) / CONTACT_CELL);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) visit(x, y);
  }
}

// Clip an actual sheet triangle to a projected cell before taking its rear depth.
// The white surface never moves after a section of it has grown.
function clipContactPolygon(points, axis, boundary, side) {
  const clipped = [];
  let a = points.at(-1);
  for (const b of points) {
    const aInside = side * (a[axis] - boundary) >= 0;
    const bInside = side * (b[axis] - boundary) >= 0;
    if (aInside !== bInside) {
      const t = (boundary - a[axis]) / (b[axis] - a[axis]);
      clipped.push(a.map((value, i) => value + (b[i] - value) * t));
    }
    if (bInside) clipped.push(b);
    a = b;
  }
  return clipped;
}

function mergeContactCells(target, update) {
  for (const [cell, contact] of update) {
    if (!target.has(cell) || contact.depth < target.get(cell).depth) target.set(cell, contact);
  }
}

function sheetContactBatches(pieces) {
  const result = [];
  for (const { geometry, stops } of pieces) {
    const positions = geometry.getAttribute('position').array;
    const indices = geometry.getIndex().array;
    let start = 0;
    for (const [row, stop] of stops.entries()) {
      const previous = Math.max(0, row - 4) * HEAD_SHEET_PERIMETER * 3;
      const current = (row + 1) * HEAD_SHEET_PERIMETER * 3;
      const dx = positions[current] - positions[previous];
      const dy = positions[current + 1] - positions[previous + 1];
      const travel = Math.max(.14, Math.hypot(dx, dy));
      const vx = dx / travel;
      const vy = dy / travel;
      const cells = new Map();
      for (let m = start; m < stop.count; m += 3) {
        const i = 3 * indices[m];
        const j = 3 * indices[m + 1];
        const k = 3 * indices[m + 2];
        const triangle = [i, j, k].map(vertex => Array.from(positions.subarray(vertex, vertex + 3)));
        triangleCells(positions, i, j, k, (x, y) => {
          let overlap = clipContactPolygon(triangle, 0, x * CONTACT_CELL, 1);
          overlap = clipContactPolygon(overlap, 0, (x + 1) * CONTACT_CELL, -1);
          overlap = clipContactPolygon(overlap, 1, y * CONTACT_CELL, 1);
          overlap = clipContactPolygon(overlap, 1, (y + 1) * CONTACT_CELL, -1);
          if (!overlap.length) return;
          const depth = Math.min(...overlap.map(point => point[2]));
          const key = cellKey(x, y);
          if (!cells.has(key) || depth < cells.get(key).depth) cells.set(key, { depth, vx, vy });
        });
      }
      result.push({ time: stop.time, cells });
      start = stop.count;
    }
  }
  return result.sort((a, b) => a.time - b.time);
}

function triangleLimit(cells, positions, i, j, k) {
  let limit;
  triangleCells(positions, i, j, k, (x, y) => {
    const candidate = cells.get(cellKey(x, y));
    if (candidate && (!limit || candidate.depth < limit.depth)) limit = candidate;
  });
  return limit;
}

function sheetGeometry(run) {
  const rows = resampleHeadGrowth(run);
  const points = rows.map(({x, y, z}) => new Vector3(x, y, z));
  const positions = [];
  const indices = [];
  const stops = [];
  const across = HEAD_SHEET_ACROSS;
  const perimeter = HEAD_SHEET_PERIMETER;

  for (const [i, row] of rows.entries()) {
    const tangent = points[Math.min(i + 1, rows.length - 1)].clone()
      .sub(points[Math.max(i - 1, 0)]).normalize();
    const cross = new Vector3(0, 0, 1).cross(tangent);
    if (cross.lengthSq() < .0001) cross.set(1, 0, 0);
    cross.normalize().applyAxisAngle(tangent, row.twist);
    const normal = tangent.clone().cross(cross).normalize();
    for (const side of [1, -1]) {
      for (let j = 0; j <= across; j += 1) {
        const u = side * (2 * j / across - 1);
        const cupping = row.width * row.bend * (1 - u * u);
        const edge = .44 + .56 * (1 - u * u);
        const point = points[i].clone().addScaledVector(cross, u * row.width)
          .addScaledVector(normal, cupping + side * row.thickness * edge / 2);
        positions.push(point.x, point.y, point.z);
      }
    }
    if (!i) continue;
    const base = (i - 1) * perimeter;
    for (let j = 0; j < perimeter; j += 1) {
      const next = (j + 1) % perimeter;
      indices.push(base + j, base + perimeter + j, base + next,
        base + next, base + perimeter + j, base + perimeter + next);
    }
    stops.push({ time: row.time, count: indices.length });
  }
  // Seal the ends of the finite-thickness sheet.
  const last = (rows.length - 1) * perimeter;
  for (let i = 0; i < across; i += 1) {
    const a = 2 * across + 1 - i;
    indices.push(i, a, i + 1, i + 1, a, a - 1);
    indices.push(last + i, last + i + 1, last + a, last + i + 1, last + a - 1, last + a);
  }
  stops.at(-1).count = indices.length;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.setDrawRange(0, 0);
  return { geometry, stops };
}

function wireGeometry(run) {
  const rows = resampleTailGrowth(run);
  const points = rows.map(({x, y, z}) => new Vector3(x, y, z));
  const positions = [];
  const indices = [];
  const stops = [];
  const sides = 12;
  const normal = new Vector3(0, 0, 1);
  for (const [i, row] of rows.entries()) {
    const tangent = points[Math.min(i + 1, points.length - 1)].clone()
      .sub(points[Math.max(0, i - 1)]).normalize();
    normal.addScaledVector(tangent, -normal.dot(tangent));
    if (normal.lengthSq() < .0001) normal.set(1, 0, 0).cross(tangent);
    normal.normalize();
    const binormal = tangent.clone().cross(normal);
    for (let j = 0; j < sides; j += 1) {
      const angle = j * 2 * Math.PI / sides;
      const point = points[i].clone().addScaledVector(normal, row.radius * Math.cos(angle))
        .addScaledVector(binormal, row.radius * Math.sin(angle));
      positions.push(point.x, point.y, point.z);
    }
    if (!i) continue;
    const base = (i - 1) * sides;
    for (let j = 0; j < sides; j += 1) {
      const next = (j + 1) % sides;
      indices.push(base + j, base + next, base + sides + j,
        base + next, base + sides + next, base + sides + j);
    }
    stops.push({time: row.time, count: indices.length});
  }
  const end = (rows.length - 1) * sides;
  for (let j = 1; j < sides - 1; j += 1) {
    indices.push(0, j + 1, j, end, end + j, end + j + 1);
  }
  stops.at(-1).count = indices.length;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.setDrawRange(0, 0);
  return {geometry, stops};
}

function legGeometry(run) {
  const rows = resampleLegGrowth(run);
  const across = 14;
  const ring = (across + 1) * 2;
  const section = ring * 2;
  const positions = [];
  const indices = [];
  const stops = [];
  for (const [i, row] of rows.entries()) {
    const cos = Math.cos(row.roll);
    const sin = Math.sin(row.roll);
    const intervals = [[-1, -row.opening], [row.opening, 1]];
    for (const [strip, [left, right]] of intervals.entries()) {
      for (const face of [1, -1]) {
        for (let j = 0; j <= across; j += 1) {
          const unit = face === 1 ? j / across : 1 - j / across;
          const u = left + (right - left) * unit;
          const width = u * row.spread;
          const edge = strip === 0 ? unit : 1 - unit;
          const openingEdge = (1 - Math.exp(-row.opening * 9)) * edge ** 3;
          const thickness = row.thickness * (.27 + .73 * Math.sqrt(Math.max(0, 1 - u * u)))
            * (1 - .58 * openingEdge);
          const surface = row.curl * (1 - u * u) + row.rim * u * u * u + face * thickness / 2;
          positions.push(row.x + cos * width - sin * surface, row.y,
            row.z + sin * width + cos * surface);
        }
      }
      if (!i) continue;
      const base = (i - 1) * section + strip * ring;
      for (let j = 0; j < ring; j += 1) {
        const sharedEdge = j === (strip === 0 ? across : ring - 1);
        if (sharedEdge && row.opening < .001 && rows[i - 1].opening < .001) continue;
        const next = (j + 1) % ring;
        indices.push(base + j, base + section + j, base + next,
          base + next, base + section + j, base + section + next);
      }
    }
    if (i) stops.push({time: row.time, count: indices.length});
  }
  // Close the thickness at both ends of each measured interval.
  const last = (rows.length - 1) * section;
  for (const base of [0, ring]) {
    for (let j = 0; j < across; j += 1) {
      const a = base + j;
      const b = base + ring - 1 - j;
      indices.push(a, b, a + 1, a + 1, b, b - 1);
      indices.push(last + a, last + a + 1, last + b, last + a + 1, last + b - 1, last + b);
    }
  }
  stops.at(-1).count = indices.length;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.setDrawRange(0, 0);
  return {geometry, stops};
}

function waistRipples(pulse, clipDuration, material) {
  const sides = 144;
  const across = 12;
  return ripplesForWaist(pulse, clipDuration).map(ripple => {
    const positions = [];
    const colors = [];
    const indices = [];
    for (let i = 0; i < sides; i += 1) {
      const angle = i * 2 * Math.PI / sides;
      const distortion = 1 + pulse.eccentricity * Math.cos(2 * angle - pulse.angle) +
        .015 * Math.sin(3 * angle + pulse.angle);
      const crest = 1 + .36 * Math.sin(angle + pulse.angle) + .16 * Math.cos(3 * angle);
      const taper = .61 + .39 * (.5 + .5 * Math.cos(2 * angle + pulse.angle));
      const sheen = .25 + .75 * (.5 + .5 * Math.sin(angle - pulse.angle + ripple.radius)) ** 1.6;
      for (let j = 0; j < across; j += 1) {
        const section = j * 2 * Math.PI / across;
        const radius = ripple.radius * distortion + .5 * ripple.width * taper * Math.cos(section);
        const height = ripple.height * crest * Math.sin(section) * (Math.sin(section) < 0 ? .42 : 1);
        positions.push(radius * Math.cos(angle), height, radius * Math.sin(angle) * pulse.skew);
        colors.push(sheen * .88, sheen * .96, sheen);
        const a = i * across + j;
        const b = i * across + (j + 1) % across;
        const c = ((i + 1) % sides) * across + j;
        const d = ((i + 1) % sides) * across + (j + 1) % across;
        indices.push(a, b, c, b, d, c);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.setDrawRange(0, 0);
    const ringMaterial = material.clone();
    ringMaterial.opacity = ripple.opacity;
    const mesh = new Mesh(geometry, ringMaterial);
    mesh.position.set(pulse.x, pulse.y, pulse.z);
    mesh.rotation.y = pulse.angle;
    mesh.rotation.x = pulse.tilt;
    return {
      part: 'waist', geometry, mesh, ringMaterial,
      stops: [{time: ripple.born, count: indices.length}],
      update(time) {
        const progress = time >= clipDuration ? 1 :
          Math.max(0, Math.min(1, (time - ripple.born) / ripple.travelTime));
        const expanse = .135 + .865 * (1 - (1 - progress) ** 2.4);
        mesh.scale.set(expanse, .58 + .42 * Math.sin(Math.PI * progress * .60), expanse);
      },
    };
  });
}

function pawGeometry(prints, clipDuration) {
  const grains = prints.flatMap(grainsForPaw).sort((a, b) => a.born - b.born);
  const positions = [];
  const colors = [];
  const indices = [];
  const stops = [];
  const octahedron = [[1, 0, 0], [-1, 0, 0], [0, .78, 0], [0, -.78, 0], [0, 0, 1], [0, 0, -1]];
  const faces = [2, 4, 0, 2, 1, 4, 2, 5, 1, 2, 0, 5, 3, 0, 4, 3, 4, 1, 3, 1, 5, 3, 5, 0];
  for (const [i, grain] of grains.entries()) {
    for (const [x, y, z] of octahedron) {
      positions.push(grain.x + x * grain.size, grain.y + y * grain.size, grain.z + z * grain.size);
      const shade = grain.light * (.71 + .29 * (y + .78) / 1.56);
      colors.push(shade * .99, shade * .87, shade * .67);
    }
    for (const vertex of faces) indices.push(i * octahedron.length + vertex);
    stops.push({time: Math.min(grain.born, clipDuration), count: indices.length});
  }
  const geometry = new BufferGeometry();
  const attribute = new BufferAttribute(new Float32Array(positions), 3);
  geometry.setAttribute('position', attribute);
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.setIndex(indices);
  geometry.setDrawRange(0, 0);
  // A grain settles into its own measured imprint. Other parts still use the
  // same clock and keep their geometry untouched.
  let previousTime = -Infinity;
  function update(time) {
    let moved = false;
    for (const [i, grain] of grains.entries()) {
      const age = time - grain.born;
      if (age < 0) break;
      if (time >= previousTime && previousTime >= grain.born + grain.settle) continue;
      const fraction = time >= clipDuration ? 0 : Math.max(0, 1 - age / grain.settle);
      const weight = fraction * fraction;
      const x = weight * grain.driftX;
      const y = weight * grain.driftY;
      const z = weight * grain.driftZ;
      for (let j = 0; j < octahedron.length; j += 1) {
        const vertex = i * octahedron.length + j;
        const index = vertex * 3;
        attribute.setXYZ(vertex, positions[index] + x, positions[index + 1] + y, positions[index + 2] + z);
      }
      moved = true;
    }
    previousTime = time;
    if (moved) attribute.needsUpdate = true;
  }
  return {geometry, stops, update};
}

export function mountGrowthDisplay(canvas) {
  const renderer = new WebGLRenderer({canvas, alpha: true, antialias: true});
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.6));
  renderer.setSize(720, 720, false);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  const scene = new Scene();
  const object = new Group();
  object.matrixAutoUpdate = false;
  scene.add(object, new AmbientLight(0xf0ede5, .56));
  const key = new DirectionalLight(0xfff6e4, 1.9);
  const rim = new DirectionalLight(0xf2f5ff, 1.7);
  key.position.set(-5, 7, 8);
  rim.position.set(5, -1, -5);
  scene.add(key, rim);
  const room = new RoomEnvironment();
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(room, .07).texture;
  scene.environmentIntensity = .88;
  room.dispose();
  pmrem.dispose();
  const material = new MeshStandardMaterial({
    color: 0xd9d5cb, metalness: .72, roughness: .29, side: DoubleSide,
  });
  const wireMaterial = new MeshStandardMaterial({
    color: 0xe3c9a0, metalness: .84, roughness: .26, side: DoubleSide,
  });
  const legMaterial = new MeshStandardMaterial({
    color: 0x737e83, metalness: .94, roughness: .215, side: DoubleSide,
  });
  const waistMaterial = new MeshStandardMaterial({
    color: 0xb5c6ca, metalness: .23, roughness: .19, transparent: true, depthWrite: false,
    vertexColors: true, side: DoubleSide,
  });
  const pawMaterial = new MeshBasicMaterial({vertexColors: true, toneMapped: false});
  const camera = new PerspectiveCamera(30, 1, .1, 100);
  let pieces = [];
  let projection;
  let lastTime = -1;
  let duration = 0;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let crownPromise;
  let crown;
  let crownVisible = false;
  let crownFrame;
  let crownRequest = 0;
  let selectedPart = 'all';
  const studyMaterial = material.clone();
  let studyHead = [];

  function prepareCrownMeshes() {
    crown.traverse(mesh => {
      if (!mesh.isMesh || !mesh.name.startsWith('Jade_Horn_')) return;
      mesh.userData.original ??= mesh.geometry.attributes.position.array.slice();
    });
  }

  function resetCrownShape() {
    crown.traverse(mesh => {
      if (!mesh.userData.original) return;
      const { position } = mesh.geometry.attributes;
      position.array.set(mesh.userData.original);
      position.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
    });
  }

  const clamp = t => Math.max(0, Math.min(1, t));
  const ease = t => clamp(t) ** 2 * (3 - 2 * clamp(t));
  function visibleIndexCount(stops, time) {
    let count = 0;
    for (const stop of stops) {
      if (stop.time > time) break;
      count = stop.count;
    }
    return count;
  }

  function placeCrown(cells, horns) {
    object.updateMatrixWorld(true);
    const toObject = object.matrixWorld.clone().invert();
    const fixed = [];
    crown.traverse(mesh => {
      if (!mesh.isMesh || mesh.userData.original) return;
      const matrix = mesh.matrixWorld.clone().premultiply(toObject);
      const position = mesh.geometry.getAttribute('position');
      const vertices = new Float32Array(position.array.length);
      const point = new Vector3();
      for (let i = 0; i < position.count; ++i) {
        point.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(vertices, i * 3);
      }
      fixed.push({ vertices, indices: mesh.geometry.getIndex()?.array });
    });

    // Choose one placement at the outset. The rigid band must clear the entire
    // white sweep. Among safe setups, favor one where both horns can be touched.
    let best = null;
    for (const height of [-1.56, -1.34, -1.12, -.9, -.68, -.46, -.24, -.02, .2, .42]) {
      let depth = .73;
      for (const { vertices, indices } of fixed) {
        const positioned = vertices.slice();
        for (let j = 1; j < positioned.length; j += 3) positioned[j] += height;
        for (let j = 0; j < (indices?.length ?? positioned.length / 3); j += 3) {
          const i = 3 * (indices ? indices[j] : j);
          const k = 3 * (indices ? indices[j + 1] : j + 1);
          const l = 3 * (indices ? indices[j + 2] : j + 2);
          const limit = triangleLimit(cells, positioned, i, k, l);
          if (limit) {
            depth = Math.min(depth, limit.depth - 2 * CONTACT_GAP -
              Math.max(positioned[i + 2], positioned[k + 2], positioned[l + 2]));
          }
        }
      }
      const coverage = horns.map(horn => {
        let hits = 0;
        for (let i = 0; i < horn.original.length; i += 27) {
          const x = horn.original[i] * crown.scale.x;
          const y = horn.original[i + 1] * crown.scale.x + height;
          const z = horn.original[i + 2] * crown.scale.x + depth;
          const contact = cells.get(cellKey(Math.floor(x / CONTACT_CELL), Math.floor(y / CONTACT_CELL)));
          if (contact) hits += Math.min(1.4, Math.max(0, z - contact.depth));
        }
        return hits;
      });
      const score = Math.min(...coverage) * 1.8 + coverage.reduce((sum, value) => sum + value, 0)
        - Math.abs(height + .46) * 7 - Math.abs(depth - .38) * 5;
      if (!best || score > best.score) best = { height, depth, score };
    }
    crown.position.set(0, best.height, best.depth);
  }

  function sculptHorn(horn, cells) {
    const { position, original, index, rings, world, contacts, retreat, moveX, moveY,
      centers, clearance, scale, offsetY, offsetZ } = horn;
    contacts.fill(undefined);
    retreat.fill(0);
    moveX.fill(0);
    moveY.fill(0);
    clearance.fill(0);
    for (let i = 0; i < position.count; i++) {
      const j = i * 3;
      world[j] = original[j] * scale;
      world[j + 1] = original[j + 1] * scale + offsetY;
      world[j + 2] = original[j + 2] * scale + offsetZ;
    }
    for (let q = 0; q < index.length; q += 3) {
      const [a, b, c] = [index[q] * 3, index[q + 1] * 3, index[q + 2] * 3];
      const limit = triangleLimit(cells, world, a, b, c);
      if (!limit) continue;
      for (const vertex of [a, b, c]) {
        const penetration = world[vertex + 2] - limit.depth + CONTACT_GAP;
        const ring = rings[vertex / 3];
        if (penetration > (contacts[ring]?.amount ?? 0)) {
          contacts[ring] = { amount: penetration, vx: limit.vx, vy: limit.vy };
        }
      }
    }

    // Direct pressure travels down the jade. The same growing sheet's sweep
    // direction gives the tangential motion, rather than a separate morph target.
    for (let ring = 0; ring < contacts.length; ring++) {
      const hit = contacts[ring];
      if (!hit) continue;
      for (let i = Math.max(0, ring - 13); i <= Math.min(contacts.length - 1, ring + 13); i++) {
        const across = hit.amount * Math.exp(-.5 * ((i - ring) / 5.3) ** 2);
        if (across <= retreat[i]) continue;
        retreat[i] = across;
        const grip = ease(i / 20) * Math.min(1.08, across * .92);
        moveX[i] = hit.vx * grip * .80;
        moveY[i] = hit.vy * grip * .54;
      }
    }
    for (let i = 0; i < position.count; i++) {
      const j = i * 3;
      const ring = rings[i];
      world[j] += moveX[ring];
      world[j + 1] += moveY[ring];
      world[j + 2] -= retreat[ring] * .95 + (original[j] - centers[ring]) * moveX[ring] * .69;
    }

    // Final conservative separation: every jade triangle overlapping a cell
    // stays behind the entire white triangle clipped to that cell.
    for (let q = 0; q < index.length; q += 3) {
      const [a, b, c] = [index[q] * 3, index[q + 1] * 3, index[q + 2] * 3];
      const limit = triangleLimit(cells, world, a, b, c);
      if (!limit) continue;
      for (const vertex of [a, b, c]) {
        const ring = rings[vertex / 3];
        clearance[ring] = Math.max(clearance[ring], world[vertex + 2] - limit.depth + CONTACT_GAP);
      }
    }
    for (let i = 0; i < position.count; i++) {
      const j = i * 3;
      const ring = rings[i];
      let correction = clearance[ring];
      for (let neighbor = Math.max(0, ring - 4); neighbor <= Math.min(clearance.length - 1, ring + 4); neighbor++) {
        correction = Math.max(correction, clearance[neighbor] * (1 - Math.abs(neighbor - ring) / 5));
      }
      position.setXYZ(i, world[j] / scale, (world[j + 1] - offsetY) / scale,
        (world[j + 2] - correction - offsetZ) / scale);
    }
    position.needsUpdate = true;
    horn.geometry.computeVertexNormals();
  }

  function makeCrownContactModel() {
    const batches = sheetContactBatches(studyHead);
    const fullSheet = new Map();
    for (const { cells } of batches) mergeContactCells(fullSheet, cells);
    const horns = [];
    crown.traverse(mesh => {
      if (!mesh.userData.original) return;
      const { original } = mesh.userData;
      const { position, uv } = mesh.geometry.attributes;
      const ringCount = CROWN_RING_COUNT;
      const rings = Uint16Array.from({ length: position.count }, (_, i) => Math.round(uv.getX(i) * (ringCount - 1)));
      const centers = new Float32Array(ringCount);
      const sizes = new Uint16Array(ringCount);
      for (let i = 0; i < rings.length; i++) {
        centers[rings[i]] += original[i * 3];
        sizes[rings[i]]++;
      }
      for (let i = 0; i < ringCount; i++) centers[i] /= sizes[i] || 1;
      horns.push({
        geometry: mesh.geometry, index: mesh.geometry.getIndex().array, rings, position, original, centers,
        contacts: Array(ringCount), world: new Float32Array(original.length),
        retreat: new Float32Array(ringCount), moveX: new Float32Array(ringCount),
        moveY: new Float32Array(ringCount), clearance: new Float32Array(ringCount),
      });
    });
    placeCrown(fullSheet, horns);
    for (const horn of horns) {
      horn.scale = crown.scale.x;
      horn.offsetY = crown.position.y;
      horn.offsetZ = crown.position.z;
    }
    const active = new Map();
    let frontier = 0;
    return time => {
      const before = frontier;
      while (frontier < batches.length && batches[frontier].time <= time) {
        mergeContactCells(active, batches[frontier++].cells);
      }
      if (frontier !== before) for (const horn of horns) sculptHorn(horn, active);
    };
  }
  function playContactStudy() {
    studyHead = pieces.filter(piece => piece.part === 'head');
    resetCrownShape();
    if (!studyHead.length) {
      draw();
      return;
    }

    const sculpt = makeCrownContactModel();
    for (const { geometry, mesh } of studyHead) {
      geometry.setDrawRange(0, 0);
      mesh.visible = true;
      mesh.material = studyMaterial;
    }
    studyMaterial.opacity = 1;
    studyMaterial.transparent = false;
    studyMaterial.depthWrite = true;
    draw();
    if (reducedMotion.matches) {
      clearContactStudy();
      sculpt(Infinity);
      draw();
      return;
    }

    // Use the exact same meshes, draw ranges and video timestamps as page eleven.
    const start = performance.now() + 1050;
    const lastStop = Math.max(...studyHead.map(({ stops }) => stops.at(-1).time));
    const fadeStart = Math.max(lastStop + .8, duration + .22);
    const fadeTime = .68;
    function tick(now) {
      const time = (now - start) / 1000;
      if (time < 0) {
        crownFrame = requestAnimationFrame(tick);
        return;
      }
      if (time >= fadeStart + fadeTime) {
        clearContactStudy();
        sculpt(Infinity);
        draw();
        return;
      }
      for (const { geometry, stops } of studyHead) {
        geometry.setDrawRange(0, visibleIndexCount(stops, time));
      }
      if (time >= fadeStart) {
        studyMaterial.transparent = true;
        studyMaterial.depthWrite = false;
        studyMaterial.opacity = 1 - ease((time - fadeStart) / fadeTime);
      }
      sculpt(time);
      draw();
      crownFrame = requestAnimationFrame(tick);
    }
    crownFrame = requestAnimationFrame(tick);
  }

  function clearContactStudy() {
    for (const { mesh } of studyHead) {
      mesh.visible = false;
      mesh.material = material;
    }
    studyHead = [];
  }
  async function loadCrown() {
    const encoded = document.getElementById('jiaomu-crown-model').textContent.trim();
    const compressed = Uint8Array.from(atob(encoded), letter => letter.charCodeAt(0));
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
    const binary = await new Response(stream).arrayBuffer();
    return (await new GLTFLoader().parseAsync(binary, '')).scene;
  }

  function draw() {
    if (!projection || canvas.hidden || renderer.getContext().isContextLost()) return;
    renderer.render(scene, camera);
  }

  return {
    view({basis, eyeHeight, cameraDistance, focalLength, mid, fit}) {
      projection = true;
      camera.position.set(0, eyeHeight, cameraDistance);
      const scale = focalLength * fit / 360;
      camera.projectionMatrix.elements[0] = scale;
      camera.projectionMatrix.elements[5] = scale;
      camera.projectionMatrix.elements[8] = mid[0] * fit / 360;
      camera.projectionMatrix.elements[9] = -mid[1] * fit / 360;
      const [x, y, z] = basis;
      object.matrix.set(x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, 0, 0, 0, 1);
      object.matrixWorldNeedsUpdate = true;
      draw();
    },
    load(profiles) {
      ++crownRequest;
      cancelAnimationFrame(crownFrame);
      clearContactStudy();
      crownVisible = false;
      selectedPart = 'all';
      object.clear();
      for (const {geometry, ringMaterial} of pieces) {
        geometry.dispose();
        ringMaterial?.dispose();
      }
      const head = calculateHeadGrowth(profiles?.head).map(sheetGeometry);
      const tail = calculateTailGrowth(profiles?.tail).map(wireGeometry);
      const legs = calculateLegGrowth(profiles?.legs).map(legGeometry);
      const waist = calculateWaistGrowth(profiles?.waist)
        .flatMap(pulse => waistRipples(pulse, profiles.waist.duration, waistMaterial));
      const prints = calculatePawGrowth(profiles?.paws);
      const paws = prints.length ? [pawGeometry(prints, profiles.paws.duration)] : [];
      pieces = [
        ...head.map(piece => ({...piece, part: 'head', mesh: new Mesh(piece.geometry, material)})),
        ...tail.map(piece => ({...piece, part: 'tail', mesh: new Mesh(piece.geometry, wireMaterial)})),
        ...legs.map(piece => ({...piece, part: 'legs', mesh: new Mesh(piece.geometry, legMaterial)})),
        ...waist,
        ...paws.map(piece => ({...piece, part: 'paws', mesh: new Mesh(piece.geometry, pawMaterial)})),
      ];
      for (const {mesh} of pieces) object.add(mesh);
      duration = profiles?.head?.duration ?? profiles?.tail?.duration ?? profiles?.legs?.duration ??
        profiles?.waist?.duration ?? profiles?.paws?.duration ?? 0;
      lastTime = -1;
      canvas.hidden = !pieces.length;
      draw();
      return {head: !!head.length, tail: !!tail.length, legs: !!legs.length, waist: !!waist.length,
        paws: !!paws.length};
    },
    frame(time) {
      if (canvas.hidden || crownVisible) return;
      if (reducedMotion.matches || time >= duration - .045 || (lastTime !== -1 && time + .12 < lastTime)) {
        time = duration;
      }
      if (time === lastTime) return;
      lastTime = time;
      for (const {geometry, stops, update} of pieces) {
        update?.(time);
        geometry.setDrawRange(0, visibleIndexCount(stops, time));
      }
      draw();
    },
    restart() {
      lastTime = -1;
      for (const {geometry} of pieces) geometry.setDrawRange(0, 0);
      draw();
    },
    show(part = 'all') {
      selectedPart = part;
      for (const piece of pieces) piece.mesh.visible = part === 'all' || piece.part === part;
      draw();
    },
    async showCrown(visible) {
      const request = ++crownRequest;
      cancelAnimationFrame(crownFrame);
      clearContactStudy();
      crownVisible = visible;
      if (!crownVisible) {
        crown?.removeFromParent();
        for (const piece of pieces) {
          piece.mesh.visible = selectedPart === 'all' || piece.part === selectedPart;
        }
        lastTime = -1;
        draw();
        return;
      }
      if (!crown) {
        crownPromise ??= loadCrown().catch(error => {
          crownPromise = undefined;
          throw error;
        });
        crown = await crownPromise;
        prepareCrownMeshes();
      }
      if (request !== crownRequest) return;
      for (const piece of pieces) piece.mesh.visible = false;
      object.add(crown);
      crown.scale.setScalar(1.47);
      crown.position.set(0, 0, 0);
      crown.traverse(mesh => { if (mesh.isMesh) mesh.frustumCulled = false; });
      playContactStudy();
    },
  };
}
