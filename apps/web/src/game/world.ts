import * as THREE from "three";
import { type Board, type DecorKind, type Key, key, unkey } from "./board";

// Builds the low-poly world from the board and keeps handles to everything
// that moves. Tile (x, z) sits at world (x, 0, z) with its top face at y = 0.
//
// The ground is deliberately uneven: every tile hangs a rocky column whose
// depth grows toward the middle of its island, with a little noise, so the
// islands taper into jagged points rather than neat slabs. Each chapter has
// its own colours, so the world changes as the walk goes on.

const chapterColors: Record<string, { top: [number, number]; soil: number; rock: number }> = {
  home: { top: [0xf7ead4, 0xf0dfc4], soil: 0xdba886, rock: 0xbf8a68 },
  work: { top: [0xeef0f2, 0xe2e6ea], soil: 0xaab4c1, rock: 0x8c96a5 },
  play: { top: [0xf8e8ee, 0xf1dce5], soil: 0xd9a5b6, rock: 0xb98aa0 },
  rest: { top: [0xf5dcc0, 0xebcdaf], soil: 0xc98d6a, rock: 0x9a6a56 },
};

const c = {
  plank: 0xc8a27c,
  gate: 0xf0d9bd,
  rotor: 0x9cc0d6,
  rotorTop: 0xd6e8f2,
  pivot: 0x6d9ab5,
  glow: 0xf5c451,
  done: 0x9ccc8f,
  crate: 0xcf8f5e,
  crateEdge: 0xa86c42,
  trunk: 0x8a5a3c,
  leaf: 0x88b892,
  leafLight: 0xa9cf8e,
  stone: 0xbab4ad,
  post: 0x5c5f6e,
  lamp: 0xffd98a,
  glass: 0x4a4e5e,
  concrete: 0xd4d8de,
  concreteDark: 0xb3bac4,
  wall: 0xf3e3cf,
  roof: 0xb4573f,
  window: 0xffcf7a,
  hover: 0xf3ead9,
  arrow: 0xf3ead9,
} as const;

const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({
    color,
    roughness: 0.9,
    metalness: 0,
    flatShading: true,
    ...extra,
  });

const glowMat = (color: number, intensity = 1) =>
  mat(color, { emissive: color, emissiveIntensity: intensity });

const shadowed = <T extends THREE.Object3D>(o: T, cast = true): T => {
  o.traverse((ch) => {
    if (ch instanceof THREE.Mesh) {
      ch.castShadow = cast;
      ch.receiveShadow = true;
    }
  });
  return o;
};

/** Repeatable noise in 0..1 for a tile, so the world looks the same every visit. */
const hash = (x: number, z: number, salt = 0) => {
  const s = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453;
  return s - Math.floor(s);
};

function decor(kind: DecorKind, x: number, z: number): THREE.Group {
  const g = new THREE.Group();
  const r = hash(x, z, 3);
  if (kind === "tree") {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.5, 5), mat(c.trunk));
    trunk.position.y = 0.25;
    const crown = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.1, 6), mat(c.leaf));
    crown.position.y = 0.95;
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.7, 6), mat(c.leafLight));
    top.position.y = 1.4;
    g.add(trunk, crown, top);
    g.scale.setScalar(0.75 + r * 0.5);
    g.rotation.z = (r - 0.5) * 0.12;
  } else if (kind === "bush") {
    const a = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 0), mat(c.leafLight));
    a.position.set(-0.08, 0.22, 0.05);
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 0), mat(c.leaf));
    b.position.set(0.18, 0.17, -0.1);
    g.add(a, b);
    g.scale.setScalar(0.8 + r * 0.4);
  } else if (kind === "rock") {
    const a = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3, 0), mat(c.stone));
    a.position.y = 0.18;
    a.scale.set(1.2, 0.75, 1);
    const b = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), mat(c.stone));
    b.position.set(0.25, 0.1, 0.18);
    g.add(a, b);
  } else if (kind === "lamp") {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.1, 6), mat(c.post));
    post.position.y = 0.55;
    const bulb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 0), glowMat(c.lamp, 1.2));
    bulb.position.y = 1.18;
    const light = new THREE.PointLight(c.lamp, 1.8, 4.5, 1.4);
    light.position.y = 1.18;
    g.add(post, bulb, light);
  } else if (kind === "pillar") {
    const h = 1.3 + r * 1.2;
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.46, h, 0.46), mat(c.concrete));
    shaft.position.y = h / 2;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.12, 0.62), mat(c.concreteDark));
    cap.position.y = h + 0.06;
    g.add(shaft, cap);
    g.position.set(x, 0, z);
    return shadowed(g);
  } else if (kind === "block") {
    const s = 0.55 + r * 0.3;
    const cube = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), mat(c.concreteDark));
    cube.position.y = s / 2;
    const small = new THREE.Mesh(new THREE.BoxGeometry(s * 0.5, s * 0.5, s * 0.5), mat(c.concrete));
    small.position.set(s * 0.15, s + s * 0.25, -s * 0.1);
    g.add(cube, small);
  } else if (kind === "house") {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.6, 0.7), mat(c.wall));
    body.position.y = 0.3;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.66, 0.42, 4), mat(c.roof));
    roof.position.y = 0.81;
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1, 1, 0.9);
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.02), glowMat(c.window, 1.4));
    win.position.set(0.18, 0.34, 0.36);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.3, 0.02), mat(c.roof));
    door.position.set(-0.16, 0.15, 0.36);
    const light = new THREE.PointLight(c.window, 1.2, 2.6, 1.6);
    light.position.set(0.18, 0.4, 0.6);
    g.add(body, roof, win, door, light);
    g.position.set(x, 0, z);
    return shadowed(g);
  }
  g.rotation.y = r * Math.PI * 2;
  g.position.set(x, 0, z);
  return shadowed(g);
}

/** Two little curved arrows that float over a puzzle piece until it's been used once. */
function turnArrows(): THREE.Group {
  const g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ color: c.arrow, transparent: true, opacity: 0.75 });
  for (const side of [0, Math.PI]) {
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.025, 4, 16, Math.PI * 0.55), m);
    arc.rotation.set(-Math.PI / 2, 0, side + 0.2);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 6), m);
    const a = side + 0.2;
    tip.position.set(Math.cos(a) * 0.55, 0, -Math.sin(a) * 0.55);
    tip.rotation.set(Math.PI / 2, 0, 0);
    tip.rotation.y = a + Math.PI;
    tip.rotateX(-Math.PI / 2);
    g.add(arc, tip);
  }
  g.position.y = 0.5;
  return g;
}

export interface World {
  /** Instanced meshes and plain meshes the pointer can land on. */
  pickables: THREE.Object3D[];
  /** For an instanced pick, which tile each instance is. */
  instanceKeys: Map<THREE.Object3D, Key[]>;
  rotors: Map<string, THREE.Group>;
  crates: Map<string, THREE.Group>;
  hover: THREE.Mesh;
  /** Surface under a tile, for footstep sounds. */
  surface(k: Key): "ground" | "stone" | "wood";
  bridgeRaise(id: string): void;
  bridgeFall(id: string): void;
  pressSwitch(k: Key): void;
  rotated(): void;
  dust(pos: THREE.Vector3): void;
  update(dt: number, clock: number, reduced: boolean): void;
}

export function buildWorld(scene: THREE.Scene, board: Board): World {
  const pickables: THREE.Object3D[] = [];
  const instanceKeys = new Map<THREE.Object3D, Key[]>();

  // --- ground ------------------------------------------------------------
  // Distance to the nearest edge, so columns hang deeper in the middle.
  const ground = [...board.tiles].filter(([, kind]) => kind === "ground").map(([k]) => k);
  const groundSet = new Set(ground);
  const depth = new Map<Key, number>();
  let frontier = ground.filter((k) => {
    const [x, z] = unkey(k);
    return [key(x + 1, z), key(x - 1, z), key(x, z + 1), key(x, z - 1)].some(
      (n) => !groundSet.has(n),
    );
  });
  for (const k of frontier) depth.set(k, 0);
  for (let d = 1; frontier.length; d++) {
    const next: Key[] = [];
    for (const k of frontier) {
      const [x, z] = unkey(k);
      for (const n of [key(x + 1, z), key(x - 1, z), key(x, z + 1), key(x, z - 1)]) {
        if (groundSet.has(n) && !depth.has(n)) {
          depth.set(n, d);
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  // Decor stands on ground too.
  const solid = [
    ...ground,
    ...board.decor.map((d) => key(...d.at)),
    ...[...board.bridges.values()].flatMap((b) => b.switchKeys),
  ];
  const solidUnique = [...new Set(solid)];

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const topGeo = new THREE.BoxGeometry(0.96, 0.12, 0.96);
  const soilGeo = new THREE.BoxGeometry(1, 0.5, 1);
  const rockGeo = new THREE.CylinderGeometry(Math.SQRT1_2, 0.18, 1, 4, 1);
  rockGeo.rotateY(Math.PI / 4);
  rockGeo.translate(0, -0.5, 0);

  const tops = new THREE.InstancedMesh(topGeo, mat(0xffffff), solidUnique.length);
  const soil = new THREE.InstancedMesh(soilGeo, mat(0xffffff), solidUnique.length);
  const rock = new THREE.InstancedMesh(rockGeo, mat(0xffffff), solidUnique.length);
  solidUnique.forEach((k, i) => {
    const [x, z] = unkey(k);
    const pal =
      chapterColors[board.chapter(x)] ?? (chapterColors.home as (typeof chapterColors)["home"]);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.position.set(x, -0.06, z);
    dummy.updateMatrix();
    tops.setMatrixAt(i, dummy.matrix);
    tops.setColorAt(
      i,
      col.set(pal.top[(x + z) & 1] as number).offsetHSL(0, 0, (hash(x, z) - 0.5) * 0.025),
    );
    dummy.position.set(x, -0.37, z);
    dummy.updateMatrix();
    soil.setMatrixAt(i, dummy.matrix);
    soil.setColorAt(i, col.set(pal.soil));
    const d = depth.get(k) ?? 1;
    dummy.position.set(x, -0.62, z);
    dummy.scale.set(1, 0.5 + d * 0.9 + hash(x, z, 1) * 0.9, 1);
    dummy.updateMatrix();
    rock.setMatrixAt(i, dummy.matrix);
    rock.setColorAt(i, col.set(pal.rock).offsetHSL(0, 0, (hash(x, z, 2) - 0.5) * 0.05));
  });
  tops.receiveShadow = true;
  soil.receiveShadow = true;
  soil.castShadow = true;
  rock.castShadow = true;
  scene.add(tops, soil, rock);
  pickables.push(tops);
  instanceKeys.set(tops, solidUnique);

  // Stepping stones: small, a little off-square, each with its own point below.
  const stones = [...board.tiles].filter(([, kind]) => kind === "stone").map(([k]) => k);
  const stoneTop = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.42, 0.38, 0.14, 6),
    mat(0xffffff),
    stones.length,
  );
  const stoneRock = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.36, 0.9, 6),
    mat(0xffffff),
    stones.length,
  );
  stones.forEach((k, i) => {
    const [x, z] = unkey(k);
    const pal =
      chapterColors[board.chapter(x)] ?? (chapterColors.home as (typeof chapterColors)["home"]);
    dummy.scale.set(1, 1, 1);
    dummy.rotation.set(0, hash(x, z) * Math.PI, 0);
    dummy.position.set(x, -0.07, z);
    dummy.updateMatrix();
    stoneTop.setMatrixAt(i, dummy.matrix);
    stoneTop.setColorAt(i, col.set(pal.top[1]));
    dummy.rotation.set(Math.PI, hash(x, z) * Math.PI, 0);
    dummy.position.set(x, -0.6, z);
    dummy.scale.set(1, 0.8 + hash(x, z, 4) * 0.6, 1);
    dummy.updateMatrix();
    stoneRock.setMatrixAt(i, dummy.matrix);
    stoneRock.setColorAt(i, col.set(pal.rock));
  });
  stoneTop.receiveShadow = true;
  stoneRock.castShadow = true;
  scene.add(stoneTop, stoneRock);
  pickables.push(stoneTop);
  instanceKeys.set(stoneTop, stones);

  for (const d of board.decor) scene.add(decor(d.kind, d.at[0], d.at[1]));

  // Where the crate has to land: a dashed square over the void.
  for (const k of board.gaps) {
    const [x, z] = unkey(k);
    const pts = [
      [-0.45, -0.45],
      [0.45, -0.45],
      [0.45, 0.45],
      [-0.45, 0.45],
      [-0.45, -0.45],
    ].map(([a, b]) => new THREE.Vector3(x + (a as number), -0.02, z + (b as number)));
    const outline = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineDashedMaterial({
        color: c.hover,
        dashSize: 0.12,
        gapSize: 0.1,
        transparent: true,
        opacity: 0.55,
      }),
    );
    outline.computeLineDistances();
    scene.add(outline);
  }

  // --- switches and the lanterns over them --------------------------------
  const switches = new Map<
    Key,
    { disc: THREE.Mesh; lamp?: THREE.Group; light?: THREE.PointLight; pressed: boolean }
  >();
  for (const b of board.bridges.values()) {
    const lantern = b.id === "lanterns";
    for (const k of b.switchKeys) {
      const [x, z] = unkey(k);
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3, 0.34, 0.06, 16),
        lantern ? mat(c.stone) : glowMat(c.glow, 0.6),
      );
      disc.position.set(x, 0.03, z);
      scene.add(shadowed(disc, false));
      const entry: {
        disc: THREE.Mesh;
        lamp?: THREE.Group;
        light?: THREE.PointLight;
        pressed: boolean;
      } = { disc, pressed: false };
      if (lantern) {
        const lamp = new THREE.Group();
        const glass = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.26, 0.2), glowMat(c.glass, 0));
        glass.name = "glass";
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.12, 4), mat(c.post));
        cap.rotation.y = Math.PI / 4;
        cap.position.y = 0.19;
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.24), mat(c.post));
        base.position.y = -0.15;
        lamp.add(glass, cap, base);
        lamp.position.set(x, 1.25, z);
        const light = new THREE.PointLight(c.lamp, 0, 3.4, 1.5);
        light.position.copy(lamp.position);
        scene.add(shadowed(lamp), light);
        entry.lamp = lamp;
        entry.light = light;
      }
      switches.set(k, entry);
    }
  }

  // --- bridges -------------------------------------------------------------
  const plankGeo = new THREE.BoxGeometry(0.98, 0.16, 0.86);
  const slabGeo = new THREE.BoxGeometry(0.96, 0.22, 0.96);
  const bridgeParts = new Map<
    string,
    {
      mesh: THREE.Mesh;
      at: number;
      state: "down" | "rising" | "up" | "falling" | "stuck";
      v: number;
      spin: THREE.Vector3;
    }[]
  >();
  for (const b of board.bridges.values()) {
    const parts = b.keys.map((k) => {
      const [x, z] = unkey(k);
      const mesh = new THREE.Mesh(
        b.id === "lanterns" ? slabGeo : plankGeo,
        mat(b.id === "lanterns" ? c.gate : c.plank),
      );
      mesh.position.set(x, -5, z);
      mesh.rotation.y = (hash(x, z) - 0.5) * 0.08;
      mesh.visible = false;
      scene.add(shadowed(mesh));
      return { mesh, at: 0, state: "down" as const, v: 0, spin: new THREE.Vector3() };
    });
    bridgeParts.set(b.id, parts);
    const keys = b.keys;
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 0.1, 1),
      new THREE.MeshBasicMaterial({ visible: false }),
      keys.length,
    );
    keys.forEach((k, i) => {
      const [x, z] = unkey(k);
      dummy.position.set(x, -0.05, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.userData.bridge = b.id;
    scene.add(mesh);
    pickables.push(mesh);
    instanceKeys.set(mesh, keys);
  }

  // --- rotors --------------------------------------------------------------
  const rotors = new Map<string, THREE.Group>();
  const arrows: THREE.Group[] = [];
  for (const r of board.rotors.values()) {
    const g = new THREE.Group();
    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.96, 0.22, 0.94), mat(c.rotor));
    arm.position.y = -0.11;
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.02, 0.86), mat(c.rotorTop));
    top.position.y = 0.005;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 12), mat(c.pivot));
    hub.position.y = 0.03;
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.05, 2.2, 8), mat(c.pivot));
    axle.position.y = -1.3;
    g.add(arm, top, hub, axle);
    for (const m of [arm, top, hub]) {
      m.userData.rotor = r.id;
      pickables.push(m);
    }
    g.position.set(r.pivot[0], 0, r.pivot[1]);
    g.rotation.y = r.horizontal ? 0 : Math.PI / 2;
    g.userData.target = g.rotation.y;
    scene.add(shadowed(g));
    rotors.set(r.id, g);
    const arrow = turnArrows();
    arrow.position.x = r.pivot[0];
    arrow.position.z = r.pivot[1];
    scene.add(arrow);
    arrows.push(arrow);
  }

  // --- crates --------------------------------------------------------------
  const crates = new Map<string, THREE.Group>();
  for (const [id, at] of board.crates) {
    const [x, z] = unkey(at);
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.86, 0.86), mat(c.crate));
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.9), mat(c.crateEdge));
    band.position.y = 0.26;
    const band2 = band.clone();
    band2.position.y = -0.26;
    g.add(box, band, band2);
    for (const m of [box, band, band2]) {
      m.userData.crate = id;
      pickables.push(m);
    }
    g.position.set(x, 0.43, z);
    g.userData.target = g.position.clone();
    scene.add(shadowed(g));
    crates.set(id, g);
  }

  // --- goal ----------------------------------------------------------------
  const goal = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.05, 8, 32), glowMat(c.glow, 0.9));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.03;
  const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), glowMat(c.glow, 1));
  beacon.position.y = 1;
  goal.add(ring, beacon, new THREE.PointLight(c.glow, 1.2, 3, 1.6));
  goal.position.set(board.goal[0], 0, board.goal[1]);
  scene.add(shadowed(goal, false));

  const hover = new THREE.Mesh(
    new THREE.RingGeometry(0.3, 0.38, 32),
    new THREE.MeshBasicMaterial({
      color: c.hover,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );
  hover.rotation.x = -Math.PI / 2;
  hover.visible = false;
  scene.add(hover);

  // --- dust ----------------------------------------------------------------
  const dustGeo = new THREE.IcosahedronGeometry(0.05, 0);
  const puffs: { mesh: THREE.Mesh; age: number; v: THREE.Vector3 }[] = [];
  const dustMat = new THREE.MeshBasicMaterial({ color: 0xe8dccb, transparent: true, opacity: 0.8 });
  for (let i = 0; i < 24; i++) {
    const mesh = new THREE.Mesh(dustGeo, dustMat.clone());
    mesh.visible = false;
    scene.add(mesh);
    puffs.push({ mesh, age: 1, v: new THREE.Vector3() });
  }
  let nextPuff = 0;

  const woodKeys = new Set(
    [...board.bridges.values()].filter((b) => b.id !== "lanterns").flatMap((b) => b.keys),
  );
  let arrowsGone = false;

  return {
    pickables,
    instanceKeys,
    rotors,
    crates,
    hover,
    surface(k) {
      if (woodKeys.has(k)) return "wood";
      return board.tiles.get(k) === "stone" ? "stone" : "ground";
    },
    bridgeRaise(id) {
      bridgeParts.get(id)?.forEach((p, i) => {
        p.mesh.visible = true;
        p.state = "rising";
        p.at = 0.3 + i * 0.22;
      });
    },
    bridgeFall(id) {
      const parts = bridgeParts.get(id) ?? [];
      parts.forEach((p, i) => {
        // One plank stays hanging in the air, a little crooked.
        if (i === 1) {
          p.state = "stuck";
          p.spin.set(0.25, 0.4, -0.18);
          return;
        }
        p.state = "falling";
        p.at = i * 0.18;
        p.v = 0;
        p.spin.set(hash(i, 1) - 0.5, hash(i, 2) - 0.5, hash(i, 3) - 0.5).multiplyScalar(4);
      });
    },
    pressSwitch(k) {
      const s = switches.get(k);
      if (!s || s.pressed) return;
      s.pressed = true;
      s.disc.position.y = 0.01;
      const m = s.disc.material as THREE.MeshStandardMaterial;
      if (s.lamp) {
        const glass = s.lamp.getObjectByName("glass") as THREE.Mesh;
        const gm = glass.material as THREE.MeshStandardMaterial;
        gm.color.set(c.lamp);
        gm.emissive.set(c.lamp);
        gm.emissiveIntensity = 1.4;
        m.color.set(c.done);
      } else {
        m.color.set(c.done);
        m.emissive.set(c.done);
      }
    },
    rotated() {
      if (arrowsGone) return;
      arrowsGone = true;
      for (const a of arrows) a.userData.fade = true;
    },
    dust(pos) {
      for (let i = 0; i < 3; i++) {
        const p = puffs[nextPuff] as (typeof puffs)[number];
        nextPuff = (nextPuff + 1) % puffs.length;
        p.age = 0;
        p.mesh.visible = true;
        p.mesh.position.set(
          pos.x + (Math.random() - 0.5) * 0.2,
          0.04,
          pos.z + (Math.random() - 0.5) * 0.2,
        );
        p.v.set(
          (Math.random() - 0.5) * 0.5,
          0.35 + Math.random() * 0.25,
          (Math.random() - 0.5) * 0.5,
        );
      }
    },
    update(dt, clock, reduced) {
      const k = (rate: number) => (reduced ? 1 : 1 - Math.exp(-rate * dt));
      for (const parts of bridgeParts.values()) {
        for (const p of parts) {
          if (p.state === "rising") {
            p.at -= dt;
            if (p.at > 0 && !reduced) continue;
            p.mesh.position.y += (-0.08 - p.mesh.position.y) * k(6);
            if (Math.abs(p.mesh.position.y + 0.08) < 0.002) p.state = "up";
          } else if (p.state === "falling") {
            p.at -= dt;
            if (p.at > 0) continue;
            p.v += 9 * dt;
            p.mesh.position.y -= p.v * dt;
            p.mesh.rotation.x += p.spin.x * dt;
            p.mesh.rotation.z += p.spin.z * dt;
            if (p.mesh.position.y < -14) {
              p.mesh.visible = false;
              p.state = "down";
            }
          } else if (p.state === "stuck") {
            p.mesh.position.y += (-0.5 + Math.sin(clock * 0.8) * 0.06 - p.mesh.position.y) * k(2);
            p.mesh.rotation.x += (p.spin.x - p.mesh.rotation.x) * k(2);
            p.mesh.rotation.z += (p.spin.z - p.mesh.rotation.z) * k(2);
          }
        }
      }
      for (const s of switches.values()) {
        if (s.pressed) {
          if (s.light) s.light.intensity += (1.6 - s.light.intensity) * k(4);
          continue;
        }
        if (!s.lamp) {
          (s.disc.material as THREE.MeshStandardMaterial).emissiveIntensity =
            0.45 + Math.sin(clock * 2.4) * 0.3;
        }
        if (s.lamp) s.lamp.position.y = 1.25 + Math.sin(clock * 1.3 + s.disc.position.x) * 0.05;
      }
      for (const a of arrows) {
        a.rotation.y = Math.sin(clock * 1.6) * 0.35;
        a.position.y = 0.5 + Math.sin(clock * 2) * 0.04;
        if (a.userData.fade) {
          a.traverse((m) => {
            if (m instanceof THREE.Mesh) {
              const mm = m.material as THREE.MeshBasicMaterial;
              mm.opacity = Math.max(0, mm.opacity - dt * 1.5);
              if (mm.opacity <= 0) a.visible = false;
            }
          });
        }
      }
      beacon.rotation.y += dt * 1.2;
      beacon.position.y = 1 + Math.sin(clock * 2) * 0.08;
      for (const p of puffs) {
        if (p.age >= 1) continue;
        p.age += dt * 1.6;
        p.mesh.position.addScaledVector(p.v, dt);
        p.v.multiplyScalar(1 - dt * 3);
        p.mesh.scale.setScalar(1 + p.age * 2);
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - p.age);
        if (p.age >= 1) p.mesh.visible = false;
      }
    },
  };
}
