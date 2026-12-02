import * as THREE from "three";
import { Board, type BoardEvent, type Key, key, unkey } from "./board";
import { type Mood, hints, level, moods, puzzleOf, puzzleView } from "./level";
import { Script, createNarrator } from "./narration";
import { createSound } from "./sound";
import { story } from "./story";
import { Walker } from "./walker";
import { buildWorld } from "./world";

// Wires everything together: renderer and camera, input (tap or click to
// walk, arrow keys or WASD to step), puzzle events, narration, sound and the
// animation loop.
//
// The walk opens in the dark and stays at night until he is home. The
// lantern lights first and a faint moonlight comes up around him, so there
// is never a loading screen to look at. The tint of the night, the fog and
// the music shift with each chapter. On the last stretch the camera lowers
// toward him, moving only as he moves, and when he reaches home, the day
// finally comes up.

export interface GameUI {
  narration: HTMLElement;
  hint: HTMLElement;
  reset: HTMLButtonElement;
  onEnd: () => void;
}

export interface Game {
  pause(): void;
  resume(): void;
  setMuted(muted: boolean): void;
  destroy(): void;
}

const CAM_HIGH = new THREE.Vector3(12, 12, 12);
const CAM_LOW = new THREE.Vector3(14.6, 4.6, 14.6);
const DARK = new THREE.Color(0x0d0e12);
const MOON = new THREE.Color(0xa9b8dc);
const MOON_SKY = new THREE.Color(0x8a9bc4);
const MOON_GROUND = new THREE.Color(0x2a2630);
/** Seconds standing about with a puzzle unsolved before its hint appears. */
const HINT_AFTER = 28;

const KEY_DIRS: Record<string, [number, number]> = {
  ArrowUp: [0, -1],
  KeyW: [0, -1],
  ArrowDown: [0, 1],
  KeyS: [0, 1],
  ArrowLeft: [-1, 0],
  KeyA: [-1, 0],
  ArrowRight: [1, 0],
  KeyD: [1, 0],
};

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function startGame(
  host: HTMLElement,
  ui: GameUI,
  opts: { reduced?: boolean; muted?: boolean } = {},
): Game {
  const reduced = !!opts.reduced;
  const board = new Board(level);
  const script = new Script(story);
  const sound = createSound(!!opts.muted);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  host.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = DARK.clone();
  scene.fog = new THREE.Fog(DARK.clone(), 21, 40);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -100, 200);
  const hemi = new THREE.HemisphereLight(0xfff6e8, 0xd9c6b4, 0);
  const sun = new THREE.DirectionalLight(0xfff0d8, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -11,
    right: 11,
    top: 11,
    bottom: -11,
    near: 0.5,
    far: 50,
  });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(hemi, sun, sun.target);

  const world = buildWorld(scene, board);
  const walker = new Walker(key(...board.start), { fast: reduced });
  scene.add(walker.group);

  // --- mood: the look of the current chapter, eased toward -----------------
  const startChapter = board.chapter(board.start[0]);
  const first = moods[startChapter] as Mood;
  const mood = {
    sky: new THREE.Color(first.sky),
    fog: new THREE.Color(first.fog),
    sun: new THREE.Color(first.sun),
    hemiSky: new THREE.Color(first.hemiSky),
    hemiGround: new THREE.Color(first.hemiGround),
    sunI: first.sunIntensity,
    hemiI: first.hemiIntensity,
  };
  const tmp = new THREE.Color();
  /** Goes from 0 to 1 once he is home: the light coming up. */
  let dawnT = 0;
  const nightSky = new THREE.Color();

  const focus = walker.group.position.clone();
  const camOffset = CAM_HIGH.clone();

  const resize = () => {
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    renderer.setSize(w, h, false);
    const aspect = w / h;
    // Show about 10.5 tiles of height, and at least 8 tiles across on phones.
    const viewH = Math.max(10.5, 8 / aspect);
    camera.left = (-viewH * aspect) / 2;
    camera.right = (viewH * aspect) / 2;
    camera.top = viewH / 2;
    camera.bottom = -viewH / 2;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  // --- narration, with a note under each line ------------------------------
  let chapter = startChapter;
  let noteIndex = 0;
  const narrator = createNarrator(ui.narration, {
    reduced,
    onLine: () => {
      const chord = (moods[chapter] as Mood).chord;
      const f = (chord[noteIndex % chord.length] as number) * 2;
      noteIndex += noteIndex % 3 === 2 ? 2 : 1;
      sound.note(f, { gain: 0.05, length: 3.2 });
    },
  });
  const tell = (trigger: Parameters<Script["fire"]>[0]) => narrator.say(script.fire(trigger));

  // --- hints: only once the walker seems stuck -----------------------------
  let stuckFor = 0;
  const refreshHint = () => {
    const puzzle = puzzleOf[chapter];
    const open = puzzle !== undefined && !board.isSolved(puzzle);
    const text = open && stuckFor > HINT_AFTER ? (hints[chapter] ?? "") : "";
    if (ui.hint.textContent !== text) {
      ui.hint.textContent = text;
      ui.hint.dataset.on = String(text !== "");
    }
    const crate = [...board.crates.keys()][0];
    ui.reset.hidden = !(
      chapter === "play" &&
      open &&
      crate !== undefined &&
      board.crates.get(crate) !== board.crateHome.get(crate)
    );
  };
  const flashHint = (text: string) => {
    ui.hint.textContent = text;
    ui.hint.dataset.on = "true";
    ui.hint.classList.remove("nudge");
    void ui.hint.offsetWidth;
    ui.hint.classList.add("nudge");
    window.setTimeout(() => {
      if (ui.hint.textContent === text) ui.hint.dataset.on = "false";
    }, 2400);
  };

  // --- puzzle events -----------------------------------------------------
  let clock = 0;
  let ended = false;
  let endAt = 0;
  let lanternsLit = 0;

  const handle = (events: BoardEvent[] | null) => {
    for (const e of events ?? []) {
      const chord = (moods[chapter] as Mood).chord;
      if (e.type === "switch") {
        world.pressSwitch(key(...e.at));
        stuckFor = 0;
        if (e.bridge === "lanterns") {
          sound.note((chord[lanternsLit % chord.length] as number) * 2, { gain: 0.08, length: 3 });
          lanternsLit++;
        } else {
          sound.chime();
        }
      } else if (e.type === "bridge") {
        world.bridgeRaise(e.id);
        window.setTimeout(() => sound.arpeggio(chord.map((f) => f * 2)), 300);
      } else if (e.type === "crumbled") {
        world.bridgeFall(e.id);
        sound.rumble();
        tell(`fallen:${e.id}`);
      } else if (e.type === "rotated") {
        world.rotated();
        stuckFor = 0;
        sound.clunk();
        for (const id of e.ids) {
          const g = world.rotors.get(id);
          if (g) g.userData.target += Math.PI / 2;
        }
      } else if (e.type === "crate-moved") {
        stuckFor = 0;
        sound.scrape();
        world.crates.get(e.id)?.userData.target.set(e.to[0], 0.43, e.to[1]);
      } else if (e.type === "gap-filled") {
        sound.scrape();
        window.setTimeout(() => sound.thud(), 180);
        const g = world.crates.get(e.id);
        if (g) {
          g.userData.target.set(e.at[0], -0.45, e.at[1]);
          g.traverse((ch) => {
            ch.userData.crate = undefined;
            ch.userData.key = key(...e.at);
          });
        }
      } else if (e.type === "mark") {
        tell(`mark:${e.name}`);
      } else if (e.type === "solved") {
        if (e.puzzle !== "bridge")
          window.setTimeout(() => sound.arpeggio(chord.map((f) => f * 2)), 250);
        tell(`solved:${e.puzzle}`);
      }
    }
    refreshHint();
  };

  // --- walking and pushing ----------------------------------------------
  const goalKey = key(...board.goal);

  const arrive = (k: Key) => {
    const [x] = unkey(k);
    const ch = board.chapter(x);
    if (ch !== chapter) {
      chapter = ch;
      stuckFor = 0;
      sound.pad((moods[ch] as Mood).chord);
      tell(`chapter:${ch}`);
    }
    handle(board.stepOn(k));
    if (k === goalKey && !ended) {
      ended = true;
      endAt = clock;
      tell("goal");
      ui.hint.dataset.on = "false";
    }
  };

  const tryPush = (crate: string) => {
    const at = board.crates.get(crate);
    if (!at) return;
    const [cx, cz] = unkey(at);
    const [wx, wz] = unkey(walker.at);
    walker.face(cx - wx, cz - wz);
    const res = board.push(crate, walker.at);
    if (!res) {
      flashHint("It won't move that way.");
      return;
    }
    handle(res);
    // Follow the crate into the space it left, like shoving it along.
    walker.walk([at]);
  };

  /** The walker is following a route from a tap or click (not from keys). */
  let onRoute = false;
  const walkTo = (target: Key) => {
    pendingKeys.length = 0;
    const route = board.path(walker.at, target);
    if (route) {
      walker.walk(route);
      onRoute = true;
    }
  };

  /**
   * Tapping a crate next to the walker shoves it away. From further off it
   * only walks over to the nearest side it can be pushed from, so a tap meant
   * for a tile hidden behind the crate never shoves it by surprise.
   */
  const goPush = (crate: string) => {
    const at = board.crates.get(crate);
    if (!at) return;
    const [cx, cz] = unkey(at);
    const [wx, wz] = unkey(walker.at);
    if (Math.abs(cx - wx) + Math.abs(cz - wz) === 1) {
      tryPush(crate);
      return;
    }
    let best: Key[] | null = null;
    for (const spot of board.pushSpots(crate)) {
      const route = board.path(walker.at, spot.from);
      if (route && (!best || route.length < best.length)) best = route;
    }
    if (best) {
      pendingKeys.length = 0;
      walker.walk(best);
      onRoute = true;
    } else flashHint("There's no room to push it from here.");
  };

  // --- input -----------------------------------------------------------
  let running = true;
  /** The opening plays out before the walker can be moved. */
  const canPlay = () => running && !ended && clock > (reduced ? 0 : 2.4);

  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  type Pick = { crate: string } | { rotor: string } | { key: Key } | null;
  const pick = (ev: PointerEvent): Pick => {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    for (const hit of ray.intersectObjects(world.pickables, false)) {
      const d = hit.object.userData;
      if (d.crate) return { crate: d.crate as string };
      if (d.rotor) {
        if (!board.isSolved("gears")) return { rotor: d.rotor as string };
        return { key: key(Math.round(hit.point.x), Math.round(hit.point.z)) };
      }
      if (d.key) return { key: d.key as Key };
      const keys = world.instanceKeys.get(hit.object);
      if (keys && hit.instanceId !== undefined) {
        const k = keys[hit.instanceId] as Key;
        if (d.bridge && !board.hasGround(k)) continue;
        return { key: k };
      }
    }
    return null;
  };

  let down: { x: number; y: number } | null = null;
  const onDown = (ev: PointerEvent) => {
    down = { x: ev.clientX, y: ev.clientY };
  };
  const onUp = (ev: PointerEvent) => {
    if (!down || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 8 || !canPlay()) return;
    down = null;
    const p = pick(ev);
    if (!p) return;
    if ("rotor" in p) {
      const res = board.rotate(p.rotor, walker.at);
      if (res) handle(res);
      else flashHint("Step off the platform before turning it.");
    } else if ("crate" in p) {
      goPush(p.crate);
    } else {
      walkTo(p.key);
    }
  };
  const onMove = (ev: PointerEvent) => {
    if (ev.pointerType !== "mouse") return;
    const p = pick(ev);
    const k = p && "key" in p ? p.key : undefined;
    if (k && board.walkable(k) && canPlay()) {
      const [x, z] = unkey(k);
      world.hover.position.set(x, 0.02, z);
      world.hover.visible = true;
    } else {
      world.hover.visible = false;
    }
    renderer.domElement.style.cursor = p && canPlay() ? "pointer" : "default";
  };
  const el = renderer.domElement;
  el.addEventListener("pointerdown", onDown);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointermove", onMove);

  /** One step (or shove) in a grid direction from where the walker stands. */
  const stepToward = (dir: [number, number]) => {
    onRoute = false;
    const [x, z] = unkey(walker.at);
    const next = key(x + dir[0], z + dir[1]);
    const crate = board.crateAt(next);
    if (crate) tryPush(crate);
    else if (board.walkable(next)) walker.walk([next]);
    else walker.face(dir[0], dir[1]);
  };
  // Taps pressed mid-step wait here and play out as each step lands, so
  // every tap is one step even when tapping faster than he walks. A held
  // key's auto-repeat is never queued: it only steps when he's free, so he
  // stops as soon as the key is let go instead of running on.
  const pendingKeys: [number, number][] = [];
  const onKey = (ev: KeyboardEvent) => {
    const dir = KEY_DIRS[ev.code];
    if (!dir || !canPlay()) return;
    ev.preventDefault();
    if (!walker.moving && !pendingKeys.length) {
      stepToward(dir);
      return;
    }
    if (ev.repeat) return;
    // Keys take over from a tapped route: finish this step, then follow them.
    if (onRoute) {
      walker.stop();
      onRoute = false;
    }
    if (pendingKeys.length < 8) pendingKeys.push(dir);
  };
  window.addEventListener("keydown", onKey);

  const onReset = () => {
    const crate = [...board.crates.keys()][0];
    if (crate) handle(board.resetCrate(crate, walker.at));
  };
  ui.reset.addEventListener("click", onReset);

  // --- loop --------------------------------------------------------------
  let raf = 0;
  let last = performance.now();
  const ease = (rate: number, dt: number) => (reduced ? 1 : 1 - Math.exp(-rate * dt));
  const onStep = (pos: THREE.Vector3) => {
    sound.step(world.surface(walker.at));
    world.dust(pos);
  };
  const sunOffset = new THREE.Vector3(-6, 14, 8);
  const focusTarget = new THREE.Vector3();
  const viewPoint = new THREE.Vector3();

  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock += dt;

    walker.update(dt, (k) => board.walkable(k), arrive, onStep);
    if (!walker.moving) onRoute = false;
    const queued = !walker.moving && canPlay() ? pendingKeys.shift() : undefined;
    if (queued) stepToward(queued);
    world.update(dt, clock, reduced);
    for (const g of world.rotors.values())
      g.rotation.y += (g.userData.target - g.rotation.y) * ease(9, dt);
    for (const g of world.crates.values()) g.position.lerp(g.userData.target, ease(12, dt));

    // The walk happens at night. The lantern catches first, then a faint
    // moonlight comes up so the way can be read. Daylight only arrives once
    // he is home, and rises while the last line is read.
    const flicker = 0.9 + Math.sin(clock * 13) * 0.05 + Math.sin(clock * 29) * 0.04;
    const lit = reduced ? 1 : smoothstep(0.5, 1.6, clock);
    const night = reduced ? 1 : smoothstep(2.6, 8, clock);
    if (ended) dawnT = reduced ? 1 : Math.min(1, dawnT + dt / 7);
    const dawn = smoothstep(0, 1, dawnT);
    const dark = String(dawn < 0.45);
    if (ui.narration.dataset.dark !== dark) ui.narration.dataset.dark = dark;
    walker.light.intensity = lit * flicker * (3 - dawn * 2);
    (walker.flame.material as THREE.MeshStandardMaterial).emissiveIntensity = lit * 2 * flicker;

    // Chapter mood, eased so a new chapter arrives like weather. At night
    // it only tints the dark; at dawn it becomes the light itself.
    const target = moods[chapter] as Mood;
    const m = ease(0.5, dt);
    mood.sky.lerp(tmp.set(target.sky), m);
    mood.fog.lerp(tmp.set(target.fog), m);
    mood.sun.lerp(tmp.set(target.sun), m);
    mood.hemiSky.lerp(tmp.set(target.hemiSky), m);
    mood.hemiGround.lerp(tmp.set(target.hemiGround), m);
    mood.sunI += (target.sunIntensity - mood.sunI) * m;
    mood.hemiI += (target.hemiIntensity - mood.hemiI) * m;
    // Colours mix in linear space, so a tiny amount of the sky is plenty.
    nightSky.copy(DARK).lerp(mood.sky, 0.022 * night);
    (scene.background as THREE.Color).copy(nightSky).lerp(mood.sky, dawn);
    (scene.fog as THREE.Fog).color.copy(nightSky).lerp(mood.fog, dawn);
    sun.color.copy(MOON).lerp(mood.sun, dawn);
    sun.intensity = 0.4 * night * (1 - dawn) + mood.sunI * dawn;
    hemi.color.copy(MOON_SKY).lerp(mood.hemiSky, dawn);
    hemi.groundColor.copy(MOON_GROUND).lerp(mood.hemiGround, dawn);
    hemi.intensity = 0.05 + 0.6 * night * (1 - dawn) + mood.hemiI * dawn;

    // Camera: follow the walker; on the last stretch, lower toward him. The
    // lowering is tied to where he is, so when he stops, it stops.
    focusTarget.copy(walker.group.position);
    const puzzle = puzzleOf[chapter];
    const view = puzzleView[chapter];
    if (puzzle && view && !board.isSolved(puzzle)) {
      viewPoint.set(view[0], 0, view[1]);
      const near = 1 - smoothstep(4, 9, focusTarget.distanceTo(viewPoint));
      focusTarget.lerp(viewPoint, near * 0.6);
    }
    focus.lerp(focusTarget, ease(2.2, dt));
    const low = smoothstep(74, 83, walker.group.position.x);
    camOffset.lerpVectors(CAM_HIGH, CAM_LOW, low);
    camera.position.copy(focus).add(camOffset);
    camera.lookAt(focus.x, focus.y + low * 0.6, focus.z);
    sun.position.copy(focus).add(sunOffset);
    sun.target.position.copy(focus);

    if (!ended && canPlay() && !walker.moving) {
      stuckFor += dt;
      if (stuckFor > HINT_AFTER && stuckFor - dt <= HINT_AFTER) refreshHint();
    }

    renderer.render(scene, camera);

    if (ended && clock - endAt > 7.5 && !narrator.busy) {
      running = false;
      ui.onEnd();
      return;
    }
    if (running) raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  // Browsers may hold audio until a gesture inside the page; free it on the first one.
  const unlock = () => sound.setMuted(sound.muted);
  window.addEventListener("pointerdown", unlock, { once: true });
  window.addEventListener("keydown", unlock, { once: true });

  // A handle for poking at the game from the console or a test browser.
  if (import.meta.env.DEV) {
    const screenOf = (x: number, z: number) => {
      const v = new THREE.Vector3(x, 0, z).project(camera);
      const r = el.getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    };
    Object.assign(window, { __game: { board, walker, screenOf, canPlay } });
  }

  sound.pad((moods[chapter] as Mood).chord);
  const opening = window.setTimeout(
    () => {
      tell("start");
      tell(`chapter:${chapter}`);
    },
    reduced ? 0 : 1300,
  );
  refreshHint();

  return {
    pause() {
      running = false;
      cancelAnimationFrame(raf);
      sound.setMuted(true);
    },
    resume() {
      if (running || ended) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
      sound.setMuted(!!opts.muted);
    },
    setMuted(m) {
      opts.muted = m;
      sound.setMuted(m);
    },
    destroy() {
      running = false;
      cancelAnimationFrame(raf);
      window.clearTimeout(opening);
      ro.disconnect();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      ui.reset.removeEventListener("click", onReset);
      narrator.clear();
      sound.dispose();
      ui.hint.textContent = "";
      ui.hint.dataset.on = "false";
      ui.reset.hidden = true;
      renderer.dispose();
      el.remove();
    },
  };
}
