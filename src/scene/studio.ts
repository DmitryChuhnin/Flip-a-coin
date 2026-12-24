import {
  BackSide,
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  type Texture,
  type WebGLRenderer,
} from 'three';

const FLOOR_COLOR = '#c9b9f8';
// The lit floor as it shows on screen; theme-color in index.html and the body background in
// style.css use it too. Read it off a frame again after changing the floor or the lights.
const SCREEN_COLOR = '#ddc7ff';
const GROUND_COLOR = '#bba9f3';
/** Room color from the ceiling (0) to the floor (1). */
const ENV_GRADIENT = [
  [0, '#e9e0ff'],
  [0.45, '#b7a5ec'],
  [0.58, '#8a72b8'],
  [0.75, '#d9bfd6'],
  [1, '#f0d9dc'],
] as const;
/** Panels of the room; `power` above 1 is brighter than white and blooms in the reflection. */
const ENV_LIGHTS = [
  { size: [9, 6], at: [-4, 7.5, 2], power: 4 },
  { size: [5, 5], at: [-3.5, 7.5, -4.5], power: 2.6 },
  { size: [2, 7], at: [8, 3, 3], power: 3 },
  { size: [6, 1.2], at: [1, 3.5, -8], power: 3.5 },
] as const;

/** Floor length in front of the cove, cove radius and back wall height, world units. */
const FLOOR = 40;
const COVE_RADIUS = 12;
const WALL = 40;
/** Where the floor starts to bend up: behind the far wall of the play zone. */
const COVE_Z = -4;
const WIDTH = 200;

/**
 * Floor, a quarter-circle cove and a back wall as one surface, so no horizon line shows behind
 * the table at any aspect.
 */
function cyclorama(): Mesh {
  const geometry = new PlaneGeometry(WIDTH, 1, 1, 160);
  const p = geometry.attributes.position!;
  const arc = (Math.PI * COVE_RADIUS) / 2;
  const length = FLOOR + arc + WALL;
  for (let i = 0; i < p.count; i += 1) {
    const d = (p.getY(i) + 0.5) * length;
    let y: number;
    let z: number;
    if (d < FLOOR) {
      y = 0;
      z = COVE_Z + FLOOR - d;
    } else if (d < FLOOR + arc) {
      const a = (d - FLOOR) / COVE_RADIUS;
      y = COVE_RADIUS * (1 - Math.cos(a));
      z = COVE_Z - COVE_RADIUS * Math.sin(a);
    } else {
      y = COVE_RADIUS + d - FLOOR - arc;
      z = COVE_Z - COVE_RADIUS;
    }
    p.setXYZ(i, p.getX(i), y, z);
  }
  geometry.computeVertexNormals();
  return new Mesh(
    geometry,
    new MeshLambertMaterial({ color: FLOOR_COLOR, side: DoubleSide, toneMapped: false }),
  );
}

/**
 * Room the metals and glossy plastics reflect: lilac walls that darken toward the horizon, a warm
 * floor, two soft boxes overhead and two strips. The dark parts matter as much as the lights: metal that
 * reflects only white looks like flat paint. The map goes on the item's materials only: as
 * `scene.environment` it would also light the Lambert floor and wash it out.
 */
export function createEnvironment(renderer: WebGLRenderer): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available for the environment map');
  const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  for (const [stop, color] of ENV_GRADIENT) gradient.addColorStop(stop, color);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;

  const room = new Scene();
  room.add(
    new Mesh(
      new SphereGeometry(10, 32, 16),
      new MeshBasicMaterial({ side: BackSide, map: texture }),
    ),
  );
  for (const { size, at, power } of ENV_LIGHTS) {
    const panel = new Mesh(
      new PlaneGeometry(size[0], size[1]),
      new MeshBasicMaterial({ color: new Color(1, 0.98, 0.95).multiplyScalar(power) }),
    );
    panel.material.side = DoubleSide;
    panel.position.set(at[0], at[1], at[2]);
    panel.lookAt(0, 0, 0);
    room.add(panel);
  }

  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(room, 0.04);
  pmrem.dispose();
  room.traverse((object) => {
    if (object instanceof Mesh) {
      object.geometry.dispose();
      object.material.map?.dispose();
      object.material.dispose();
    }
  });
  return target.texture;
}

/** Half-size of the square the sun's shadow covers: the play zone with its walls. */
const SHADOW_EXTENT = 4.6;
const SHADOW_MAP_SIZE = 1024;

/** Fills `scene` with the backdrop and the lights. */
export function buildStudio(scene: Scene): void {
  scene.background = new Color(SCREEN_COLOR);
  const floor = cyclorama();
  floor.receiveShadow = true;
  scene.add(floor);
  scene.add(new HemisphereLight(0xffffff, GROUND_COLOR, 1.7));

  const sun = new DirectionalLight(0xfff4e6, 2.1);
  sun.position.set(-2.4, 10, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  sun.shadow.radius = 5;
  sun.shadow.normalBias = 0.02;
  sun.shadow.intensity = 0.55;
  const view = sun.shadow.camera;
  view.left = view.bottom = -SHADOW_EXTENT;
  view.right = view.top = SHADOW_EXTENT;
  view.near = 2;
  view.far = 18;
  const rim = new DirectionalLight(0xffe0f0, 0.7);
  rim.position.set(4, 4, -6);
  scene.add(sun, rim);
}
