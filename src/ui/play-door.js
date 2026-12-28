/* The way into the game. Its page, styles and scripts are only taken out of the template
 * at the end of index.html when somebody is about to play, so the table does not wait
 * for them. By the address (#play) they are already in the page. */
window.PlayDoor = (() => {
  // Looked for when it is needed: served from the source, this file runs before the template is read.
  const later = () => document.querySelector('[data-later="play"]');
  let coming = null,
    opening = false;

  function bring() {
    if (window.PlayUI) return Promise.resolve();
    coming ||= new Promise((resolve, reject) => {
      const parts = document.importNode(later().content, true),
        files = [...parts.querySelectorAll("script[src], link")];
      const waits = files.map(
        (file) =>
          new Promise((done, fail) => {
            file.onload = done;
            file.onerror = () => fail(Error(file.src || file.href));
            if (file.src) file.async = false; // in the order they come
          }),
      );
      const added = [...parts.children];
      document.body.append(parts);
      Promise.all(waits).then(resolve, (error) => {
        coming = null;
        for (const el of added) el.remove();
        reject(error);
      });
    });
    return coming;
  }
  async function open() {
    if (opening) return;
    opening = true;
    try {
      await bring();
      hideStatus();
      PlayUI.enter();
    } catch (error) {
      console.error("Play:", error);
      setStatus(t("main.playFailed"), null, true, open);
    } finally {
      opening = false;
    }
  }
  for (const button of document.querySelectorAll("[data-play-open]")) {
    button.addEventListener("click", open);
    // Who points at the button is about to press it.
    for (const type of ["pointerenter", "pointerdown", "focus"])
      button.addEventListener(type, () => bring().catch(() => {}), { once: true });
  }
  return { open };
})();
