import type { LevelDef } from "./board";

// The walk, drawn from above. x runs east (left to right), z runs south (top
// to bottom). Four chapters, each with one puzzle that blocks the way on:
//
//   home   nature. Step on the stone (S) to raise the bridge (=), which falls
//          away once you're across: there's no going back.
//   work   geometry. Three geared platforms (1 2 3) have to line up.
//   play   a classic. Push the crate (C) into the hole (O) in the path.
//   rest   evening. Light the three lanterns (l) to open the gate (#) home.
//
// Key:  .  ground       -  stepping stone   @  start      G  goal
//       T  tree  B bush  R rock  L lamp  P pillar  K block  H house   (can't be walked through)
//       a–z (except l)  a narration mark: story.ts can play lines there as "mark:<letter>"
export const level: LevelDef = {
  map: [
    "",
    "   TTB                    P.K.P                                        T..L",
    "  T.....R                .......L              TB.                    l.......T   H",
    " B........T             K..........          .......                ...........  ...",
    " .@........====--       ...........         ...C......              T..........##..G",
    " T.R.......     ...     P.......... 1  2  3 ..........-O--    ...---..........l  .L.",
    "  ..B...S.      B..-- --..K........         B.........   ..  .. B    ..l...L..",
    "   T.....B          ---  L....P...           .....R.     ..  --        B..T",
    "     BR                    P....               B...       ----",
  ],
  bridges: [
    { id: "bridge", cells: "=", switches: "S", crumbles: true },
    { id: "lanterns", cells: "#", switches: "l" },
  ],
  rotors: [
    { id: "gear-1", char: "1", horizontal: false, turns: ["gear-2"] },
    { id: "gear-2", char: "2", horizontal: true, turns: ["gear-3"] },
    { id: "gear-3", char: "3", horizontal: false },
  ],
  chapters: [
    { id: "home", fromX: 0 },
    { id: "work", fromX: 19 },
    { id: "play", fromX: 43 },
    { id: "rest", fromX: 60 },
  ],
};

/** Which puzzle blocks each chapter. */
export const puzzleOf: Record<string, string> = {
  home: "bridge",
  work: "gears",
  play: "crate",
  rest: "lanterns",
};

/**
 * The middle of each puzzle. While the walker is near an unsolved one, the
 * camera leans toward it so the whole puzzle is in view, even on a phone.
 */
export const puzzleView: Record<string, [x: number, z: number]> = {
  home: [7, 5],
  work: [41, 5],
  play: [50, 4],
  rest: [74, 4],
};

/**
 * Shown only if the walker has been standing about in a chapter with its
 * puzzle unsolved for a while. The world should explain itself first.
 */
export const hints: Record<string, string> = {
  home: "Something on this island glows. Try standing on it.",
  work: "Tap a platform to turn it. Each one turns its neighbour on the right too.",
  play: "Walk into the crate to push it. The path ahead has a hole in it.",
  rest: "Three lanterns, three stones. Step on each one.",
};

/** How each chapter looks: sky, fog and light shift as the walk goes on. */
export interface Mood {
  sky: string;
  fog: number;
  sun: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  /** Musical key of the chapter's pad, as frequencies. */
  chord: number[];
}

export const moods: Record<string, Mood> = {
  home: {
    sky: "#f6eedf",
    fog: 0xf3e9d8,
    sun: 0xfff0d8,
    sunIntensity: 2.2,
    hemiSky: 0xfff6e8,
    hemiGround: 0xd9c6b4,
    hemiIntensity: 1.6,
    chord: [146.83, 220, 293.66, 369.99], // D major
  },
  work: {
    sky: "#e4e9ee",
    fog: 0xdfe5ea,
    sun: 0xf4f6ff,
    sunIntensity: 2.4,
    hemiSky: 0xeef3ff,
    hemiGround: 0xb9c1cc,
    hemiIntensity: 1.5,
    chord: [130.81, 196, 246.94, 329.63], // C major 7
  },
  play: {
    sky: "#f3e6ee",
    fog: 0xf0e2ea,
    sun: 0xfff2f6,
    sunIntensity: 2.2,
    hemiSky: 0xfff0f6,
    hemiGround: 0xd7c0cf,
    hemiIntensity: 1.6,
    chord: [164.81, 246.94, 329.63, 415.3], // E major
  },
  rest: {
    sky: "#f1d9bd",
    fog: 0xe9cdb0,
    sun: 0xffc98a,
    sunIntensity: 1.8,
    hemiSky: 0xffe2bf,
    hemiGround: 0xa98b7a,
    hemiIntensity: 1.2,
    chord: [146.83, 220, 277.18, 329.63], // D major add9, home again
  },
};
