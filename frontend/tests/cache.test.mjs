// How the page keeps answers between screens (src/cache.js, 0.18 / 0.19). Run: node --test tests/cache.test.mjs
// (in smnet-price-dashboard/frontend; needs Node 18 or newer, nothing else).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ask, background, foreground, forget, forgetAll, kept, overviewCache, remember } from "../src/cache.js";

// a pretend server: counts how often each path is asked for
function server() {
  const asked = [];
  const answers = {};
  const fetchAnswer = (path) => { asked.push(path); return Promise.resolve(answers[path] ?? { path, n: asked.length }); };
  return { asked, answers, fetchAnswer };
}

test("opened again within 30 s: shown from the page, not asked again", async () => {
  forgetAll();
  const s = server();
  const a = await remember("/summary", s.fetchAnswer);
  const b = await remember("/summary", s.fetchAnswer);
  assert.equal(s.asked.length, 1);
  assert.equal(a, b);
});

test("two screens wanting the same answer at the same time: asked once", async () => {
  forgetAll();
  const s = server();
  const [a, b] = await Promise.all([ask("/shop-changes", s.fetchAnswer), ask("/shop-changes", s.fetchAnswer)]);
  assert.equal(s.asked.length, 1);
  assert.equal(a, b);
});

test("your own action (a POST) forgets everything, the Overview's tabs included", async () => {
  forgetAll();
  const s = server();
  await remember("/changes?days=8", s.fetchAnswer);
  overviewCache.set("phongvu", { rows: [], at: Date.now() });
  forgetAll();
  assert.equal(kept("/changes?days=8"), null);
  assert.equal(overviewCache.size, 0);
  await remember("/changes?days=8", s.fetchAnswer);
  assert.equal(s.asked.length, 2);
});

test("an answer that was on its way during your action is not kept", async () => {
  forgetAll();
  let release;
  const slow = () => new Promise((r) => { release = () => r({ old: true }); });
  const p = ask("/auto", slow);
  forgetAll();                           // e.g. you pressed "Run now" meanwhile
  release();
  await p;
  assert.equal(kept("/auto"), null);
});

test("kept up to 15 minutes, then not shown any more", async () => {
  forgetAll();
  const s = server();
  const realNow = Date.now;
  try {
    await remember("/catalog", s.fetchAnswer);
    const t0 = realNow();
    Date.now = () => t0 + 14 * 60_000;
    assert.ok(kept("/catalog"));
    Date.now = () => t0 + 16 * 60_000;
    assert.equal(kept("/catalog"), null);
  } finally {
    Date.now = realNow;
  }
});

test("older than 30 s: asked again (the screen shows the kept one meanwhile)", async () => {
  forgetAll();
  const s = server();
  const realNow = Date.now;
  try {
    await remember("/review", s.fetchAnswer);
    const t0 = realNow();
    Date.now = () => t0 + 31_000;
    assert.ok(kept("/review"));                    // still shown at once
    await remember("/review", s.fetchAnswer);      // but asked again
    assert.equal(s.asked.length, 2);
  } finally {
    Date.now = realNow;
  }
});

test("a failed answer is not kept, the next try asks again", async () => {
  forgetAll();
  let n = 0;
  const flaky = () => (++n === 1 ? Promise.reject(new Error("503")) : Promise.resolve({ ok: true }));
  await assert.rejects(ask("/duplicates", flaky));
  assert.equal(kept("/duplicates"), null);
  assert.deepEqual(await ask("/duplicates", flaky), { ok: true });
});

// ---- 0.19 ----

test("an action forgets only what it changes (the switch: only Tự động)", async () => {
  forgetAll();
  const s = server();
  await remember("/auto", s.fetchAnswer);
  await remember("/changes?days=8", s.fetchAnswer);
  overviewCache.set("", { rows: [], at: Date.now() });
  forget(["/auto"]);
  assert.equal(kept("/auto"), null);
  assert.ok(kept("/changes?days=8"));
  assert.equal(overviewCache.size, 1);          // Tổng quan kept too
  forget(["/comparison", "/products/"]);        // e.g. Áp dụng
  assert.equal(overviewCache.size, 0);
  assert.ok(kept("/changes?days=8"));
});

test("an answer on its way during an action about something else is still kept", async () => {
  forgetAll();
  let release;
  const slow = () => new Promise((r) => { release = () => r({ ok: true }); });
  const p = ask("/catalog", slow);
  forget(["/auto"]);
  release();
  await p;
  assert.ok(kept("/catalog"));
});

test("background work waits while a person waits for a screen", async () => {
  const order = [];
  let release;
  const screen = foreground(new Promise((r) => { release = r; })).then(() => order.push("screen"));
  const bg = background(async () => { order.push("background"); });
  await new Promise((r) => setTimeout(r, 400));
  assert.deepEqual(order, []);                  // still waiting for the screen
  release();
  await Promise.all([screen, bg]);
  assert.deepEqual(order, ["screen", "background"]);
});

test("background work: at most 2 at a time, in order", async () => {
  let running = 0, most = 0;
  const started = [];
  const task = (n) => async () => { started.push(n); running += 1; most = Math.max(most, running); await new Promise((r) => setTimeout(r, 30)); running -= 1; };
  await Promise.all([1, 2, 3, 4, 5].map((n) => background(task(n))));
  assert.equal(most, 2);
  assert.deepEqual(started, [1, 2, 3, 4, 5]);
});

// ---- 0.19.1 ----

test("Tổng quan tabs go ahead of the other screens in the background, still in their own order", async () => {
  const started = [];
  let release;
  const hold = foreground(new Promise((r) => { release = r; }));     // nothing starts while a person waits
  const t = (n) => async () => { started.push(n); };
  const all = [background(t("screen1")), background(t("screen2")), background(t("tab1"), { first: true }),
               background(t("tab2"), { first: true })];
  release(); await hold; await Promise.all(all);
  assert.deepEqual(started, ["tab1", "tab2", "screen1", "screen2"]);
});
