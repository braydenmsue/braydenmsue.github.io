/**
 * The homepage's top bar, its "» name" line, and the nav highlight. All of it does
 * nothing on other pages (the elements it looks for aren't there).
 *
 * The bar stays see-through over the hero, so the dithering carries on behind it, and turns
 * page-coloured once the hero has gone past. The hero's "» name — title" is [data-dock]
 * (see Base.astro): placed over the hero's placeholder line, it sticks at the bar, its
 * "— title" fading out on the way, and then names the section on screen ("» name · about").
 * The rest of the hero's text ([data-hero-fade]) dissolves into the dither pattern as it
 * reaches the bar, rather than piling up under it.
 */
import { BAYER_8, cellSize } from "./dither";

const ROWS = 12; // dissolve depth, in cells

export function initTopbar() {
  // "» name" links: on the homepage, scroll back to the top instead of reloading.
  if (location.pathname === "/") {
    document.querySelectorAll("[data-home-link]").forEach((a) =>
      a.addEventListener("click", (e) => {
        e.preventDefault();
        scrollTo({ top: 0 });
      }),
    );
  }
  initDock();
  initNavHighlight();
}

function initDock() {
  const topbar = document.querySelector<HTMLElement>("[data-topbar]");
  const dock = document.querySelector<HTMLElement>("[data-dock]");
  const dockText = document.querySelector<HTMLElement>("[data-dock-text]");
  const dockTail = document.querySelector<HTMLElement>("[data-dock-tail]");
  const dockSection = document.querySelector<HTMLElement>("[data-dock-section]");
  const eyebrow = document.querySelector<HTMLElement>("[data-eyebrow]");
  const hero = eyebrow?.closest("section");
  const main = dock?.parentElement;
  const canvas = hero?.querySelector("canvas");
  const fading = [...document.querySelectorAll<HTMLElement>("[data-hero-fade]")];
  if (!topbar || !dock || !dockText || !dockTail || !dockSection || !eyebrow || !hero || !main || !canvas) return;

  // Line the dock's text up with the placeholder. offsetTop ignores transforms, so the
  // intro animation doesn't throw this off.
  const place = () => {
    let y = 0;
    for (let el: HTMLElement | null = eyebrow; el && el !== main; el = el.offsetParent as HTMLElement | null) y += el.offsetTop;
    dock.style.top = `${y - dockText.offsetTop}px`;
  };

  // The dissolve: a strip of mask in the hero's Bayer grid, opaque at the bottom and clear
  // at the top, laid along the bar's bottom edge; everything below it shows. Its cells match
  // the hero's (cellSize(), re-read on resize).
  const strip = document.createElement("canvas");
  strip.width = 8;
  strip.height = ROWS;
  const sctx = strip.getContext("2d")!;
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < 8; x++)
      if ((y + 0.5) / ROWS > BAYER_8[(y % 8) * 8 + x]) sctx.fillRect(x, y, 1, 1);
  const stripUrl = `url(${strip.toDataURL()})`;
  let cell = cellSize();
  let stripW = 8 * cell;
  let stripH = ROWS * cell;

  const sections = [...document.querySelectorAll<HTMLElement>("main section[data-label]")];
  let queued = false;
  const update = () => {
    queued = false;
    const gap = dockText.getBoundingClientRect().top - dockText.offsetTop; // 0 once it's in the bar
    dockTail.style.opacity = String(Math.min(1, Math.max(0, gap / 80)));
    dockTail.hidden = gap <= 0;
    // Section name: the last section whose top has passed 35% of the way down the
    // screen, or the last one once the page is scrolled to the bottom.
    const atBottom = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
    const current = atBottom ? sections.at(-1) : sections.findLast((sec) => sec.getBoundingClientRect().top <= innerHeight * 0.35);
    if (current) dockSection.textContent = ` · ${current.dataset.label}`;
    dockSection.style.opacity = current ? "" : "0";
    const state = hero.getBoundingClientRect().bottom <= topbar.offsetHeight ? "solid" : null;
    for (const el of [topbar, dock]) {
      if (state) el.dataset.state = state;
      else delete el.dataset.state;
    }

    const barBottom = topbar.getBoundingClientRect().bottom;
    const grid = canvas.getBoundingClientRect();
    for (const el of fading) {
      const r = el.getBoundingClientRect();
      // Start of the strip, snapped to the canvas's cells so the dots line up with the field.
      const top = Math.round((barBottom - grid.top) / cell) * cell + grid.top - r.top;
      const left = ((((grid.left - r.left) % stripW) + stripW) % stripW) - stripW;
      const on = top > -stripH;
      const s = el.style;
      s.maskImage = on ? `${stripUrl}, linear-gradient(#000, #000)` : "";
      if (!on) continue;
      s.maskSize = `${stripW}px ${stripH}px, 100% 100%`;
      s.maskRepeat = "repeat-x, no-repeat";
      s.maskPosition = `${left}px ${top}px, 0 ${top + stripH}px`;
    }
  };
  const queue = () => {
    if (!queued) requestAnimationFrame(update);
    queued = true;
  };
  const relayout = () => {
    cell = cellSize();
    stripW = 8 * cell;
    stripH = ROWS * cell;
    place();
    queue();
  };
  addEventListener("scroll", queue, { passive: true });
  new ResizeObserver(relayout).observe(hero);
  document.fonts?.ready.then(relayout);
  relayout();
}

/** Homepage: highlight Projects in the nav island while the projects section is on screen. */
function initNavHighlight() {
  const projects = document.getElementById("projects");
  const home = document.querySelector('[data-nav="home"]');
  const projectsLink = document.querySelector('[data-nav="projects"]');
  if (!projects || !home || !projectsLink) return;
  new IntersectionObserver(
    ([entry]) => {
      const [on, off] = entry.isIntersecting ? [projectsLink, home] : [home, projectsLink];
      on.setAttribute("aria-current", "page");
      off.removeAttribute("aria-current");
    },
    { rootMargin: "-40% 0px -40% 0px" },
  ).observe(projects);
}
