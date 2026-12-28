"use strict";

/* What the scripts of the table find instead of a page when they run in a worker
 * (load-worker.js): a canvas to draw on and nothing else. Texts stay as their keys;
 * the page that shows them has the words. */
self.window = self;
const NO_ELEMENT = { value: "", selectedOptions: [], dataset: {}, classList: { contains: () => true } };
const CHOSEN = { translator: "ai" }; // what the options of the page say
self.document = {
  addEventListener() {},
  getElementById: (id) => (CHOSEN[id] ? { ...NO_ELEMENT, value: CHOSEN[id] } : NO_ELEMENT),
  createElement(name) {
    if (name !== "canvas") return {};
    const canvas = new OffscreenCanvas(1, 1);
    canvas.toBlob = (then, type, quality) => canvas.convertToBlob({ type, quality }).then(then);
    return canvas;
  },
};
const t = (key) => key,
  isKey = (text) => /^[a-z]+(\.[a-zA-Z0-9]+)+$/.test(text);
