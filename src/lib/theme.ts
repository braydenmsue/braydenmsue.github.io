/**
 * Light/dark theme. The initial theme is set by the inline script in Base.astro's <head>,
 * before anything paints. With nothing saved, the site follows the OS setting, live.
 * Clicking the toggle (#theme-toggle, in NavIsland.astro) saves a choice, unless that
 * choice matches the OS, in which case it goes back to following the OS.
 */
export function initTheme() {
  const root = document.documentElement;
  const toggle = document.getElementById("theme-toggle");
  const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const systemDark = matchMedia("(prefers-color-scheme: dark)");

  // Match the browser's UI to the page background.
  const syncThemeColor = () => {
    const color = getComputedStyle(root).getPropertyValue("--page").trim();
    if (themeColor && color) themeColor.content = color;
  };

  const applyTheme = (dark: boolean) => {
    // Switch every colour in the same frame; see `.theme-switching` in global.css
    root.classList.add("theme-switching");
    root.classList.toggle("dark", dark);
    void root.offsetWidth; // apply the new colours before turning transitions back on
    root.classList.remove("theme-switching");
    toggle?.setAttribute("aria-pressed", String(dark));
    syncThemeColor();
  };

  toggle?.setAttribute("aria-pressed", String(root.classList.contains("dark")));
  toggle?.addEventListener("click", () => {
    const dark = !root.classList.contains("dark");
    applyTheme(dark);
    try {
      if (dark === systemDark.matches) localStorage.removeItem("theme");
      else localStorage.setItem("theme", dark ? "dark" : "light");
    } catch {}
  });

  systemDark.addEventListener("change", (e) => {
    let saved = null;
    try {
      saved = localStorage.getItem("theme");
    } catch {}
    if (!saved) applyTheme(e.matches);
  });
  syncThemeColor();
}
