import { beforeAll, describe, expect, it } from 'vitest';
import { CIRCUMRADIUS, COIN_BODY, INITIAL_POSE, THICKNESS } from '../coin/coinSpec';
import { upFace } from '../toss/faces';
import { createDie, DIE_KINDS } from '../dice/dieSpec';
import { rotate, type Pose } from '../math/quat';
import { wallOvershoot, wallStarts } from '../testing/wallStarts';
import { hullVectors, type TossBody } from '../toss/body';
import { FRAME_STRIDE, frameCount, framePose, GRAVITY, STEP_S, WALL_INNER } from './frames';
import { initPhysics, MAX_SIMULATED_S, simulateToss, type TossInput } from './simulate';

const TOSS: TossInput = {
  hull: COIN_BODY.hull,
  density: COIN_BODY.density,
  start: INITIAL_POSE,
  linearVelocity: [0.3, 17, -1],
  angularVelocity: [52, 1, 0],
  angularDamping: 0.3,
};

const BODIES: [string, TossBody<string>][] = [
  ['coin', COIN_BODY],
  ...DIE_KINDS.map((kind): [string, TossBody<string>] => [kind, createDie(kind).body]),
];

function tossOf(body: TossBody<string>, start: Pose, spin: number): TossInput {
  return { ...TOSS, hull: body.hull, start, angularVelocity: [spin, 1, spin / 3] };
}

function lowestHullPoint(frames: Float32Array, body: TossBody<string>): number {
  let lowest = Infinity;
  for (let i = 0; i < frameCount(frames); i += 1) {
    const { position, quaternion } = framePose(frames, i);
    for (const p of hullVectors(body.hull)) {
      lowest = Math.min(lowest, position[1] + rotate(quaternion, p)[1]);
    }
  }
  return lowest;
}

beforeAll(async () => {
  await initPhysics();
});

describe('simulateToss', () => {
  it('settles flat within the time limit with finite frames and a recorded landing', () => {
    const sim = simulateToss(TOSS);
    const count = frameCount(sim.frames);

    expect(sim.settled).toBe(true);
    expect((count - 1) * STEP_S).toBeLessThan(MAX_SIMULATED_S);
    expect(sim.frames.length).toBe(count * FRAME_STRIDE);
    expect(sim.frames.every(Number.isFinite)).toBe(true);
    expect(sim.contacts.length).toBeGreaterThanOrEqual(1);
    for (const contact of sim.contacts) {
      expect(contact.frame).toBeGreaterThan(0);
      expect(contact.frame).toBeLessThan(count);
      expect(contact.strength).toBeGreaterThan(0);
    }

    const rest = framePose(sim.frames, count - 1);
    expect(rest.position[1]).toBeCloseTo(THICKNESS / 2, 2);
    expect(upFace(rest.quaternion, COIN_BODY.faces).tiltDeg).toBeLessThan(1);
  });

  it('starts at the given pose and keeps the coin inside the walls', () => {
    const sim = simulateToss(TOSS);
    expect(framePose(sim.frames, 0).position).toEqual(INITIAL_POSE.position.map(Math.fround));
    for (let i = 0; i < frameCount(sim.frames); i += 1) {
      const [x, y, z] = framePose(sim.frames, i).position;
      expect(Math.abs(x)).toBeLessThan(WALL_INNER.x);
      expect(Math.abs(z)).toBeLessThan(WALL_INNER.z);
      expect(y).toBeGreaterThan(0);
    }
  });

  it('keeps a coin thrown hard at a wall inside the walls', () => {
    const sim = simulateToss({ ...TOSS, linearVelocity: [30, 10, 0] });
    for (let i = 0; i < frameCount(sim.frames); i += 1) {
      const [x] = framePose(sim.frames, i).position;
      expect(x).toBeLessThan(WALL_INNER.x - CIRCUMRADIUS * 0.5);
    }
  });

  it('rises to the height of its lift, whatever the spin, without striking the table', () => {
    for (const spin of [0, 20, 52, 90]) {
      const sim = simulateToss({ ...TOSS, angularVelocity: [spin, 0, 0] });
      const heights = Array.from(
        { length: frameCount(sim.frames) },
        (_, i) => framePose(sim.frames, i).position[1],
      );
      const free = INITIAL_POSE.position[1] + 17 ** 2 / (2 * GRAVITY);
      expect(Math.abs(Math.max(...heights) - free)).toBeLessThan(0.1);
    }
  });

  it.each(BODIES)('never records a hull point of the %s below the table', (_, body) => {
    for (const spin of [20, 36, 60]) {
      const { frames } = simulateToss(tossOf(body, body.initialPose, spin));
      expect(lowestHullPoint(frames, body)).toBeGreaterThan(-1e-4);
    }
  });

  it.each(BODIES)('spins the %s up beside a wall without pushing it through', (_, body) => {
    const sims = wallStarts(body).map((start) => simulateToss(tossOf(body, start, 30)));
    expect(sims.every((sim) => sim.settled)).toBe(true);
    // The walls are unseen, so a corner may cross one for a moment while the solver pushes it back.
    expect(Math.max(...sims.map((sim) => wallOvershoot(sim.frames, body, 0)))).toBeLessThan(0.25);
    const rests = sims.map((sim) => wallOvershoot(sim.frames, body, frameCount(sim.frames) - 1));
    expect(Math.max(...rests)).toBeLessThan(0.02);
  });

  it('stands a tipped coin on its edge before it lands and spins it about the vertical', () => {
    const sim = simulateToss({
      ...TOSS,
      linearVelocity: [0, 11.5, 0],
      angularVelocity: [0, 48, 0],
      angularDamping: 0,
      tip: { axis: [1, 0, 0], ownSpin: 0 },
    });
    const landing = framePose(sim.frames, sim.contacts[0]!.frame - 1);
    expect(Math.abs(rotate(landing.quaternion, [0, 1, 0])[1])).toBeLessThan(0.05);
    expect(landing.position[1]).toBeGreaterThan(CIRCUMRADIUS * 0.9);
    expect(sim.settled).toBe(true);
  });

  it('settles a spinning body whose lift is too low for the full spin', () => {
    const sim = simulateToss({ ...TOSS, linearVelocity: [0, 1, 0] });
    expect(sim.settled).toBe(true);
    expect(sim.frames.every(Number.isFinite)).toBe(true);
  });

  it('is deterministic for the same input', () => {
    expect(simulateToss(TOSS).frames).toEqual(simulateToss(TOSS).frames);
  });

  it('records no landing for a body resting on the table', () => {
    const sim = simulateToss({ ...TOSS, linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0] });
    expect(sim.settled).toBe(true);
    expect(sim.contacts).toEqual([]);
  });

  it('stops at the time limit and reports not settled', () => {
    // Free fall from this height lasts longer than the limit.
    const sim = simulateToss({
      ...TOSS,
      start: { ...INITIAL_POSE, position: [0, 400, 0] },
      linearVelocity: [0, 0, 0],
    });
    expect(sim.settled).toBe(false);
    expect(frameCount(sim.frames)).toBe(Math.round(MAX_SIMULATED_S / STEP_S) + 1);
  });

  it('stops at a shorter given time limit, and at the start pose for a zero limit', () => {
    const falling: TossInput = {
      ...TOSS,
      start: { ...INITIAL_POSE, position: [0, 400, 0] },
      linearVelocity: [0, 0, 0],
    };
    const short = simulateToss({ ...falling, maxSimulatedS: 0.5 });
    expect(short.settled).toBe(false);
    expect(frameCount(short.frames)).toBe(Math.round(0.5 / STEP_S) + 1);
    const none = simulateToss({ ...falling, maxSimulatedS: 0 });
    expect(none.settled).toBe(false);
    expect(frameCount(none.frames)).toBe(1);
  });

  it('throws on a degenerate hull', () => {
    expect(() => simulateToss({ ...TOSS, hull: new Float32Array([0, 0, 0, 1, 0, 0]) })).toThrow();
  });
});
