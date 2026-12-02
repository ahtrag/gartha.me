import { describe, expect, it } from "vitest";
import { Board, type LevelDef, key } from "../src/game/board";
import { level } from "../src/game/level";
import { Script, holdFor } from "../src/game/narration";
import { story } from "../src/game/story";

const make = (map: string[], extra: Partial<LevelDef> = {}) =>
  new Board({ map, chapters: [{ id: "a", fromX: 0 }], ...extra });

describe("reading the map", () => {
  it("finds start, goal, decor, stones, marks and crates", () => {
    const b = make(["@.T-aCG"]);
    expect(b.start).toEqual([0, 0]);
    expect(b.goal).toEqual([6, 0]);
    expect(b.decor).toEqual([{ at: [2, 0], kind: "tree" }]);
    expect(b.tiles.get(key(3, 0))).toBe("stone");
    expect(b.marks.get(key(4, 0))).toBe("a");
    expect(b.crates.get("crate-1")).toBe(key(5, 0));
  });

  it("splits chapters by column", () => {
    const b = new Board({
      map: ["@...."],
      chapters: [
        { id: "one", fromX: 0 },
        { id: "two", fromX: 3 },
      ],
    });
    expect(b.chapter(2)).toBe("one");
    expect(b.chapter(3)).toBe("two");
  });
});

describe("Board.path", () => {
  it("walks the shortest route around decor and skips the starting tile", () => {
    const b = make(["@R.", "..."]);
    expect(b.path(key(0, 0), key(2, 0))).toEqual([key(0, 1), key(1, 1), key(2, 1), key(2, 0)]);
  });

  it("returns null across the void", () => {
    expect(make(["@.  ."]).path(key(0, 0), key(4, 0))).toBeNull();
  });
});

describe("bridges", () => {
  const bridge = (crumbles: boolean) =>
    make(["@S==.."], { bridges: [{ id: "br", cells: "=", switches: "S", crumbles }] });

  it("raise when the switch is stepped on, once", () => {
    const b = bridge(false);
    expect(b.walkable(key(2, 0))).toBe(false);
    expect(b.stepOn(key(1, 0))).toEqual([
      { type: "switch", bridge: "br", at: [1, 0] },
      { type: "bridge", id: "br" },
      { type: "solved", puzzle: "br" },
    ]);
    expect(b.walkable(key(2, 0))).toBe(true);
    expect(b.stepOn(key(1, 0))).toEqual([]);
  });

  it("can need several switches", () => {
    const b = make(["l.l##."], { bridges: [{ id: "gate", cells: "#", switches: "l" }] });
    b.stepOn(key(0, 0));
    expect(b.walkable(key(3, 0))).toBe(false);
    b.stepOn(key(2, 0));
    expect(b.walkable(key(3, 0))).toBe(true);
  });

  it("crumble once the walker is past the far end, and not before", () => {
    const b = bridge(true);
    b.stepOn(key(1, 0));
    expect(b.stepOn(key(3, 0))).toEqual([]);
    expect(b.stepOn(key(4, 0))).toEqual([{ type: "crumbled", id: "br" }]);
    expect(b.walkable(key(2, 0))).toBe(false);
    expect(b.path(key(4, 0), key(0, 0))).toBeNull();
  });
});

describe("rotors", () => {
  const geared = () =>
    make(["@ 1  2 ."], {
      rotors: [
        { id: "r1", char: "1", horizontal: false, turns: ["r2"] },
        { id: "r2", char: "2", horizontal: true },
      ],
    });

  it("turns geared rotors together and reports solved when all line up", () => {
    const b = geared();
    expect(b.rotate("r1", key(0, 0))).toEqual([{ type: "rotated", ids: ["r1", "r2"] }]);
    expect(b.rotors.get("r2")?.horizontal).toBe(false);
    expect(b.rotate("r2", key(0, 0))).toContainEqual({ type: "solved", puzzle: "gears" });
    expect(b.path(key(0, 0), key(7, 0))).toHaveLength(7);
  });

  it("won't swing an arm out from under the walker", () => {
    const b = geared();
    b.rotate("r1", key(0, 0));
    expect(b.rotate("r1", key(1, 0))).toBeNull();
    expect(b.rotate("r1", key(2, 0))).not.toBeNull();
  });
});

describe("crates", () => {
  const withCrate = () => make(["@C..O-", "...."]);

  it("move one tile away from the walker and block walking", () => {
    const b = withCrate();
    expect(b.walkable(key(1, 0))).toBe(false);
    expect(b.push("crate-1", key(0, 0))).toEqual([
      { type: "crate-moved", id: "crate-1", to: [2, 0] },
    ]);
  });

  it("refuse pushes from a distance or into the void", () => {
    const b = withCrate();
    expect(b.push("crate-1", key(3, 0))).toBeNull();
    expect(b.push("crate-1", key(1, 1))).toBeNull();
  });

  it("fill a gap and become floor", () => {
    const b = withCrate();
    b.push("crate-1", key(0, 0));
    b.push("crate-1", key(1, 0));
    expect(b.push("crate-1", key(2, 0))).toEqual([
      { type: "gap-filled", id: "crate-1", at: [4, 0] },
      { type: "solved", puzzle: "crate" },
    ]);
    expect(b.path(key(0, 0), key(5, 0))).not.toBeNull();
  });

  it("can be reset when stuck", () => {
    const b = withCrate();
    b.push("crate-1", key(0, 0));
    expect(b.resetCrate("crate-1", key(1, 0))).toBeNull();
    expect(b.resetCrate("crate-1", key(0, 0))).toEqual([
      { type: "crate-moved", id: "crate-1", to: [1, 0] },
    ]);
  });
});

describe("the real level", () => {
  it("can be finished, and each puzzle really blocks the way", () => {
    const b = new Board(level);
    const at = (x: number, z: number) => key(x, z);
    const start = at(...b.start);
    const reach = (x: number, z: number) => b.path(start, at(x, z)) !== null;
    let here = start;
    const go = (x: number, z: number) => {
      const route = b.path(here, at(x, z));
      expect(route, `walk to ${x},${z}`).not.toBeNull();
      for (const k of route ?? []) b.stepOn(k);
      here = at(x, z);
    };

    expect(reach(...b.goal)).toBe(false);
    expect(reach(16, 5)).toBe(false);
    go(8, 6); // the switch
    go(17, 5); // across the bridge
    expect(b.bridges.get("bridge")?.fallen).toBe(true);

    go(34, 5);
    expect(b.path(here, at(44, 5))).toBeNull();
    b.rotate("gear-1", here);
    b.rotate("gear-2", here);
    expect(b.isSolved("gears")).toBe(true);

    go(47, 3); // north of the crate
    b.push("crate-1", here);
    go(46, 5);
    for (let x = 46; x <= 54; x++) {
      if (!b.crates.size) break;
      expect(b.push("crate-1", at(x, 5))).not.toBeNull();
    }
    expect(b.isSolved("crate")).toBe(true);
    here = at(54, 5);

    go(77, 4);
    expect(b.path(here, at(...b.goal))).toBeNull();
    go(70, 2);
    go(78, 5);
    go(71, 6);
    expect(b.isSolved("lanterns")).toBe(true);
    go(...b.goal);
  });

  it("has a beat for every mark on the map", () => {
    const b = new Board(level);
    const told = new Set(story.map((s) => s.on));
    for (const name of new Set(b.marks.values()))
      expect(told.has(`mark:${name}`), `mark:${name}`).toBe(true);
  });
});

describe("Script", () => {
  it("plays each beat once", () => {
    const s = new Script([
      { on: "start", lines: ["a", "b"] },
      { on: "goal", lines: ["c"] },
      { on: "start", lines: ["d"] },
    ]);
    expect(s.fire("start")).toEqual(["a", "b", "d"]);
    expect(s.fire("start")).toEqual([]);
    expect(s.fire("goal")).toEqual(["c"]);
  });

  it("holds longer lines longer, within limits", () => {
    expect(holdFor("short")).toBeLessThan(holdFor("a much longer line that takes a while to read"));
    expect(holdFor("x".repeat(500))).toBe(9000);
  });
});
