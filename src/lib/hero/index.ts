/**
 * The homepage hero: a dithered field of slow drifting waves with faces worked into it.
 *
 * Every cell gets a brightness between 0 and 1 and is drawn as a dot when it beats the
 * Bayer threshold (see ../dither.ts). Outside the heads, brightness comes from the waves,
 * strongest on the right so the text on the left stays calm. Inside a head it comes mostly
 * from that head's portrait map, with a little of the waves left in so it moves with the
 * rest; a faint halo of quieter waves around each head lets the silhouette read.
 *
 * The heads come from portrait maps (see portrait.ts): Brayden, and Cattama once unlocked.
 *
 * The Cattama easter egg: once a visitor has been to /interests/ (which sets UNLOCKED),
 * the homepage shows Cattama too. The first time, he slides out from behind Brayden, the
 * handwritten "ME" and "CATTAMA" labels (labels.ts) draw themselves in above their heads
 * (as dots in the same grid, stroke by stroke in writing order), and both heads start
 * swaying from their bottom centres. After that (REVEALED) both are simply
 * there, swaying. Coming back with the Back button restores the page from the browser's
 * cache without re-running scripts, so `pageshow` triggers the reveal in that case.
 *
 * Sunglasses: clicking (or tapping) a face makes it nod; on the third nod a pair of
 * white-framed wraparound sport sunglasses drops on, and stays on (further clicks just
 * nod) until a second after the disco below, when they come off and it all starts again.
 * Each head has its own pair, drawn into its map (see glasses.ts), so they sway with the
 * head. With Cattama there, the two faces are one button: either nods both.
 *
 * Disco: on every seventh nod a disco ball drops in on a string behind the heads,
 * spinning, with beams of light sweeping out from it across the field, for six seconds
 * before it's pulled back up (drawn by disco.ts). Clicks while it's out keep the party
 * going (see discoClick). Its music (options.music, see music.ts) fades in and out with
 * it, pausing in between and picking up where it left off.
 *
 * Motion: the field resolves in on load and the face emerges just after, then sways
 * gently (more once Cattama is there) and, while his eyes are open, blinks. The pointer
 * brings out the faces (and brightens the waves) around it. With reduced motion on, it
 * draws one still frame (with Cattama and the labels if unlocked). Rendering pauses off
 * screen and in hidden tabs.
 */
import { cellSize, ditherInto, parseColor } from "../dither";
import { discoShaders, type Ball } from "./disco";
import { clamp01, easeOutBack } from "./ease";
import { CAT_GLASSES, glassesFor, glassesShift, ME_GLASSES } from "./glasses";
import { CATTAMA, ME } from "./handwriting";
import { placeWord, rasterStroke, type PlacedWord } from "./labels";
import { createLoop } from "./music";
import { boxBlur, CAT_LIT, CAT_SHADED, headTop, loadImage, ME_LIT, ME_SHADED, readCodes, stamp, type Head } from "./portrait";

export const UNLOCKED = "cattama-unlocked";
const REVEALED = "cattama-revealed";
// Nods so far (Brayden's, or the pair's), so the sunglasses and disco ball survive going to
// another page and back. Session-only like the Cattama flags.
const NODS = "hero-nods";

const NOD_MS = 520;
const DISCO_NODS = 7; // the disco ball drops on every seventh nod
const DISCO_DROP_MS = 1100;
const DISCO_HOLD_MS = 6000; // how long it stays down
const DISCO_RISE_MS = 900; // pulled back up
const DISCO_BEAMS_MS = 600; // beams fade in once it's down, and out as it leaves
const DISCO_EXTEND_MS = 1500; // each click while it's out adds this…
const DISCO_MAX_LEFT_MS = 6000; // …up to this much time left

const CAT_SCALE = 0.5; // Cattama's head height ÷ Brayden's
const CAT_HEAD_ROWS = 60 / 65; // share of his map that is head (his whiskers reach lower)
const SWAY_DEG = 4; // peak sway angle
const IDLE_SWAY = 0.45; // Brayden's sway on his own, as a share of SWAY_DEG
const IDLE_FROM_MS = 1700; // after load, once the face has formed
const BLINK_MS = 140;
const SLIDE_MS = 900;
const REVEAL_DELAY_MS = 1800; // after load, once Brayden's face has formed

interface Options {
  /** CSS pixels per dither cell. Defaults to cellSize(), which grows on big screens. */
  cell?: number;
  /** CSS custom property holding the dot colour. */
  colorVar?: string;
  /** The disco ball's soundtrack: an audio file and the loop within it (seconds). */
  music?: { src: string; loopStart: number; loopEnd: number };
  /** Portrait map URLs and the element whose box the heads are fitted into. */
  face?: {
    src: string;
    /** Brayden with his eyes open (same size and outline as `src`), shown until Cattama
     * appears; when he starts sliding out, Brayden's eyes close (switches to `src`). */
    openSrc?: string;
    catSrc?: string;
    slot: HTMLElement;
    /** On wide screens the heads are centred vertically on this element (the hero text). */
    match?: HTMLElement;
  };
}

// The flags (UNLOCKED, REVEALED and the nod count) live in sessionStorage, so they last only
// for the visit: closing the tab or window clears them, and the next visit starts with just
// Brayden again.
const storage = {
  get: (k: string) => {
    try {
      return sessionStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      sessionStorage.setItem(k, v);
    } catch {}
  },
};

export async function startHero(canvas: HTMLCanvasElement, { cell: fixedCell, colorVar = "--hero-dot", face, music }: Options = {}) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  let cell = fixedCell ?? cellSize(); // re-read in layout(), as the root font size can change
  // Cattama's map is loaded up front (it's tiny) even before he's unlocked: Brayden is
  // always sized as if Cattama were beside him, so his head never changes size.
  const [meMap, openMap, catMap] = await Promise.all([
    face ? loadImage(face.src) : null,
    face?.openSrc ? loadImage(face.openSrc) : null,
    face?.catSrc ? loadImage(face.catSrc) : null,
  ]);

  const root = document.documentElement;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const start = performance.now();
  let rgb = parseColor("#000");
  let image = ctx.createImageData(1, 1);
  let visible = true;
  let frame = 0;
  let last = 0;
  let dark = false;

  // Easter-egg state. revealAt: when Cattama starts sliding out (null = no reveal running).
  let showCat = false;
  let revealAt: number | null = null;
  let swayFrom = Infinity; // when the full (with Cattama) sway starts ramping in
  // Blinks while his eyes are open: every 2.5–6 s, sometimes twice in a row.
  let blinkAt = start + IDLE_FROM_MS + 1200;
  const nextBlink = (now: number) => {
    blinkAt = now + (Math.random() < 0.2 ? 250 : 2500 + Math.random() * 3500);
  };

  const meCodes = meMap ? readCodes(meMap, 30) : null;
  const openCodes = openMap && meMap && openMap.width === meMap.width && openMap.height === meMap.height ? readCodes(openMap, 30) : null;
  const me: Head | null =
    meMap && meCodes
      ? {
          codes: meCodes,
          mw: meMap.width,
          mh: meMap.height,
          lit: ME_LIT,
          shaded: ME_SHADED,
          x0: 0,
          y0: 0,
          fw: 0,
          fh: 0,
          top: headTop(meCodes, meMap.width, meMap.height),
          glasses: glassesFor(meMap.width, meMap.height, ME_GLASSES),
        }
      : null;
  let cat: Head | null = null;
  let catHome = 0; // Cattama's resting x0, and where he starts (behind Brayden)
  let catHidden = 0;

  // Per-cell data, rebuilt on resize (halo) and every frame (heads).
  let headValue = new Float32Array(0);
  let headMask = new Float32Array(0);
  let headOwner = new Uint8Array(0); // 1 = Brayden, 2 = Cattama, per cell, for clicks
  // The disco ball, while it's out: when its current drop started, from how far down (0 =
  // out of sight, 1 = hanging) and how long that drop takes; when it gets pulled back up;
  // and whether it has landed yet this time out (the colours stay on once it has).
  let disco: { dropAt: number; dropFrom: number; dropMs: number; holdEnd: number; landed: boolean } | null = null;
  let discoDown = 0; // how far down it was last frame
  let beamLevel = 0; // beams' strength, eased in and out
  let lastDraw = 0;
  let letterCellsNow = 0; // label letter height, so the ball can hang above the labels
  let haloMe = new Float32Array(0);
  let haloCat = new Float32Array(0);
  // The waves along each column, row and diagonal this frame, and the left-to-right ramp.
  let waveX = new Float64Array(0);
  let waveY = new Float64Array(0);
  let waveXY = new Float64Array(0);
  let rampX = new Float64Array(0);

  // Labels: "ME" and "CATTAMA" in Brayden's handwriting, drawn as dots in the same grid,
  // just above each head. labelsFrom: when they start drawing in (0 = already drawn).
  const host = canvas.parentElement ?? canvas;
  let labelsOn = false;
  let labelsFrom = 0;
  let placed: PlacedWord[] = [];
  let labelMask = new Uint8Array(0);
  // Quiet waves behind each word, so it reads; each fades in as its word is written.
  let haloWords: Float32Array[] = [];
  let wordIn: number[] = []; // per word, 0–1: how far the halo has faded in
  const LABEL_LIT = 0.8; // light dots in light mode…
  const LABEL_SHADED = 0.85; // …dark dots in dark mode, like the faces

  const pointer = { x: -999, y: -999, tx: -999, ty: -999, strength: 0, target: 0 };

  const readTheme = () => {
    rgb = parseColor(getComputedStyle(canvas).getPropertyValue(colorVar).trim() || "#000");
    dark = root.classList.contains("dark");
  };

  const layout = () => {
    cell = fixedCell ?? cellSize();
    const w = Math.max(1, Math.ceil(canvas.clientWidth / cell));
    const h = Math.max(1, Math.ceil(canvas.clientHeight / cell));
    canvas.width = w;
    canvas.height = h;
    image = ctx.createImageData(w, h);
    headValue = new Float32Array(w * h);
    headMask = new Float32Array(w * h);
    headOwner = new Uint8Array(w * h);
    haloMe = new Float32Array(w * h);
    haloCat = new Float32Array(w * h);
    labelMask = new Uint8Array(w * h);
    haloWords = [];
    placed = [];
    if (!me || !face) return;

    // Place the heads, in cell coordinates. On wide screens they sit in the slot's column
    // (right of the text, allowed a little wider than the slot); Brayden's head is at most
    // FACE_FILL of the hero's height, centred on the hero text vertically as far as the
    // margins allow, so on big screens it fills the space rather than staying text-sized.
    // On phones they fit inside the slot above the text. The size always allows for
    // Cattama, him to Brayden's right with their bottoms level, so Brayden's head is the
    // same size with or without him; alone, Brayden is centred, and with Cattama the pair is.
    const c = canvas.getBoundingClientRect();
    const s = face.slot.getBoundingClientRect();
    const wide = c.width >= 768;
    const MARGIN = 48; // minimum gap above and below the head on wide screens
    const FACE_FILL = 0.68; // max head height relative to the hero
    const m = face.match?.getBoundingClientRect();
    const roomH = c.height - 2 * MARGIN;
    const maxH = wide ? Math.min(c.height * FACE_FILL, roomH) : s.height;
    const centreY = m ? m.top - c.top + m.height / 2 : c.height / 2;
    const maxW = wide ? s.width * 1.2 : s.width;

    const meAspect = me.mw / me.mh;
    const catAspect = catMap ? catMap.width / catMap.height : 0;
    // Cattama's map height for a given Brayden head height (his head is CAT_SCALE of it).
    const catH = (fh: number) => (fh * CAT_SCALE) / CAT_HEAD_ROWS;
    // Fitted as a pair whether or not Cattama is showing (see catMap above).
    const groupW = (fh: number) => fh * meAspect + catH(fh) * catAspect;
    const fhPx = Math.min(maxH, maxW / (groupW(1) || meAspect));
    const fh = Math.floor(fhPx / cell);
    if (fh < 10) return;
    me.fh = fh;
    me.fw = Math.round(fh * meAspect);
    const total = showCat && cat ? me.fw + Math.round(catH(fh) * catAspect) : me.fw;
    me.x0 = Math.round((s.left - c.left + s.width / 2) / cell - total / 2);
    // Vertically: on wide screens, centred on the hero text by the head's actual height (it's
    // often narrower than maxH allows), kept MARGIN clear of the hero's edges; on phones,
    // centred in the slot.
    const faceH = fh * cell;
    const top = wide ? Math.min(Math.max(centreY - faceH / 2, MARGIN), c.height - MARGIN - faceH) : s.top - c.top + (s.height - faceH) / 2;
    me.y0 = Math.round(top / cell);

    if (cat) {
      cat.fh = Math.round(catH(fh));
      cat.fw = Math.round(cat.fh * catAspect);
      cat.y0 = me.y0 + me.fh - cat.fh + Math.round(cat.fh * (1 - CAT_HEAD_ROWS)); // chins level
    }
    // Horizontal positions, from Brayden's x0: Cattama's resting place to his right, and where
    // he starts the reveal (behind Brayden).
    const placeCat = () => {
      if (!cat) return;
      catHome = me.x0 + me.fw;
      catHidden = me.x0 + Math.round((me.fw - cat.fw) / 2);
      cat.x0 = catHome;
    };
    placeCat();

    // Labels: letters about an eighth of Brayden's head height, 12–16 dots tall, over a halo
    // of quieter waves. CATTAMA is wider than his head, and runs from Brayden's right edge
    // (never back over his head) bending down round Cattama's. On narrow screens that can
    // still run off the right edge, so there the pair shifts left (as far as the left edge
    // allows) and, if that's not enough, the letters shrink, down to LABEL_MIN dots (below
    // that the handwriting stops reading as letters).
    if (cat) {
      const LABEL_MIN = 10;
      const placeLabels = (letterCells: number) => [
        placeWord(ME, me, me.x0, letterCells, w),
        placeWord(CATTAMA, cat!, catHome, letterCells, w, me.x0 + me.fw + 1, true),
      ];
      const overflow = (words: PlacedWord[]) => Math.max(...words[1].strokes.flat().map(([x]) => x)) - (w - 2);
      let letterCells = Math.min(16, Math.max(12, Math.round(fh * 0.12)));
      for (;;) {
        placed = placeLabels(letterCells);
        const over = overflow(placed);
        if (over <= 0) break;
        const shift = Math.min(Math.ceil(over), me.x0 - 2);
        if (shift > 0) {
          me.x0 -= shift;
          placeCat();
          continue;
        }
        if (letterCells <= LABEL_MIN) break;
        letterCells--;
      }
      letterCellsNow = letterCells;
      haloWords = placed.map((word) => {
        const full = new Uint8Array(w * h);
        for (const st of word.strokes) rasterStroke(st, 1, full, w, h);
        const halo = boxBlur(Float32Array.from(full), w, h, Math.max(2, Math.round(letterCells / 3)));
        for (let i = 0; i < halo.length; i++) halo[i] = Math.min(1, halo[i] * 4);
        return halo;
      });
    }

    const meMask = new Float32Array(w * h);
    stampHead(me, meMask, null, 0);
    haloMe = boxBlur(meMask, w, h, Math.max(2, Math.round(fh / 14)));
    if (cat) {
      const catMask = new Float32Array(w * h);
      stampHead(cat, catMask, null, 0);
      haloCat = boxBlur(catMask, w, h, Math.max(2, Math.round(cat.fh / 10)));
    }
  };

  /** Draw the labels into labelMask: stroke by stroke in writing order while drawing in. */
  const drawLabels = (now: number) => {
    labelMask.fill(0);
    if (!labelsOn) return;
    const { width: w, height: h } = canvas;
    let t = labelsFrom;
    wordIn = placed.map((word, wi) => {
      if (wi) t += 60; // a beat between the words
      const wordStart = t;
      word.strokes.forEach((st, i) => {
        const ms = 48 + word.lengths[i] * 64; // longer strokes take longer
        const p = labelsFrom ? Math.min(1, Math.max(0, (now - t) / ms)) : 1;
        if (p > 0) rasterStroke(st, p * p * (3 - 2 * p), labelMask, w, h);
        t += ms + 16;
      });
      // The word's halo fades in over the time it takes to write it.
      return labelsFrom ? Math.min(1, Math.max(0, (now - wordStart) / (t - wordStart))) : 1;
    });
  };

  /** Rasterise a head into the grid (see stamp in portrait.ts), in this theme's shading. */
  const stampHead = (head: Head, mask: Float32Array, value: Float32Array | null, angle: number, owner = 0) =>
    stamp(head, canvas.width, canvas.height, dark ? head.shaded : head.lit, mask, value, angle, owner, headOwner);

  // --- The reveal --------------------------------------------------------------------

  /** Bring Cattama in: animated the first time after unlocking, otherwise just there. */
  const enableCat = (animate: boolean, at: number) => {
    if (!catMap || cat) return;
    const catCodes = readCodes(catMap, 20);
    const catGlasses = glassesFor(catMap.width, catMap.height, CAT_GLASSES);
    cat = {
      codes: catCodes,
      mw: catMap.width,
      mh: catMap.height,
      lit: CAT_LIT,
      shaded: CAT_SHADED,
      x0: 0,
      y0: 0,
      fw: 0,
      fh: 0,
      top: headTop(catCodes, catMap.width, catMap.height, [9]), // his ears, not the whiskers above them
      glasses: catGlasses,
    };
    // He arrives already caught up with Brayden: same nod count, and his sunglasses on if
    // Brayden's are.
    if (me?.glasses) {
      catGlasses.nods = me.glasses.nods;
      catGlasses.on = me.glasses.on;
    }
    showCat = true;
    labelsOn = true;
    layout();
    if (animate) {
      revealAt = at;
      swayFrom = at + SLIDE_MS;
      labelsFrom = at + SLIDE_MS + 100;
      storage.set(REVEALED, "1");
    } else {
      revealAt = null;
      labelsFrom = 0;
      swayFrom = start + IDLE_FROM_MS;
    }
    play();
  };

  const checkUnlock = (fromCache: boolean) => {
    if (showCat || storage.get(UNLOCKED) !== "1") return;
    const animate = !reducedMotion && storage.get(REVEALED) !== "1";
    const now = performance.now();
    enableCat(animate, fromCache ? now + 300 : Math.max(now, start + REVEAL_DELAY_MS));
  };

  // --- Drawing -------------------------------------------------------------------------
  /** The nod's tilt over its course (0–1 in, 0–1 out): down quickly, back up slower. */
  const nodCurve = (q: number) => Math.sin(Math.PI * Math.pow(q, 0.7));

  /** The end of the loop (nod → sunglasses → disco): a second after the disco ball has
   * gone, the sunglasses come off and the nod count starts again. */
  const endParty = () => {
    const now = performance.now();
    for (const head of [me, cat]) {
      const g = head?.glasses;
      if (!g) continue;
      if (g.on) {
        g.on = false;
        g.at = now;
      }
      g.nods = 0;
    }
    storage.set(NODS, "0");
    play();
  };

  const draw = (now: number) => {
    const t = reducedMotion ? 0 : (now - start) / 1000;
    const { width: w, height: h } = canvas;
    const ease = (p: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, p)), 3);
    const fieldIn = reducedMotion ? 1 : ease(t / 1.2); // waves resolve in…
    const faceIn = reducedMotion ? 1 : ease((t - 0.5) / 1.2); // …then the face emerges

    pointer.x += (pointer.tx - pointer.x) * 0.12;
    pointer.y += (pointer.ty - pointer.y) * 0.12;
    pointer.strength += (pointer.target - pointer.strength) * 0.08;
    const radius = Math.max(w, h) * 0.12;

    // Cattama's slide, and the sway (which ramps in over a second).
    let catIn = showCat ? 1 : 0;
    if (cat) {
      if (revealAt !== null) {
        const p = Math.min(1, Math.max(0, (now - revealAt) / SLIDE_MS));
        catIn = p > 0 ? 1 : 0;
        cat.x0 = Math.round(catHidden + (catHome - catHidden) * easeOutBack(p));
      } else cat.x0 = catHome;
    }
    // Sway: a gentle idle sway from load, ramping up to the full one once Cattama is out.
    const ramp = (ms: number) => Math.min(1, Math.max(0, ms / 1000));
    const idle = ramp(now - start - IDLE_FROM_MS) * IDLE_SWAY;
    const sway = reducedMotion ? 0 : (idle + (1 - idle) * ramp(now - swayFrom)) * ((SWAY_DEG * Math.PI) / 180);
    const ts = now / 1000;

    headMask.fill(0);
    headValue.fill(0);
    headOwner.fill(0);
    for (const head of [me, cat]) {
      if (!head) continue;
      head.shift = head.glasses && glassesShift(head.glasses, now, reducedMotion);
      // The nod: down quickly, back up a little slower.
      const q = head.glasses && !reducedMotion ? (now - head.glasses.nodAt) / NOD_MS : 1;
      head.nod = q >= 0 && q < 1 ? nodCurve(q) : 0;
    }
    if (cat && catIn) stampHead(cat, headMask, headValue, sway * 1.15 * Math.sin(ts * 2.4 + 1.3), 2);
    if (me && me.fh) {
      // Eyes open until Cattama shows up (or straight away if he's already there).
      const eyesOpen = !showCat || (revealAt !== null && now < revealAt);
      if (now > blinkAt + BLINK_MS) nextBlink(now);
      const blinking = !reducedMotion && now >= blinkAt;
      me.codes = eyesOpen && !blinking && openCodes ? openCodes : meCodes!;
      stampHead(me, headMask, headValue, sway * Math.sin(ts * 1.9), 1); // in front
    }
    drawLabels(now);
    const label = dark ? LABEL_SHADED : LABEL_LIT;

    // The disco ball: hangs on a string from the top of the hero, centred over the heads,
    // just above their labels (or their heads), drawn behind them. It drops in with a
    // bounce, spins (its mirror tiles slide round), and once down sends beams sweeping
    // round the field and the odd sparkle (shaded by disco.ts); at holdEnd it's pulled back up.
    const dt = Math.min(100, now - lastDraw);
    lastDraw = now;
    let ball: Ball | null = null;
    if (disco && now >= disco.holdEnd + (reducedMotion ? 0 : DISCO_RISE_MS)) {
      disco = null;
      setTimeout(endParty, 1000);
    }
    // Colours: on from its first landing until it starts back up.
    const dropEnd = disco ? disco.dropAt + (reducedMotion ? 0 : disco.dropMs) : 0;
    if (disco && now >= dropEnd) disco.landed = true;
    const colours = !!disco && disco.landed && now < disco.holdEnd;
    if (colours !== host.hasAttribute("data-disco")) host.toggleAttribute("data-disco", colours);
    if (!disco) {
      discoDown = 0;
      beamLevel = 0;
    }
    if (disco && me && me.fh) {
      const r = Math.max(8, Math.round(me.fh * 0.2));
      const right = showCat && cat ? cat.x0 + cat.fw : me.x0 + me.fw;
      const headTopY = me.y0 + me.top * me.fh;
      const restY = Math.max(r + 2, headTopY - (labelsOn ? letterCellsNow * 1.7 : 0) - r * 0.65);
      const p = reducedMotion ? 1 : clamp01((now - disco.dropAt) / disco.dropMs);
      // Down with a bounce at the end of the string (from wherever it was caught)…
      const bounce = p < 0.7 ? Math.pow(p / 0.7, 2) : 1 + Math.sin(((p - 0.7) / 0.3) * Math.PI) * 0.08 * (1 - (p - 0.7) / 0.3);
      let down = disco.dropFrom + (1 - disco.dropFrom) * bounce;
      // …and back up, speeding up as it goes.
      const up = reducedMotion ? 0 : clamp01((now - disco.holdEnd) / DISCO_RISE_MS);
      if (now > disco.holdEnd) down = 1 - up * up;
      discoDown = down;
      // Beams: on while it's hanging, easing in and out.
      const hanging = now >= dropEnd && now < disco.holdEnd;
      beamLevel = reducedMotion ? +hanging : clamp01(beamLevel + ((hanging ? 1 : -1) * dt) / DISCO_BEAMS_MS);
      const beams = beamLevel;
      ball = {
        x: (me.x0 + right) / 2 + r, // a little right of centre
        y: -r - 2 + (restY + r + 2) * down,
        r,
        spin: reducedMotion ? 0 : ts * 1.08,
        beams,
      };
    }
    const shade = ball && discoShaders(ball, dark, ts, w, h);

    // The waves: three sines, one along the columns, one along the rows and one along the
    // diagonals, so each is worked out once per column, row or diagonal rather than per cell.
    if (waveX.length !== w || waveY.length !== h) {
      waveX = new Float64Array(w);
      waveY = new Float64Array(h);
      waveXY = new Float64Array(w + h);
      rampX = new Float64Array(w);
      for (let x = 0; x < w; x++) {
        const u = x / w;
        rampX[x] = u * u * (3 - 2 * u); // calm on the left, busy on the right
      }
    }
    for (let x = 0; x < w; x++) waveX[x] = Math.sin(x * 0.045 + t * 0.35);
    for (let y = 0; y < h; y++) waveY[y] = Math.sin(y * 0.07 - t * 0.25);
    for (let d = 0; d < w + h; d++) waveXY[d] = Math.sin(d * 0.03 + t * 0.2);

    ditherInto(image, rgb, (x, y) => {
      const i = y * w + x;
      if (labelMask[i]) return label * fieldIn;
      const wave01 = (waveX[x] + waveY[y] + waveXY[x + y] + 3) / 6;
      const ramp = rampX[x];

      let bloom = 0;
      if (pointer.strength > 0.01) {
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        bloom = pointer.strength * Math.exp(-(dx * dx + dy * dy) / (radius * radius));
      }

      // Waves, quieter in a halo around the heads so the silhouettes read.
      let halo = Math.max(haloMe[i], haloCat[i] * catIn);
      for (let k = 0; k < haloWords.length; k++) halo = Math.max(halo, haloWords[k][i] * (wordIn[k] ?? 0));
      let field = wave01 * (0.15 + 0.75 * ramp) * (1 - 0.85 * halo) + 0.55 * bloom * (1 - headMask[i]);
      if (shade) {
        // Behind the heads: the ball covers the field, the beams light it up.
        const b = shade.ball(x, y);
        if (b !== null) field = b;
        else {
          const light = shade.light(x, y);
          if (light) field = dark ? field * (1 - light) : field + (1 - field) * light;
        }
      }
      if (!headMask[i]) return field * fieldIn;

      // Inside a head: mostly the portrait, a touch of the waves so it moves with them.
      // Near the pointer the portrait comes through fully.
      const mix = Math.min(1, (0.8 + 0.2 * bloom) * faceIn);
      const portrait = headValue[i] * (0.85 + 0.3 * wave01);
      return (field * (1 - mix) + portrait * mix) * fieldIn;
    });
    ctx.putImageData(image, 0, 0);
  };

  const loop = (now: number) => {
    frame = 0;
    if (!visible || document.hidden) return;
    if (now - last > 33) {
      last = now;
      draw(now);
    }
    frame = requestAnimationFrame(loop);
  };
  function play() {
    if (!frame && !reducedMotion) frame = requestAnimationFrame(loop);
    else if (reducedMotion) draw(performance.now());
  }

  readTheme();
  layout();
  draw(performance.now());
  play();
  // Coming back to the page: pick up where the visit left off (sunglasses already on),
  // without replaying the drop. Left mid-disco? Then that round's over: start again.
  // Before checkUnlock, since Cattama copies Brayden's sunglasses as he arrives.
  const savedNods = (Number(storage.get(NODS)) || 0) % DISCO_NODS;
  if (me?.glasses && savedNods) {
    me.glasses.nods = savedNods;
    me.glasses.on = savedNods >= 3;
    play();
  }
  checkUnlock(false);

  // Back button: the page comes back from the browser's cache without re-running this.
  addEventListener("pageshow", (e) => {
    if (e.persisted) checkUnlock(true);
  });

  // Re-fit on resize, and when the hero text changes height (e.g. once the web fonts load).
  const refit = new ResizeObserver(() => {
    layout();
    draw(performance.now());
  });
  refit.observe(canvas);
  if (face?.match) refit.observe(face.match);

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) play();
  }).observe(canvas);
  document.addEventListener("visibilitychange", play);

  new MutationObserver(() => {
    readTheme();
    draw(performance.now());
  }).observe(root, { attributes: true, attributeFilter: ["class"] });

  // Sunglasses: click a face to put its pair on or take it off. The faces are drawn on the
  // canvas, so clicks on the hero are matched to the head drawn in that cell (or one
  // next to it). Links and buttons in the hero keep their clicks.
  const headAt = (e: MouseEvent) => {
    if ((e.target as Element | null)?.closest("a, button")) return null;
    const rect = canvas.getBoundingClientRect();
    const cx = Math.floor((e.clientX - rect.left) / cell);
    const cy = Math.floor((e.clientY - rect.top) / cell);
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) continue;
      const owner = headOwner[y * canvas.width + x];
      if (owner === 1) return me;
      if (owner === 2) return cat;
    }
    return null;
  };
  // Once the ball's down, the hero's colours start shifting (CSS: .disco-bg in global.css).
  // Disco ball in, or, if it's already out, more time: each click adds DISCO_EXTEND_MS, up
  // to DISCO_MAX_LEFT_MS left; a click while it's being pulled up catches it and drops it
  // back down. The colours follow it (data-disco, set in draw). Reduced motion gets no
  // animation frames, so it's redrawn when things should change.
  const soundtrack = music ? createLoop(music.src, music.loopStart, music.loopEnd) : null;
  let soundtrackOut = 0;
  const discoClick = (now: number) => {
    if (!disco) disco = { dropAt: now, dropFrom: 0, dropMs: DISCO_DROP_MS, holdEnd: now + DISCO_DROP_MS + DISCO_HOLD_MS, landed: false };
    else if (now <= disco.holdEnd) disco.holdEnd = Math.max(disco.holdEnd, Math.min(disco.holdEnd + DISCO_EXTEND_MS, now + DISCO_MAX_LEFT_MS));
    else {
      const dropMs = Math.max(250, DISCO_DROP_MS * (1 - discoDown));
      disco = { dropAt: now, dropFrom: discoDown, dropMs, holdEnd: now + dropMs + DISCO_EXTEND_MS, landed: disco.landed };
    }
    // The music fades in with it (clicks are the gesture browsers need before playing
    // sound) and out as it's pulled back up.
    if (soundtrack) {
      void soundtrack.play();
      clearTimeout(soundtrackOut);
      soundtrackOut = window.setTimeout(() => soundtrack.pause(), disco.holdEnd - now);
    }
    if (reducedMotion) {
      setTimeout(play, disco.holdEnd - now + 20);
      setTimeout(play, disco.holdEnd - now + DISCO_RISE_MS + 20);
    }
  };

  host.addEventListener("click", (e) => {
    const clicked = headAt(e);
    if (!clicked?.glasses) return;
    const now = performance.now();
    // With Cattama there, the two faces act as one button: a click on either nods both,
    // and they count their nods together (so they get their sunglasses together).
    const heads = showCat && cat ? [me!, cat] : [clicked];
    // While the disco ball's out, clicks keep it going and don't count towards the next one.
    const partying = !!disco;
    if (partying) discoClick(now);
    const nods = Math.max(...heads.map((h) => h.glasses?.nods ?? 0)) + (partying ? 0 : 1);
    for (const head of heads) {
      const g = head.glasses;
      if (!g) continue;
      // A click mid-nod cancels it and starts a new one, picking up from the head's current
      // tilt (the matching point on the way down) so it doesn't jump.
      const tilt = head.nod ?? 0;
      g.nodAt = now - Math.pow(Math.asin(Math.min(1, tilt)) / Math.PI, 1 / 0.7) * NOD_MS; // inverse of nodCurve's rise
      g.nods = nods;
      // Third nod: the glasses drop on as the head reaches the bottom of it, and stay on
      // until the disco's over.
      if (nods >= 3 && !g.on) {
        g.on = true;
        g.at = now + NOD_MS * 0.3;
      }
    }
    if (!partying && nods % DISCO_NODS === 0) discoClick(now);
    storage.set(NODS, String(nods));
    play();
  });

  host.addEventListener("pointermove", (e) => {
    host.style.cursor = headAt(e) ? "pointer" : "";
  });

  if (!reducedMotion) {
    host.addEventListener("pointermove", (e) => {
      const rect = canvas.getBoundingClientRect();
      pointer.tx = (e.clientX - rect.left) / cell;
      pointer.ty = (e.clientY - rect.top) / cell;
      if (pointer.target === 0) {
        pointer.x = pointer.tx;
        pointer.y = pointer.ty;
      }
      pointer.target = 1;
    });
    host.addEventListener("pointerleave", () => (pointer.target = 0));
  }
}
