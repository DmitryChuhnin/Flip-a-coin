import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  closeUpParams,
  computeCameraParams,
  TRAY_MARGIN,
  DEFAULT_ASPECT,
  fitView,
  flightBox,
  TILT_DEG,
  type CameraParams,
  type Vec3,
} from './camera';

function buildCamera(params: CameraParams, aspect: number): PerspectiveCamera {
  const camera = new PerspectiveCamera(params.fov, aspect, 0.1, 1000);
  camera.position.set(...params.position);
  camera.lookAt(...params.lookAt);
  camera.updateMatrixWorld();
  return camera;
}

/** Flight box corners projected to NDC. */
function boxInNdc(aspect: number): Vector3[] {
  const camera = buildCamera(computeCameraParams(aspect), aspect);
  return flightBox().map((p) => new Vector3(...p).project(camera));
}

const WIDTH_BOUND = {
  'portrait phone 9:19.5': 9 / 19.5,
  'portrait 9:16': 9 / 16,
  'very narrow 1:10': 0.1,
};

const HEIGHT_BOUND = {
  'square 1:1': 1,
  'landscape 16:9': 16 / 9,
  'very wide 10:1': 10,
};

describe('computeCameraParams', () => {
  for (const [name, aspect] of Object.entries({ ...WIDTH_BOUND, ...HEIGHT_BOUND })) {
    it(`keeps every flight box corner inside the view on ${name}`, () => {
      for (const ndc of boxInNdc(aspect)) {
        expect(Math.abs(ndc.x)).toBeLessThan(1 + 1e-9);
        expect(Math.abs(ndc.y)).toBeLessThan(1 + 1e-9);
        // NDC z within [-1, 1] means the corner is between the near and far planes.
        expect(Math.abs(ndc.z)).toBeLessThan(1);
      }
    });

    it(`sets the box on the edge of the dice tray on ${name}`, () => {
      const bottom = Math.min(...boxInNdc(aspect).map((ndc) => ndc.y));
      expect(bottom).toBeCloseTo(-(1 - TRAY_MARGIN), 6);
    });
  }

  for (const [name, aspect] of Object.entries(WIDTH_BOUND)) {
    it(`fits the box to the screen sides and leaves room above it on ${name}`, () => {
      const ndc = boxInNdc(aspect);
      expect(Math.max(...ndc.map((p) => Math.abs(p.x)))).toBeCloseTo(1, 6);
      expect(Math.max(...ndc.map((p) => p.y))).toBeLessThan(1 - 1e-3);
    });
  }

  for (const [name, aspect] of Object.entries(HEIGHT_BOUND)) {
    it(`fits the box to the screen top and bottom on ${name}`, () => {
      const ndc = boxInNdc(aspect);
      expect(Math.max(...ndc.map((p) => p.y))).toBeCloseTo(1, 6);
      expect(Math.max(...ndc.map((p) => Math.abs(p.x)))).toBeLessThan(1 + 1e-9);
    });
  }

  it('keeps the box above the tray on phones from 568 px high', () => {
    // The tray is 56 px high and starts 24 px from the bottom, 46 px over a home indicator.
    for (const [height, tray] of [
      [568, 80],
      [667, 80],
      [844, 102],
    ] as const) {
      expect((TRAY_MARGIN * height) / 2).toBeGreaterThan(tray);
    }
  });

  it('looks down from above the viewer side', () => {
    const { position, lookAt } = computeCameraParams(1);
    expect(position[1]).toBeGreaterThan(lookAt[1]);
    expect(position[2]).toBeGreaterThan(lookAt[2]);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -0, -1.5])(
    'falls back to the default aspect for aspect %s',
    (aspect) => {
      const params = computeCameraParams(aspect);
      expect(params).toEqual(computeCameraParams(DEFAULT_ASPECT));
      expect([params.fov, ...params.position, ...params.lookAt].every(Number.isFinite)).toBe(true);
    },
  );
});

describe('fitView', () => {
  it('keeps the margins free at every edge', () => {
    const margins = { bottom: 0.24, other: 0.08 };
    for (const aspect of [0.1, 9 / 19.5, 1, 16 / 9, 10]) {
      const camera = buildCamera(fitView(flightBox(), aspect, 34, margins), aspect);
      const ndc = flightBox().map((p) => new Vector3(...p).project(camera));
      expect(Math.min(...ndc.map((p) => p.y))).toBeCloseTo(-0.76, 6);
      expect(Math.max(...ndc.map((p) => p.y))).toBeLessThan(0.92 + 1e-9);
      expect(Math.max(...ndc.map((p) => Math.abs(p.x)))).toBeLessThan(0.92 + 1e-9);
    }
  });
});

describe('closeUpParams', () => {
  const TARGET: Vec3 = [1, 0.1, -0.5];
  const distance = (p: CameraParams) => Math.hypot(...p.position.map((v, k) => v - p.lookAt[k]!));

  it('keeps 9.5 reach from the look point on a portrait phone and wider screens', () => {
    for (const aspect of [9 / 19.5, 1, 16 / 9, 10]) {
      expect(distance(closeUpParams(TARGET, 2, aspect))).toBeCloseTo(19, 9);
    }
  });

  it('puts the body below the center of the screen on any aspect', () => {
    for (const aspect of [0.1, 9 / 19.5, 1, 16 / 9, 10]) {
      const ndc = new Vector3(...TARGET).project(
        buildCamera(closeUpParams(TARGET, 2, aspect), aspect),
      );
      expect(ndc.x).toBeCloseTo(0, 9);
      expect(ndc.y).toBeCloseTo(-0.22, 9);
    }
  });

  it('looks down more steeply than the views of a flight', () => {
    const tilt = ({ position, lookAt }: CameraParams) =>
      Math.atan2(position[1] - lookAt[1], position[2] - lookAt[2]) * (180 / Math.PI);
    expect(tilt(closeUpParams(TARGET, 1, 1))).toBeCloseTo(TILT_DEG.closeUp, 9);
    expect(tilt(computeCameraParams(1))).toBeCloseTo(TILT_DEG.wide, 9);
    expect(tilt(fitView(flightBox(), 1, TILT_DEG.flight))).toBeCloseTo(TILT_DEG.flight, 9);
  });

  it('backs off on a narrow screen so the body fits the width', () => {
    const narrow = closeUpParams(TARGET, 1, 0.1);
    const camera = buildCamera(narrow, 0.1);
    const ends = [-1, 1].map((dx) => new Vector3(TARGET[0] + dx, TARGET[1], TARGET[2]));
    for (const p of ends) expect(Math.abs(p.project(camera).x)).toBeLessThan(1);
    expect(distance(narrow)).toBeGreaterThan(9.5);
  });

  it('falls back to the default aspect for a degenerate one', () => {
    for (const aspect of [Number.NaN, 0, -1]) {
      expect(closeUpParams(TARGET, 1, aspect)).toEqual(closeUpParams(TARGET, 1, DEFAULT_ASPECT));
    }
  });
});
