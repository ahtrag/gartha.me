// The game's rules, with no rendering: which tiles can be walked on, how the
// walker finds a path, and what the puzzle pieces do (switch bridges that can
// crumble behind you, lantern gates, geared platforms, crates that fill
// gaps). The renderer reads this state and animates whatever changed.
//
// A level is drawn as ASCII, one string per row (z), one character per tile
// (x). See MAP_KEY for what each character means.

export type Cell = readonly [x: number, z: number];
export type Key = string;

export const key = (x: number, z: number): Key => `${x},${z}`;
export const unkey = (k: Key): Cell => {
  const [x, z] = k.split(",").map(Number) as [number, number];
  return [x, z];
};

export const DIRS: readonly Cell[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export const MAP_KEY = {
  ground: ".",
  stone: "-",
  start: "@",
  goal: "G",
  crate: "C",
  gap: "O",
  decor: { T: "tree", B: "bush", R: "rock", L: "lamp", P: "pillar", K: "block", H: "house" },
} as const;

export type DecorKind = (typeof MAP_KEY.decor)[keyof typeof MAP_KEY.decor];

export interface BridgeDef {
  id: string;
  /** Map character for this bridge's planks. */
  cells: string;
  /** Map character for its switches. Every switch must be stepped on. */
  switches: string;
  /** Falls away once the walker is past its far end. */
  crumbles?: boolean;
}

export interface RotorDef {
  id: string;
  /** Map character for the pivot. Its arms reach one tile either side. */
  char: string;
  /** Arms point east-west when true, north-south when false. */
  horizontal: boolean;
  /** Turning this rotor also turns these ones, like meshed gears. */
  turns?: string[];
}

export interface LevelDef {
  map: string[];
  bridges?: BridgeDef[];
  rotors?: RotorDef[];
  /** Chapters run west to east; each starts at a column. */
  chapters: { id: string; fromX: number }[];
}

export type TileKind = "ground" | "stone";

export type BoardEvent =
  | { type: "switch"; bridge: string; at: Cell }
  | { type: "bridge"; id: string }
  | { type: "crumbled"; id: string }
  | { type: "rotated"; ids: string[] }
  | { type: "crate-moved"; id: string; to: Cell }
  | { type: "gap-filled"; id: string; at: Cell }
  | { type: "mark"; name: string }
  | { type: "solved"; puzzle: string };

interface Bridge extends BridgeDef {
  keys: Key[];
  switchKeys: Key[];
  pressed: Set<Key>;
  raised: boolean;
  fallen: boolean;
  farX: number;
}

interface Rotor extends RotorDef {
  pivot: Cell;
  turns: string[];
}

export class Board {
  readonly def: LevelDef;
  /** Permanent walkable ground, by kind (decor tiles are not in here). */
  readonly tiles = new Map<Key, TileKind>();
  readonly decor: { at: Cell; kind: DecorKind }[] = [];
  readonly marks = new Map<Key, string>();
  readonly bridges = new Map<string, Bridge>();
  readonly rotors = new Map<string, Rotor>();
  /** Crate id to the tile it sits on. */
  readonly crates = new Map<string, Key>();
  readonly crateHome = new Map<string, Key>();
  readonly gaps = new Set<Key>();
  readonly filled = new Set<Key>();
  start: Cell = [0, 0];
  goal: Cell = [0, 0];
  private solved = new Set<string>();

  constructor(def: LevelDef) {
    this.def = def;
    const bridgeByCell = new Map((def.bridges ?? []).map((b) => [b.cells, b]));
    const bridgeBySwitch = new Map((def.bridges ?? []).map((b) => [b.switches, b]));
    const rotorByChar = new Map((def.rotors ?? []).map((r) => [r.char, r]));
    for (const b of def.bridges ?? []) {
      this.bridges.set(b.id, {
        ...b,
        keys: [],
        switchKeys: [],
        pressed: new Set(),
        raised: false,
        fallen: false,
        farX: Number.NEGATIVE_INFINITY,
      });
    }
    const decorKinds = MAP_KEY.decor as Record<string, DecorKind>;

    def.map.forEach((row, z) => {
      [...row].forEach((c, x) => {
        const k = key(x, z);
        if (c === " ") return;
        if (c === MAP_KEY.stone) return void this.tiles.set(k, "stone");
        const decor = decorKinds[c];
        if (decor) return void this.decor.push({ at: [x, z], kind: decor });
        const bridge = bridgeByCell.get(c);
        if (bridge) {
          const b = this.bridges.get(bridge.id) as Bridge;
          b.keys.push(k);
          b.farX = Math.max(b.farX, x);
          return;
        }
        const rotor = rotorByChar.get(c);
        if (rotor) {
          this.rotors.set(rotor.id, { ...rotor, pivot: [x, z], turns: rotor.turns ?? [] });
          return;
        }
        if (c === MAP_KEY.gap) return void this.gaps.add(k);

        // Everything else is ground with something on it.
        this.tiles.set(k, "ground");
        const sw = bridgeBySwitch.get(c);
        if (sw) (this.bridges.get(sw.id) as Bridge).switchKeys.push(k);
        else if (c === MAP_KEY.start) this.start = [x, z];
        else if (c === MAP_KEY.goal) this.goal = [x, z];
        else if (c === MAP_KEY.crate) {
          const id = `crate-${this.crates.size + 1}`;
          this.crates.set(id, k);
          this.crateHome.set(id, k);
        } else if (/[a-z]/.test(c)) this.marks.set(k, c);
      });
    });
  }

  chapter(x: number): string {
    let id = this.def.chapters[0]?.id ?? "";
    for (const c of this.def.chapters) if (x >= c.fromX) id = c.id;
    return id;
  }

  rotorCells(r: Rotor): Key[] {
    const [x, z] = r.pivot;
    return r.horizontal
      ? [key(x - 1, z), key(x, z), key(x + 1, z)]
      : [key(x, z - 1), key(x, z), key(x, z + 1)];
  }

  /** Tile has ground under it, whether or not a crate is standing there. */
  hasGround(k: Key): boolean {
    if (this.tiles.has(k) || this.filled.has(k)) return true;
    for (const b of this.bridges.values()) {
      if (b.raised && !b.fallen && b.keys.includes(k)) return true;
    }
    for (const r of this.rotors.values()) {
      if (this.rotorCells(r).includes(k)) return true;
    }
    return false;
  }

  crateAt(k: Key): string | undefined {
    for (const [id, at] of this.crates) if (at === k) return id;
    return undefined;
  }

  walkable(k: Key): boolean {
    return this.hasGround(k) && this.crateAt(k) === undefined;
  }

  /** Shortest walk from `from` to `to`, excluding `from`. Null when unreachable. */
  path(from: Key, to: Key): Key[] | null {
    if (from === to) return [];
    if (!this.walkable(to)) return null;
    const prev = new Map<Key, Key>([[from, from]]);
    const queue: Key[] = [from];
    while (queue.length) {
      const cur = queue.shift() as Key;
      const [x, z] = unkey(cur);
      for (const [dx, dz] of DIRS) {
        const next = key(x + dx, z + dz);
        if (prev.has(next) || !this.walkable(next)) continue;
        prev.set(next, cur);
        if (next === to) {
          const out: Key[] = [];
          for (let k = to; k !== from; k = prev.get(k) as Key) out.unshift(k);
          return out;
        }
        queue.push(next);
      }
    }
    return null;
  }

  /**
   * The walker has arrived on tile `k`: press switches, pass narration marks,
   * and let crumbling bridges fall once they're behind.
   */
  stepOn(k: Key): BoardEvent[] {
    const events: BoardEvent[] = [];
    const [x] = unkey(k);
    for (const b of this.bridges.values()) {
      if (!b.raised && b.switchKeys.includes(k) && !b.pressed.has(k)) {
        b.pressed.add(k);
        events.push({ type: "switch", bridge: b.id, at: unkey(k) });
        if (b.pressed.size === b.switchKeys.length) {
          b.raised = true;
          events.push({ type: "bridge", id: b.id }, ...this.markSolved(b.id));
        }
      }
      if (b.crumbles && b.raised && !b.fallen && x > b.farX && !b.keys.includes(k)) {
        b.fallen = true;
        events.push({ type: "crumbled", id: b.id });
      }
    }
    const mark = this.marks.get(k);
    if (mark) events.push({ type: "mark", name: mark });
    return events;
  }

  /**
   * Turn a rotor a quarter (and every rotor it is geared to). Refused while the
   * walker stands on an arm that would swing away.
   */
  rotate(id: string, walkerAt: Key): BoardEvent[] | null {
    const rotor = this.rotors.get(id);
    if (!rotor) return null;
    const ids = [id, ...rotor.turns.filter((t) => t !== id && this.rotors.has(t))];
    for (const rid of ids) {
      const r = this.rotors.get(rid) as Rotor;
      const arms = this.rotorCells(r).filter((c) => c !== key(...r.pivot));
      if (arms.includes(walkerAt)) return null;
    }
    for (const rid of ids) {
      const r = this.rotors.get(rid) as Rotor;
      r.horizontal = !r.horizontal;
    }
    const events: BoardEvent[] = [{ type: "rotated", ids }];
    if ([...this.rotors.values()].every((r) => r.horizontal))
      events.push(...this.markSolved("gears"));
    return events;
  }

  /** Where the walker must stand to push this crate one tile in each direction it can go. */
  pushSpots(crateId: string): { from: Key; dir: Cell }[] {
    const at = this.crates.get(crateId);
    if (!at) return [];
    const [x, z] = unkey(at);
    return DIRS.filter(([dx, dz]) => this.canPushTo(key(x + dx, z + dz))).map((dir) => ({
      from: key(x - dir[0], z - dir[1]),
      dir,
    }));
  }

  private canPushTo(k: Key): boolean {
    return (this.gaps.has(k) && !this.filled.has(k)) || this.walkable(k);
  }

  /** The walker at `from` shoves the crate next to it. Null when it won't budge. */
  push(crateId: string, from: Key): BoardEvent[] | null {
    const at = this.crates.get(crateId);
    if (!at) return null;
    const [cx, cz] = unkey(at);
    const [fx, fz] = unkey(from);
    const dx = cx - fx;
    const dz = cz - fz;
    if (Math.abs(dx) + Math.abs(dz) !== 1) return null;
    const dest = key(cx + dx, cz + dz);
    if (this.gaps.has(dest) && !this.filled.has(dest)) {
      this.crates.delete(crateId);
      this.filled.add(dest);
      return [{ type: "gap-filled", id: crateId, at: unkey(dest) }, ...this.markSolved("crate")];
    }
    if (!this.walkable(dest)) return null;
    this.crates.set(crateId, dest);
    return [{ type: "crate-moved", id: crateId, to: unkey(dest) }];
  }

  /**
   * Put a crate back where it started, for when it's been shoved into a corner.
   * Refused if the walker is standing on that tile.
   */
  resetCrate(crateId: string, walkerAt: Key): BoardEvent[] | null {
    const home = this.crateHome.get(crateId);
    if (!home || !this.crates.has(crateId) || home === walkerAt) return null;
    this.crates.set(crateId, home);
    return [{ type: "crate-moved", id: crateId, to: unkey(home) }];
  }

  isSolved(puzzle: string): boolean {
    return this.solved.has(puzzle);
  }

  private markSolved(puzzle: string): BoardEvent[] {
    if (this.solved.has(puzzle)) return [];
    this.solved.add(puzzle);
    return [{ type: "solved", puzzle }];
  }
}
