// The narration, and the only file to edit to tell the story.
//
// Each beat plays its lines once, one after another, when its trigger fires:
//   "start"              the lantern is lit and the walk begins
//   "chapter:<id>"       the walker first enters a chapter (home, work, play, rest)
//   "mark:<letter>"      the walker steps on that letter in the map in level.ts
//   "solved:<puzzle>"    a puzzle is finished (bridge, gears, crate, lanterns)
//   "fallen:bridge"      the bridge out of home has fallen away behind you
//   "goal"               the walker reaches the end
//
// The marks are spread along the paths so there is walking between lines.
// A line stays on screen for a time based on its length, so short lines
// read as pauses and long ones as thoughts. Marks are optional: the map in
// level.ts has none right now, but any lowercase letter (except l) placed
// on it becomes one.

export type Trigger =
  | "start"
  | "goal"
  | `chapter:${string}`
  | `mark:${string}`
  | `solved:${string}`
  | `fallen:${string}`;

export interface Beat {
  on: Trigger;
  lines: string[];
}

export const title = "Save File";
export const subtitle = "A short walk through Gartha's story.";

// Four beats, one for each chapter. Each is a thought and its turn, and
// the world says the rest: the bridge that falls behind you, the night that
// only ends at home.
export const story: Beat[] = [
  // In the dark, before anything can be seen.
  {
    on: "start",
    lines: ["Nobody hands you a map.", "Just a small light, and enough ground for the next step."],
  },
  // Work.
  {
    on: "chapter:work",
    lines: [
      "These days the machines do most of the typing.",
      "The part that's still mine is deciding what's worth making.",
    ],
  },
  // Play.
  {
    on: "chapter:play",
    lines: [
      "At night I play the old games, the ones with an ending.",
      "It's good to be reminded that things can be finished.",
    ],
  },
  // Home, as the day finally comes up.
  {
    on: "goal",
    lines: [
      "For a long time I thought the light was the one I carried.",
      "It was the one they kept on at home, so I could find my way back.",
    ],
  },
];

export const ending = {
  heading: "Thanks for walking with me.",
  body: "Software engineer at Imajinyata by day, husband and father always, and a player of old games by night.",
};
