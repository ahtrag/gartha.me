import * as THREE from "three";
import { type Key, unkey } from "./board";

// The little traveller: a low-poly figure in a navy coat and a red scarf,
// with a backpack and a lantern. It walks a queue of tiles at a steady pace
// and turns to face where it's going.
//
// The stride is driven by distance walked, not by time, so feet don't slide:
// every STRIDE units of ground is one full cycle of the legs. Each time a foot
// comes down, onStep fires, so the footstep sound and the dust land on the
// same frame as the foot.

const colors = {
  coat: 0x3d5a80,
  skin: 0xf1c9a5,
  hair: 0x2b2d42,
  legs: 0x2b2d42,
  scarf: 0xe07a5f,
  pack: 0xc98a5a,
  lantern: 0x5c5f6e,
  flame: 0xffc46b,
};

/** Ground covered by one full leg cycle (two footsteps). */
const STRIDE = 0.9;

const m = (color: number) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true });

export class Walker {
  readonly group = new THREE.Group();
  /** The lantern's light. Its intensity is set by the game (dark opening). */
  readonly light = new THREE.PointLight(colors.flame, 0, 6.5, 1.3);
  readonly flame: THREE.Mesh;
  at: Key;
  private body = new THREE.Group();
  private legL: THREE.Object3D;
  private legR: THREE.Object3D;
  private armL: THREE.Object3D;
  private armR: THREE.Object3D;
  private queue: Key[] = [];
  private from = new THREE.Vector3();
  private to = new THREE.Vector3();
  private t = 1;
  private phase = 0;
  private facing = Math.PI / 4;
  /** Seconds per tile. */
  speed: number;

  constructor(start: Key, opts: { fast?: boolean } = {}) {
    this.at = start;
    this.speed = opts.fast ? 0.16 : 0.44;

    const limb = (w: number, h: number, color: number, x: number, y: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), m(color));
      mesh.position.y = -h / 2;
      pivot.add(mesh);
      return pivot;
    };
    this.legL = limb(0.11, 0.3, colors.legs, -0.08, 0.3);
    this.legR = limb(0.11, 0.3, colors.legs, 0.08, 0.3);
    this.armL = limb(0.08, 0.28, colors.coat, -0.2, 0.6);
    this.armR = limb(0.08, 0.28, colors.coat, 0.2, 0.6);

    // The lantern hangs from the right hand.
    const lantern = new THREE.Group();
    const cage = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.1), m(colors.lantern));
    this.flame = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.045, 0),
      new THREE.MeshStandardMaterial({
        color: colors.flame,
        emissive: colors.flame,
        emissiveIntensity: 0,
      }),
    );
    const handle = new THREE.Mesh(
      new THREE.TorusGeometry(0.035, 0.008, 4, 8, Math.PI),
      m(colors.lantern),
    );
    handle.position.y = 0.07;
    lantern.add(cage, this.flame, handle);
    lantern.position.set(0, -0.36, 0.04);
    this.armR.add(lantern);
    this.light.position.set(0.25, 0.55, 0.3);

    const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.38, 7), m(colors.coat));
    coat.position.y = 0.46;
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.045, 5, 10), m(colors.scarf));
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 0.66;
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.18, 0.03), m(colors.scarf));
    tail.position.set(0.06, 0.58, -0.15);
    tail.rotation.z = 0.2;
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.15, 1), m(colors.skin));
    head.position.y = 0.82;
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.155, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2.2),
      m(colors.hair),
    );
    hair.position.y = 0.84;
    hair.rotation.x = -0.25;
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.12), m(colors.pack));
    pack.position.set(0, 0.48, -0.19);

    this.body.add(coat, scarf, tail, head, hair, pack, this.legL, this.legR, this.armL, this.armR);
    this.body.traverse((c) => {
      if (c instanceof THREE.Mesh) c.castShadow = true;
    });
    this.group.add(this.body, this.light);
    const [x, z] = unkey(start);
    this.group.position.set(x, 0, z);
    this.body.rotation.y = this.facing;
  }

  get moving(): boolean {
    return this.t < 1 || this.queue.length > 0;
  }

  /** Replace the route. A step already under way finishes first. */
  walk(route: Key[]): void {
    this.queue = [...route];
  }

  stop(): void {
    this.queue = [];
  }

  /** Turn to look along a grid direction without moving (used for pushes). */
  face(dx: number, dz: number): void {
    this.facing = Math.atan2(dx, dz);
  }

  /**
   * Advance the animation. `canEnter` is asked before each new step so a
   * route stops cleanly if the world changed under it. `onArrive` fires on
   * every tile landed on, `onStep` every time a foot comes down.
   */
  update(
    dt: number,
    canEnter: (k: Key) => boolean,
    onArrive: (k: Key) => void,
    onStep: (pos: THREE.Vector3) => void,
  ): void {
    if (this.t >= 1 && this.queue.length) {
      const next = this.queue[0] as Key;
      if (!canEnter(next)) {
        this.queue = [];
      } else {
        this.queue.shift();
        const [x, z] = unkey(next);
        const [fx, fz] = unkey(this.at);
        this.from.set(fx, 0, fz);
        this.to.set(x, 0, z);
        this.face(x - fx, z - fz);
        this.at = next;
        this.t = 0;
      }
    }

    if (this.t < 1) {
      const before = this.t;
      this.t = Math.min(1, this.t + dt / this.speed);
      this.group.position.lerpVectors(this.from, this.to, this.t);
      const prevPhase = this.phase;
      this.phase += ((this.t - before) * (2 * Math.PI)) / STRIDE;
      // A foot comes down each time the swing passes through zero.
      if (Math.floor(prevPhase / Math.PI) !== Math.floor(this.phase / Math.PI))
        onStep(this.group.position);
      if (this.t >= 1) onArrive(this.at);
    } else if (!this.queue.length) {
      // Settle the legs to the nearest standing pose.
      const rest = Math.round(this.phase / Math.PI) * Math.PI;
      this.phase += (rest - this.phase) * Math.min(1, dt * 10);
    }

    const swing = Math.sin(this.phase) * 0.6;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.armL.rotation.x = -swing * 0.8;
    this.armR.rotation.x = swing * 0.5;
    this.body.position.y = Math.abs(Math.sin(this.phase)) * 0.035;

    // Ease toward the facing angle along the shortest way round.
    let diff = this.facing - this.body.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.body.rotation.y += diff * Math.min(1, dt * 12);
  }
}
