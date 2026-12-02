import type { Beat, Trigger } from "./story";

/** Remembers which beats have played, so each one is told only once. */
export class Script {
  private played = new Set<number>();
  constructor(private beats: Beat[]) {}

  /** Lines for every not-yet-played beat on this trigger. */
  fire(trigger: Trigger): string[] {
    const out: string[] = [];
    this.beats.forEach((b, i) => {
      if (b.on !== trigger || this.played.has(i)) return;
      this.played.add(i);
      out.push(...b.lines);
    });
    return out;
  }
}

/** How long a line stays up: a base read time plus time per character. */
export const holdFor = (line: string) => Math.min(9000, 2800 + line.length * 65);

/**
 * Shows queued lines one at a time in `el`: each fades in from a blur, holds
 * for a time that scales with its length, then fades out. `onLine` fires as
 * each line appears, so a note can land on it.
 */
export function createNarrator(
  el: HTMLElement,
  opts: { reduced?: boolean; onLine?: (line: string) => void } = {},
) {
  const queue: string[] = [];
  const gap = opts.reduced ? 0 : 900;
  let busy = false;
  let timer = 0;
  let current: HTMLElement | null = null;
  let shownAt = 0;

  const fadeOut = () => {
    window.clearTimeout(timer);
    current?.classList.remove("in");
    current?.classList.add("out");
    timer = window.setTimeout(next, gap);
  };

  const next = () => {
    const line = queue.shift();
    if (line === undefined) {
      busy = false;
      current = null;
      return;
    }
    busy = true;
    const p = document.createElement("p");
    p.className = "line";
    p.textContent = line;
    el.replaceChildren(p);
    current = p;
    shownAt = performance.now();
    requestAnimationFrame(() => p.classList.add("in"));
    opts.onLine?.(line);
    timer = window.setTimeout(fadeOut, holdFor(line));
  };

  return {
    say(lines: string[]) {
      if (!lines.length) return;
      queue.push(...lines);
      if (!busy) {
        next();
        return;
      }
      // Only when the walker has got well ahead of the story (two or more
      // lines waiting) does the line on screen finish early, after a fair read.
      if (queue.length >= 2 && current?.classList.contains("in")) {
        const left = Math.max(0, 2200 - (performance.now() - shownAt));
        window.clearTimeout(timer);
        timer = window.setTimeout(fadeOut, left);
      }
    },
    clear() {
      queue.length = 0;
      window.clearTimeout(timer);
      busy = false;
      current = null;
      el.replaceChildren();
    },
    get busy() {
      return busy || queue.length > 0;
    },
  };
}
