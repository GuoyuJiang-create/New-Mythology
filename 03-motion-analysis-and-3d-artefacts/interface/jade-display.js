import {
  ACESFilmicToneMapping, AmbientLight, Box3, BufferAttribute, BufferGeometry, CanvasTexture,
  DirectionalLight, GLTFLoader, Mesh, MeshBasicMaterial, PerspectiveCamera, PMREMGenerator,
  RoomEnvironment, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from './vendor/scroll-three.js';

const modelURL = new URL('./jade-casket.glb', import.meta.url);
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const duration = 2700;
const clamp = value => Math.max(0, Math.min(1, value));
const smooth = t => t * t * (3 - 2 * t);

const plateCorners = [
  new Vector3(-.63, .532, -.54), new Vector3(-.63, .532, .13),
  new Vector3(.63, .532, .13), new Vector3(.63, .532, -.54),
];

function makeUploadPlate() {
  const surface = document.createElement('canvas');
  surface.width = 960;
  surface.height = 560;
  const ctx = surface.getContext('2d');
  ctx.fillStyle = 'rgba(244, 249, 241, .78)';
  ctx.beginPath();
  ctx.roundRect(0, 0, surface.width, surface.height, 18);
  ctx.fill();
  const icon = new Path2D('M-29 -45H11L33 -23V47H-29Z M11 -45v23h22 M-15 -5h34m-34 18h30m-30 17h22');
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.textAlign = 'center';
  ctx.font = '77px Georgia, serif';
  for (const [offset, color, width] of [[2.5, '#ffffffd9', 3.6], [0, '#4b594bd6', 3.3]]) {
    ctx.save();
    ctx.translate(480, 221 + offset);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke(icon);
    ctx.fillStyle = color;
    ctx.fillText('Upload video', 0, 147);
    ctx.restore();
  }

  const texture = new CanvasTexture(surface);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(plateCorners.flatMap(point => point.toArray())), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 1, 1]), 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const material = new MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const plate = new Mesh(geometry, material);
  plate.visible = false;
  return plate;
}

export async function mountJadeDisplay(figure) {
  const canvas = figure.querySelector('canvas');
  const upload = figure.querySelector('.jade-upload');
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.transmissionResolutionScale = .85;

  const scene = new Scene();
  const camera = new PerspectiveCamera(29, 1, .045, 30);
  const homeOffset = new Vector3(4.7, 3.35, 6.2);
  const key = new DirectionalLight(0xffefdc, 2.05);
  const rim = new DirectionalLight(0xe2f8e8, 1.30);
  key.position.set(4, 6, 3.2);
  rim.position.set(-4, 3.6, -3.4);
  scene.add(key, rim, new AmbientLight(0xd1d9e9, .34));

  try {
    const { scene: casket } = await new GLTFLoader().loadAsync(modelURL.href);
    const model = casket.children.find(node => node.userData.name === 'Jade casket');
    const lid = model?.children.find(node => node.userData.name === 'Lid pivot');
    if (!model || !lid) throw new Error('The casket rig is incomplete.');
    scene.add(casket);
    const homeTarget = new Box3().setFromObject(casket).getCenter(new Vector3());
    const plate = makeUploadPlate();
    scene.add(plate);
    const projected = new Vector3();
    const homePosition = homeTarget.clone().add(homeOffset);
    const craneHighPoint = new Vector3(2.65, 4.63, 4.3);
    const interiorPosition = new Vector3(.23, 2.35, 1.49);
    const interiorTarget = new Vector3(.01, .68, -.17);
    const target = new Vector3();

    const room = new RoomEnvironment();
    const generator = new PMREMGenerator(renderer);
    const reflection = generator.fromScene(room, .07);
    scene.environment = reflection.texture;
    scene.environmentIntensity = .65;
    room.dispose();
    generator.dispose();

    let width = 0;
    let height = 0;
    let pixelRatio = 0;
    let raf;
    let mode = 'idle';
    let journey;
    let idleStart = performance.now();

    function prepareFrame() {
      const nextWidth = figure.clientWidth;
      const nextHeight = figure.clientHeight;
      const nextRatio = Math.min(devicePixelRatio || 1, 1.55);
      if (!nextWidth || !nextHeight || renderer.getContext().isContextLost()) return false;
      if (nextWidth !== width || nextHeight !== height || nextRatio !== pixelRatio) {
        width = nextWidth;
        height = nextHeight;
        pixelRatio = nextRatio;
        renderer.setPixelRatio(pixelRatio);
        renderer.setSize(width, height, false);
      }
      camera.aspect = width / height;
      return true;
    }

    function idleZoom(aspect) {
      return .90 * Math.min(1, aspect / 1.23);
    }

    function openPose(t, origin) {
      const opening = smooth(clamp(t * duration / 1150));
      const approach = smooth(clamp((t * duration - 440) / (duration - 440)));
      const home = 1 - approach;
      lid.rotation.x = -1.98 * opening;
      model.rotation.y = origin.yaw * (1 - opening);
      camera.position.copy(homePosition).multiplyScalar(home * home)
        .addScaledVector(craneHighPoint, 2 * home * approach)
        .addScaledVector(interiorPosition, approach * approach);
      target.copy(homeTarget).lerp(interiorTarget, approach);
      camera.lookAt(target);
      camera.fov = 29 + 16 * approach;
      const startingZoom = idleZoom(origin.width / origin.height) * origin.height / height;
      camera.zoom = startingZoom * home + approach;
      camera.updateProjectionMatrix();
      // Anchor the first frame to the original box before moving the lens to centre.
      camera.projectionMatrix.elements[8] -= (2 * origin.centerX / width - 1) * home;
      camera.projectionMatrix.elements[9] -= (1 - 2 * origin.centerY / height) * home;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }

    function paint(now) {
      raf = undefined;
      if (mode === 'stopped' || !prepareFrame()) return;
      if (mode === 'idle') {
        lid.rotation.x = 0;
        model.rotation.y = motion.matches ? 0 : .075 * Math.sin((now - idleStart) * .00115);
        camera.position.copy(homePosition);
        camera.lookAt(homeTarget);
        camera.fov = 29;
        camera.zoom = idleZoom(camera.aspect);
        camera.updateProjectionMatrix();
      } else {
        const elapsed = mode === 'interior' ? 1 : clamp((now - journey.start) / duration);
        openPose(elapsed, journey);
        if (elapsed === 1 && mode === 'opening') {
          mode = 'interior';
          journey.finish(true);
        }
      }
      plate.visible = mode === 'interior';
      renderer.render(scene, camera);
      if (plate.visible) {
        const vertices = plateCorners.map(point => {
          projected.copy(point).project(camera);
          return `${((projected.x + 1) * 50).toFixed(2)}% ${((1 - projected.y) * 50).toFixed(2)}%`;
        });
        upload.style.setProperty('--upload-area', `polygon(${vertices.join(',')})`);
      }
      figure.dataset.renderer = '3d';
      if (mode === 'opening' || (mode === 'idle' && !motion.matches)) schedule();
    }

    function schedule() {
      if (raf === undefined && mode !== 'stopped') raf = requestAnimationFrame(paint);
    }

    function stop() {
      cancelAnimationFrame(raf);
      raf = undefined;
      if (mode === 'opening') journey.finish(false);
      journey = undefined;
      mode = 'stopped';
    }

    function show() {
      stop();
      mode = 'idle';
      idleStart = performance.now();
      schedule();
    }

    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      delete figure.dataset.renderer;
      if (mode === 'opening') {
        mode = 'interior';
        journey.finish(false);
      }
    });
    canvas.addEventListener('webglcontextrestored', schedule);
    new ResizeObserver(schedule).observe(figure);
    motion.addEventListener('change', schedule);

    schedule();
    return {
      show,
      stop,
      open(origin, instant) {
        const yaw = model.rotation.y;
        stop();
        return new Promise(finish => {
          journey = {
            width: origin.width, height: origin.height,
            centerX: origin.left + origin.width / 2, centerY: origin.top + origin.height / 2,
            yaw, finish, start: performance.now() - (instant || motion.matches ? duration : 0),
          };
          if (renderer.getContext().isContextLost()) {
            mode = 'interior';
            finish(false);
            return;
          }
          mode = 'opening';
          schedule();
        });
      },
    };
  } catch (error) {
    renderer.dispose();
    throw error;
  }
}
