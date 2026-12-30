/* Light or dark. The device decides until the person presses the button; from
 * then on the choice stays in this browser. Choosing again what the device
 * already says gives the decision back to it. The first paint is handled by
 * the small script in the head of each page. */
(() => {
  const KEY = "proxy-mat-theme",
    root = document.documentElement,
    device = matchMedia("(prefers-color-scheme: dark)");
  const system = () => (device.matches ? "dark" : "light");
  function wear(theme) {
    if (theme === "light" || theme === "dark") root.dataset.theme = theme;
    else delete root.dataset.theme;
    const scheme = document.querySelector('meta[name="color-scheme"]');
    if (scheme) scheme.content = root.dataset.theme || "light dark";
    // The bar of the browser takes the color of what is under it: the band of the
    // header, or the mat on a page that has none.
    if (document.body) {
      const header = document.querySelector(".app-header"),
        band = header && getComputedStyle(header).backgroundColor,
        mat = band && band !== "rgba(0, 0, 0, 0)" ? band : getComputedStyle(document.body).backgroundColor;
      for (const meta of document.querySelectorAll('meta[name="theme-color"]'))
        meta.content = mat;
    }
  }
  const kept = () => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  };
  document.addEventListener("click", (e) => {
    if (!e.target.closest?.("[data-theme-toggle]")) return;
    const next = (root.dataset.theme || system()) === "dark" ? "light" : "dark",
      own = next !== system();
    wear(own ? next : null);
    try {
      if (own) localStorage.setItem(KEY, next);
      else localStorage.removeItem(KEY);
    } catch {
      /* private mode: it lasts while the page does */
    }
  });
  // Another tab changed it, or the page came back from the history.
  addEventListener("storage", (e) => {
    if (e.key === KEY || e.key === null) wear(kept());
  });
  device.addEventListener("change", () => wear(kept()));
  addEventListener("pageshow", (e) => {
    if (e.persisted) wear(kept());
  });
  wear(root.dataset.theme);
})();
