"use strict";

/* ------------------------------------------------------------
 * The person's own pictures, kept in this browser.
 *
 * They have a database of their own, apart from the decks: what goes to the
 * account, to a link or to the statistics is made from the decks, so a photo
 * cannot go along by accident. Only a deck file, which the person downloads
 * and hands over, carries them (custom-art.js).
 * ---------------------------------------------------------- */
const ArtPhotos = (() => {
  // Enough for a whole card at 600 dpi, and small enough to send in a chat.
  const LONG_SIDE = 2100,
    MAX_FILE = 60e6,
    UNUSED_FOR = 30 * 86400000;
  let connection = null;
  const decoded = new Map(); // the last few, ready to draw while dragging

  function open() {
    connection ||= new Promise((resolve, reject) => {
      const request = indexedDB.open("proxy-mat-photos", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("photos", { keyPath: "id" });
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          connection = null;
        };
        resolve(request.result);
      };
      request.onerror = () => {
        connection = null;
        reject(request.error);
      };
    });
    return connection;
  }
  async function transact(mode, work) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("photos", mode),
        request = work(tx.objectStore("photos"));
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }
  const get = (id) =>
    transact("readonly", (store) => store.get(id)).then((row) => row?.blob);

  async function digest(blob) {
    const hash = await crypto.subtle.digest("SHA-1", await blob.arrayBuffer());
    return [...new Uint8Array(hash)]
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("");
  }
  const encode = (canvas, type) =>
    new Promise((resolve) => canvas.toBlob(resolve, type, 0.88));

  // A picture written again at a printable size, which also leaves out where and when a
  // photo was taken. `whole` fills what is see-through, for a card.
  async function shrink(file, longest = LONG_SIDE, whole = true) {
    const refused = (key) => Object.assign(Error(t(key)), { shown: true });
    if (file.size > MAX_FILE) throw refused("art.tooBig");
    let image;
    try {
      image = await createImageBitmap(file);
    } catch {
      throw refused("art.unreadable");
    }
    const scale = Math.min(1, longest / Math.max(image.width, image.height)),
      canvas = document.createElement("canvas");
    let blob;
    try {
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      if (whole && !/jpe?g/.test(file.type)) {
        // Ready-made cards often come with see-through corners, and they are
        // printed square: their own border shows there.
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const over = 0.04;
        ctx.drawImage(
          image,
          -over * canvas.width,
          -over * canvas.height,
          canvas.width * (1 + 2 * over),
          canvas.height * (1 + 2 * over),
        );
      }
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      blob = await encode(canvas, "image/webp");
      if (blob?.type !== "image/webp") blob = await encode(canvas, "image/jpeg");
    } finally {
      releaseImage(image);
      releaseImage(canvas);
    }
    if (!blob) throw refused("art.unreadable");
    return blob;
  }
  // Keeps a picture and returns its id.
  const add = async (file) => store(await shrink(file));
  async function store(blob) {
    const id = await digest(blob);
    await transact("readwrite", (s) => s.put({ id, blob, used: Date.now() }));
    return id;
  }

  // The picture ready to draw, or null when this browser does not have it.
  function bitmap(id) {
    if (!id) return Promise.resolve(null);
    const known = decoded.get(id);
    if (known) {
      decoded.delete(id);
      decoded.set(id, known);
      return known;
    }
    const pending = get(id)
      .then((blob) => (blob ? createImageBitmap(blob) : null))
      .catch(() => null);
    decoded.set(id, pending);
    pending.then((image) => image || decoded.delete(id));
    if (decoded.size > 4) decoded.delete(decoded.keys().next().value);
    return pending;
  }

  // Pictures no deck has used for a month go away by themselves.
  async function prune(inUse) {
    const now = Date.now();
    await transact("readwrite", (s) => {
      const request = s.openCursor();
      request.onsuccess = () => {
        const row = request.result;
        if (!row) return;
        if (inUse.has(row.value.id)) row.update({ ...row.value, used: now });
        else if (now - row.value.used > UNUSED_FOR) row.delete();
        row.continue();
      };
    });
  }
  return { add, shrink, store, get, bitmap, prune };
})();
