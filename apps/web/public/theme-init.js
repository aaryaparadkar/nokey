// Runs before first paint so the page never flashes the wrong theme.
// A separate file, not inline, so the CSP can stay script-src 'self'.
try {
  const t = localStorage.getItem("theme");
  const dark = t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
} catch {}
