/*
 * Runs before the page is first painted (index.html loads it in its head, ahead of the page's own
 * code, which is a module and so runs later): what this browser remembers of the mode and the
 * theme goes on the root element, so the page never shows in other colours first. It is a file of
 * this origin, as the server's policy asks of every script. `src/theme/mode.ts` and
 * `src/theme/theme.ts` hold the same keys and words, and a test runs this file against them.
 */
(() => {
  const THEMES = [
    "default",
    "harbor",
    "solarized",
    "dracula",
    "nord",
    "catppuccin",
    "tokyo-night",
    "gruvbox",
    "one",
    "github",
    "rose-pine",
    "custom",
  ];
  const root = document.documentElement;
  try {
    const mode = localStorage.getItem("ofs-app-mode");
    if (mode === "light" || mode === "dark")
      root.setAttribute("data-mode", mode);
    const theme =
      localStorage.getItem("ofs-app-theme") ??
      localStorage.getItem("ofs-app-theme-shown");
    if (THEMES.includes(theme)) root.setAttribute("data-theme", theme);
  } catch {
    // A browser that keeps nothing shows the system's mode and the page's own theme.
  }
})();
