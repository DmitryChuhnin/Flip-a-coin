import RAPIER from '@dimforge/rapier3d-compat';
import {
  cross,
  fromAxisAngle,
  IDENTITY,
  length3,
  multiply,
  rotate,
  type Pose,
  type Quat,
  type Vec3,
} from '../math/quat';
import { FRAME_STRIDE, GRAVITY, releaseHeight, STEP_S, WALL_INNER } from './frames';

export const MAX_SIMULATED_S = 6;

/** Solver steps per recorded frame; with one, a hard landing sinks up to 0.2 into the table. */
const SUBSTEPS = 2;
const RESTITUTION = 0.35;
const FRICTION = 0.5;
const SETTLE_S = 0.3;
const SETTLE_LINEAR = 0.05;
const SETTLE_ANGULAR = 0.12;
/** Table hits slower than this (units/s at the lowest point) are resting contact, not impacts. */
const MIN_IMPACT_SPEED = 0.25;
const WALL_HALF_THICKNESS = 0.5;
const WALL_HALF_HEIGHT = 20;

export interface TossInput {
  /** Convex hull points in the body's local frame, origin at the center of mass. */
  hull: Float32Array;
  density: number;
  start: Pose;
  linearVelocity: Vec3;
  angularVelocity: Vec3;
  /** Stands a flat body on its edge while it spins up. */
  tip?: Tip;
  /** Damping keeps a wobbling coin from rocking for many seconds. */
  angularDamping?: number;
  /** A body still moving after this long is reported unsettled; defaults to MAX_SIMULATED_S. */
  maxSimulatedS?: number;
}

export interface Tip {
  /** Unit horizontal axis of the quarter turn. */
  axis: Vec3;
  /** Spin about the body's own axis, vertical at the start, rad/s. */
  ownSpin: number;
}

export interface Contact {
  /** Index of the first frame after the impact. */
  frame: number;
  /** Speed of the lowest hull point toward the table just before the impact, units/s. */
  strength: number;
}

export interface Simulation {
  /** FRAME_STRIDE values per frame; frame 0 is the start pose, frame i is at i·STEP_S. */
  frames: Float32Array;
  contacts: Contact[];
  settled: boolean;
}

let ready = false;

export async function initPhysics(): Promise<void> {
  await RAPIER.init();
  ready = true;
}

function addStaticBoxes(world: RAPIER.World): RAPIER.Collider {
  const surface = (desc: RAPIER.ColliderDesc) =>
    world.createCollider(desc.setRestitution(RESTITUTION).setFriction(FRICTION));

  const table = surface(RAPIER.ColliderDesc.cuboid(50, 0.5, 50).setTranslation(0, -0.5, 0));
  const x = WALL_INNER.x;
  const z = WALL_INNER.z;
  const t = WALL_HALF_THICKNESS;
  const h = WALL_HALF_HEIGHT;
  surface(RAPIER.ColliderDesc.cuboid(t, h, z + 2 * t).setTranslation(x + t, h, 0));
  surface(RAPIER.ColliderDesc.cuboid(t, h, z + 2 * t).setTranslation(-x - t, h, 0));
  surface(RAPIER.ColliderDesc.cuboid(x + 2 * t, h, t).setTranslation(0, h, z + t));
  surface(RAPIER.ColliderDesc.cuboid(x + 2 * t, h, t).setTranslation(0, h, -z - t));
  return table;
}

/** Lowest hull point of the body as it is turned now, relative to its center. */
function lowestPoint(body: RAPIER.RigidBody, hull: Float32Array): Vec3 {
  const q = body.rotation();
  const quat = [q.x, q.y, q.z, q.w] as const;
  let lowest: Vec3 = [0, Infinity, 0];
  for (let i = 0; i < hull.length; i += 3) {
    const r = rotate(quat, [hull[i]!, hull[i + 1]!, hull[i + 2]!]);
    if (r[1] < lowest[1]) lowest = r;
  }
  return lowest;
}

function lowestPointApproachSpeed(body: RAPIER.RigidBody, hull: Float32Array): number {
  const v = body.linvel();
  const w = body.angvel();
  const pointVelocityY = v.y + cross([w.x, w.y, w.z], lowestPoint(body, hull))[1];
  return Math.max(0, -pointVelocityY);
}

/** Turns the body while it rises from the table to `releaseY`, then lets it fly. */
class SpinUp {
  private spun: Quat = IDENTITY;
  private ownAngle = 0;

  constructor(
    private readonly input: TossInput,
    private readonly releaseY: number,
  ) {}

  /** Sets the orientation for the frame just simulated; true once the body flies on its own. */
  drive(body: RAPIER.RigidBody): boolean {
    const startY = this.input.start.position[1];
    const risen = body.translation().y - startY;
    // A body that never leaves the table is not driven, or it would never come to rest.
    if (risen <= 0) return true;
    const progress = this.releaseY > startY ? Math.min(1, risen / (this.releaseY - startY)) : 1;
    const [x, y, z, w] = this.advance(progress);
    body.setRotation({ x, y, z, w }, true);
    const released = progress === 1;
    const [wx, wy, wz] = released ? this.releaseVelocity() : [0, 0, 0];
    body.setAngvel({ x: wx, y: wy, z: wz }, true);
    return released;
  }

  private advance(progress: number): Quat {
    const { angularVelocity, tip, start } = this.input;
    this.spun = multiply(turn(angularVelocity, progress * STEP_S), this.spun);
    if (!tip) return multiply(this.spun, start.quaternion);
    this.ownAngle += tip.ownSpin * progress * STEP_S;
    const own = fromAxisAngle([0, 1, 0], this.ownAngle);
    return multiply(this.spun, multiply(tipped(tip, progress), multiply(own, start.quaternion)));
  }

  private releaseVelocity(): Vec3 {
    const { angularVelocity: w, tip } = this.input;
    if (!tip) return w;
    const own = rotate(multiply(this.spun, tipped(tip, 1)), [0, tip.ownSpin, 0]);
    return [w[0] + own[0], w[1] + own[1], w[2] + own[2]];
  }
}

function tipped(tip: Tip, progress: number): Quat {
  const eased = progress * progress * (3 - 2 * progress);
  return fromAxisAngle(tip.axis, (eased * Math.PI) / 2);
}

/** Rotation at the constant angular velocity `w` for `seconds`. */
function turn(w: Vec3, seconds: number): Quat {
  const speed = length3(w);
  if (speed === 0) return IDENTITY;
  return fromAxisAngle([w[0] / speed, w[1] / speed, w[2] / speed], speed * seconds);
}

export function simulateToss(input: TossInput): Simulation {
  if (!ready) throw new Error('simulateToss called before initPhysics resolved');

  const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
  const events = new RAPIER.EventQueue(true);
  try {
    world.timestep = STEP_S / SUBSTEPS;
    const table = addStaticBoxes(world);

    const [px, py, pz] = input.start.position;
    const [qx, qy, qz, qw] = input.start.quaternion;
    const [vx, vy, vz] = input.linearVelocity;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(px, py, pz)
        .setRotation({ x: qx, y: qy, z: qz, w: qw })
        .setLinvel(vx, vy, vz)
        .setAngularDamping(input.angularDamping ?? 0)
        .setCcdEnabled(true),
    );
    const hullDesc = RAPIER.ColliderDesc.convexHull(input.hull);
    if (!hullDesc) throw new Error('Degenerate hull');
    world.createCollider(
      hullDesc
        .setDensity(input.density)
        .setRestitution(RESTITUTION)
        .setFriction(FRICTION)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      body,
    );

    const maxSteps = Math.round((input.maxSimulatedS ?? MAX_SIMULATED_S) / STEP_S);
    const settleSteps = Math.round(SETTLE_S / STEP_S);
    const frames = new Float32Array((maxSteps + 1) * FRAME_STRIDE);
    const contacts: Contact[] = [];
    const write = (frame: number) => {
      const p = body.translation();
      const q = body.rotation();
      // The solver lets a fast body sink for a step before it pushes it out; the record does not.
      const sunk = Math.max(0, -(p.y + lowestPoint(body, input.hull)[1]));
      frames.set([p.x, p.y + sunk, p.z, q.x, q.y, q.z, q.w], frame * FRAME_STRIDE);
    };

    write(0);
    const reach = boundingRadius(input.hull);
    // Contacts with the table at the launch are the flick, not a landing, so impacts count only
    // after the body has once cleared the table.
    let cleared = false;
    const spinUp = new SpinUp(input, releaseHeight(py, reach));
    let released = false;
    let still = 0;
    let step = 0;
    let settled = false;
    while (step < maxSteps) {
      step += 1;
      for (let k = 0; k < SUBSTEPS; k += 1) {
        const approach = lowestPointApproachSpeed(body, input.hull);
        world.step(events);
        cleared ||= body.translation().y > reach;
        events.drainCollisionEvents((h1, h2, started) => {
          const hitsTable = h1 === table.handle || h2 === table.handle;
          if (started && cleared && hitsTable && approach >= MIN_IMPACT_SPEED) {
            contacts.push({ frame: step, strength: approach });
          }
        });
      }
      if (!released) released = spinUp.drive(body);
      write(step);

      const linear = length3(vec(body.linvel()));
      const angular = length3(vec(body.angvel()));
      still = linear < SETTLE_LINEAR && angular < SETTLE_ANGULAR ? still + 1 : 0;
      if (body.isSleeping() || still >= settleSteps) {
        settled = true;
        break;
      }
    }

    return { frames: frames.slice(0, (step + 1) * FRAME_STRIDE), contacts, settled };
  } finally {
    events.free();
    world.free();
  }
}

function boundingRadius(hull: Float32Array): number {
  let max = 0;
  for (let i = 0; i < hull.length; i += 3) {
    max = Math.max(max, Math.hypot(hull[i]!, hull[i + 1]!, hull[i + 2]!));
  }
  return max;
}

function vec(v: { x: number; y: number; z: number }): Vec3 {
  return [v.x, v.y, v.z];
}
