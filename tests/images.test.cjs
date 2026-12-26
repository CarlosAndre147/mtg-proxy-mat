const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require.resolve("../src/print/images.js"), "utf8");

function load(globals = {}) {
  const ctx = vm.createContext({
    console,
    setTimeout,
    clearTimeout,
    URL,
    Blob,
    Response,
    Uint8Array,
    DOMException,
    location: { origin: "https://site.test" },
    ...globals,
  });
  vm.runInContext(
    source +
      ";globalThis.api = { createWorkerPool, createLimiter, fetchScan, isPlainJpeg, prepareScan, trimScanCache, cropBackground, enhanceBitmap, scanWorkerSource, wantsEnhancement };",
    ctx,
  );
  return ctx;
}
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// Workers that answer when told to.
function fakeWorkers() {
  const made = [];
  return {
    made,
    spawn: () => {
      const worker = {
        ended: false,
        got: [],
        postMessage(message) {
          this.got.push(message);
        },
        terminate() {
          this.ended = true;
        },
        answer(result) {
          this.onmessage({ data: { id: this.got.at(-1).id, result } });
        },
      };
      made.push(worker);
      return worker;
    },
  };
}

test("worker pool runs at most `size` tasks and keeps the order of the line", async () => {
  const { api } = load(),
    { made, spawn } = fakeWorkers();
  const pool = api.createWorkerPool({ size: 2, spawn, idleMs: 5 });
  const jobs = ["a", "b", "c", "d"].map((task) => pool.run(task));
  assert.deepEqual(
    made.map((w) => w.got.map((m) => m.task)),
    [["a"], ["b"]],
  );
  made[1].answer("B");
  assert.equal(await jobs[1], "B");
  assert.deepEqual(
    made[1].got.map((m) => m.task),
    ["b", "c"],
  );
  made[0].answer("A");
  made[1].answer("C");
  made[0].answer("D");
  assert.deepEqual(await Promise.all(jobs), ["A", "B", "C", "D"]);
  assert.equal(made.length, 2);
  await tick(20);
  assert.ok(
    made.every((w) => w.ended),
    "idle workers give their memory back",
  );
  assert.equal(pool.workers, 0);
});

test("aborting drops waiting tasks and ends only the busy worker of that job", async () => {
  const { api } = load(),
    { made, spawn } = fakeWorkers();
  const pool = api.createWorkerPool({ size: 2, spawn, idleMs: 1 });
  const pdf = new AbortController();
  const preview = pool.run("preview");
  const mine = ["x", "y"].map((task) => pool.run(task, { signal: pdf.signal }));
  const after = pool.run("later");
  pdf.abort();
  for (const job of mine) await assert.rejects(job, { name: "AbortError" });
  assert.equal(made[0].ended, false, "the preview keeps its worker");
  assert.equal(made[1].ended, true);
  assert.deepEqual(
    made[2].got.map((m) => m.task),
    ["later"],
  );
  made[0].answer(1);
  made[2].answer(2);
  assert.deepEqual([await preview, await after], [1, 2]);
  pool.run("end", { signal: pdf.signal }).catch(() => {});
  await assert.rejects(pool.run("z", { signal: pdf.signal }), {
    name: "AbortError",
  });
  for (const w of made) w.terminate();
});

test("a broken worker rejects its task and the line goes on with a new one", async () => {
  const { api } = load(),
    { made, spawn } = fakeWorkers();
  const pool = api.createWorkerPool({ size: 1, spawn, idleMs: 1 });
  const first = pool.run("a"),
    second = pool.run("b");
  made[0].onerror({ preventDefault() {} });
  await assert.rejects(first, /Worker failed/);
  assert.equal(made[0].ended, true);
  made[1].answer("ok");
  assert.equal(await second, "ok");
});

test("limiter never exceeds its maximum, even as places are handed over", async () => {
  const { api } = load();
  const limit = api.createLimiter(2);
  let now = 0,
    peak = 0;
  await Promise.all(
    Array.from({ length: 12 }, async (_, i) => {
      await tick(i % 4);
      return limit(async () => {
        peak = Math.max(peak, ++now);
        await tick(1);
        now--;
      });
    }),
  );
  assert.equal(peak, 2);
  const stop = new AbortController();
  let release;
  const held = [0, 1].map(() =>
    limit(() => new Promise((r) => (release = [...(release || []), r]))),
  );
  await tick();
  const queued = limit(() => "never", stop.signal);
  stop.abort();
  await assert.rejects(queued, { name: "AbortError" });
  release.forEach((r) => r());
  await Promise.all(held);
  assert.equal(await limit(() => "free"), "free");
});

test("scan download retries outages, gives up on missing files and stops when aborted", async () => {
  let calls = 0;
  const fast = (fn) => setTimeout(fn, 0);
  const answers = [new Response("", { status: 503 }), new Response("scan")];
  const { api } = load({
    setTimeout: fast,
    fetch: async () => answers[calls++],
  });
  assert.equal(await (await api.fetchScan("u")).text(), "scan");
  assert.equal(calls, 2);

  calls = 0;
  const missing = load({
    setTimeout: fast,
    fetch: async () => (calls++, new Response("", { status: 404 })),
  });
  await assert.rejects(missing.api.fetchScan("u"), /HTTP 404/);
  assert.equal(calls, 1);

  const stop = new AbortController();
  const hanging = load({
    fetch: (_, { signal }) =>
      new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason)),
      ),
  });
  const pending = hanging.api.fetchScan("u", { signal: stop.signal });
  await tick();
  stop.abort();
  await assert.rejects(pending, { name: "AbortError" });
});

// Marker segments of a JPEG, enough for the check.
const segment = (marker, body) => [
  0xff,
  marker,
  (body.length + 2) >> 8,
  (body.length + 2) & 255,
  ...body,
];
const text = (s) => [...Buffer.from(s, "latin1")];
const jpeg = ({ sof = 0xc2, bits = 8, parts = 3, extra = [] } = {}) =>
  new Uint8Array([
    0xff,
    0xd8,
    ...segment(0xe0, text("JFIF\0\x01\x01\0\0\x01\0\x01\0\0")),
    ...extra,
    ...segment(0xdb, new Array(65).fill(1)),
    ...segment(sof, [bits, 3, 168, 2, 160, parts, 1, 0x22, 0, 2, 17, 1]),
    ...segment(0xda, [3, 1, 0, 2, 17, 3, 17, 0, 63, 0]),
    1,
    2,
    3,
  ]);

test("only a plain RGB JPEG is embedded byte for byte", () => {
  const { api } = load();
  assert.equal(api.isPlainJpeg(jpeg()), true);
  assert.equal(api.isPlainJpeg(jpeg({ sof: 0xc0 })), true);
  assert.equal(api.isPlainJpeg(jpeg({ parts: 4 })), false, "CMYK");
  assert.equal(api.isPlainJpeg(jpeg({ parts: 1 })), false, "gray");
  assert.equal(api.isPlainJpeg(jpeg({ bits: 12 })), false);
  assert.equal(api.isPlainJpeg(jpeg({ sof: 0xc9 })), false, "arithmetic");
  for (const [marker, body] of [
    [0xe2, "ICC_PROFILE\0"],
    [0xee, "Adobe\0d\0\0\0\0\0"],
    [0xe1, "Exif\0\0"],
  ])
    assert.equal(
      api.isPlainJpeg(jpeg({ extra: segment(marker, text(body)) })),
      false,
      body,
    );
  assert.equal(api.isPlainJpeg(new Uint8Array([0x89, 0x50, 0x4e])), false);
  assert.equal(api.isPlainJpeg(new Uint8Array([0xff, 0xd8])), false);
});

// prepareScan over a stub of the workers, which reports what it was asked.
function scans(file, answer, extra = {}) {
  const tasks = [];
  const ctx = load({
    fetch: async () => new Response(file),
    ...extra,
  });
  ctx.answer = (task) => (tasks.push(task), answer(task));
  vm.runInContext("runScan = async (task) => answer(task)", ctx);
  return { ctx, tasks };
}

test("an untouched scan keeps its own bytes; a cropped or odd one is encoded again", async () => {
  const corners = { tl: [1, 1, 1] };
  const file = jpeg();
  const plain = scans(file, () => ({ corners, original: true }));
  const direct = await plain.ctx.api.prepareScan("https://x/a.jpg");
  assert.deepEqual([...direct.data], [...file]);
  assert.equal(plain.tasks[0].plain, true, "the worker still judges the crop");
  assert.equal(plain.tasks[0].enhance, false);

  const cropped = scans(file, () => ({ corners, jpeg: new Blob(["cropped"]) }));
  assert.equal(
    Buffer.from((await cropped.ctx.api.prepareScan("u")).data).toString(),
    "cropped",
  );
  const profile = scans(jpeg({ parts: 4 }), () => ({
    corners,
    jpeg: new Blob(["converted"]),
  }));
  await profile.ctx.api.prepareScan("u");
  assert.equal(profile.tasks[0].plain, false);
});

test("enhanced scans are kept for the next PDF and the oldest leave first", async () => {
  const rows = new Map();
  const path = (r) => new URL(r.url || r).pathname;
  const caches = {
    open: async () => ({
      match: async (key) => {
        for (const [url, response] of rows)
          if (path(url) === path(key)) return response.clone();
      },
      put: async (key, response) => rows.set(key, response),
      keys: async () => [...rows.keys()].map((url) => ({ url })),
      delete: async (request) => rows.delete(request.url),
    }),
  };
  const enhance = () => ({
    corners: { tl: [9, 9, 9] },
    jpeg: new Blob(["x".repeat(100)]),
  });
  const { ctx, tasks } = scans(jpeg(), enhance, { caches });
  for (const url of ["https://x/1?v=1", "https://x/2?v=1", "https://x/3?v=1"])
    await ctx.api.prepareScan(url, { enhance: true });
  const again = await ctx.api.prepareScan("https://x/2?v=1", { enhance: true });
  assert.equal(tasks.length, 3, "the second PDF does not enhance again");
  assert.equal(again.data.length, 100);
  assert.deepEqual(again.corners.tl.length, 3);
  await ctx.api.trimScanCache(250);
  assert.equal(rows.size, 2);
  assert.ok(![...rows.keys()][0].includes("x%2F1"));
  await ctx.api.prepareScan("https://x/1?v=1");
  assert.equal(rows.size, 2, "scans that are not enhanced are not kept");
});

test("without the Cache API every scan is still prepared", async () => {
  const { ctx } = scans(jpeg(), () => ({ corners: {}, jpeg: new Blob(["y"]) }));
  const result = await ctx.api.prepareScan("u", { enhance: true });
  assert.equal(result.data.length, 1);
  await ctx.api.trimScanCache();
});

test("soft and low-resolution scans share the treatment and the original-image choice", () => {
  const { api } = load();
  assert.equal(api.wantsEnhancement({ lowResScan: true }), true);
  assert.equal(api.wantsEnhancement({ scanSoft: true }), true);
  assert.equal(
    api.wantsEnhancement({ scanSoft: true, useOriginalImage: true }),
    false,
  );
  assert.equal(api.wantsEnhancement({}), false);
});

test("enhancement doubles the scan and never exceeds 1344 px", () => {
  const { api } = load();
  const sizes = [];
  const canvas = (w, h) => {
    sizes.push([w, h]);
    return {
      width: w,
      height: h,
      getContext: () => ({
        drawImage() {},
        putImageData() {},
        getImageData: () => ({ data: new Uint8ClampedArray(4 * w * h) }),
      }),
    };
  };
  api.enhanceBitmap({ width: 67, height: 93 }, canvas);
  assert.deepEqual(sizes.at(-1), [134, 186]);
  sizes.length = 0;
  api.enhanceBitmap({ width: 1000, height: 14 }, canvas);
  assert.deepEqual(sizes.at(-1), [1344, 19]);
});

test("the worker carries every function it calls", () => {
  const { api } = load();
  const worker = vm.createContext({ self: {} });
  vm.runInContext(api.scanWorkerSource(), worker);
  assert.equal(typeof worker.self.onmessage, "function");
  for (const name of ["cropBackground", "cornerColors", "enhanceBitmap"])
    assert.equal(typeof worker[name], "function");
});
