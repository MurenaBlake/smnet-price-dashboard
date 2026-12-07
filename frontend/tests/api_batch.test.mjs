// How the screens use /batch (src/api.js preload / prefetch, 0.25.14), against a pretend WordPress.
// Run: node --test tests/api_batch.test.mjs   (in smnet-price-dashboard/frontend; Node 18 or newer)
import assert from "node:assert/strict";
import { test } from "node:test";

// the page inside WordPress: window.SMNET_PM (class-app.php) and fetch, both pretend
globalThis.window = { SMNET_PM: { restUrl: "https://shop.test/wp-json/smnet-pm/v1/", nonce: "n", features: {} } };
globalThis.document = { hidden: false };
const asked = [];
let refuse = null;                                   // a path the pretend plugin refuses inside /batch
let noBatch = false;                                 // an older plugin: /batch does not exist
globalThis.fetch = async (url) => {
  const u = new URL(url);
  const route = u.pathname.replace("/wp-json/smnet-pm/v1", "");
  asked.push(route === "/batch" ? ["batch", ...u.searchParams.getAll("p[]")] : ["alone", route + u.search]);
  const json = (status, body) => ({ ok: status < 300, status, statusText: String(status), json: async () => body });
  if (route === "/batch") {
    if (noBatch) return json(404, { code: "rest_no_route", message: "No route was found" });
    const answers = {};
    for (const p of u.searchParams.getAll("p[]")) {
      answers[p] = p === refuse ? { status: 403, data: { code: "rest_forbidden", message: "Not allowed" } }
                                : { status: 200, data: { path: p } };
    }
    return json(200, { answers });
  }
  return json(200, { path: route + u.search, alone: true });
};

const { api, paths, preload, prefetch, batchable } = await import("../src/api.js");
const { forgetAll } = await import("../src/cache.js");
const settle = () => new Promise((r) => setTimeout(r, 400));   // the background queue polls every 150 ms

test("which answers travel together: the small ones; never the big lists", () => {
  for (const p of [paths.summary(), paths.changes(8), paths.review("candidate", 30, 0, "sent_back"), paths.catalog(),
                   paths.shopChanges(), paths.auto(), paths.priceChanges(), paths.access(), paths.mail()]) {
    assert.equal(batchable(p), true, p);
  }
  for (const p of [paths.suggestions(), paths.duplicates(), paths.cleanup(), paths.comparison(""), paths.product(5)]) {
    assert.equal(batchable(p), false, p);
  }
});

test("Tự động's first load: ONE request for its four answers; its parts share it", async () => {
  forgetAll(); asked.length = 0;
  preload([paths.auto(), paths.priceChanges(), paths.mail(), paths.access()]);
  const [auto, mail] = await Promise.all([api.auto(), api.mail()]);
  assert.deepEqual(asked, [["batch", "/auto", "/price-changes?full=1", "/mail", "/access"]]);
  assert.deepEqual(auto, { path: "/auto" });
  assert.deepEqual(mail, { path: "/mail" });
});

test("query strings survive the trip (/changes?days=8, /review?...)", async () => {
  forgetAll(); asked.length = 0;
  const review = paths.review("candidate", 1);
  preload([paths.summary(), review]);
  const r = await api.review("candidate", 1);
  assert.deepEqual(asked, [["batch", "/summary", review]]);
  assert.deepEqual(r, { path: review });
});

test("opened again within 30 s: nothing is asked", async () => {
  forgetAll(); asked.length = 0;
  preload([paths.auto(), paths.mail()]);
  await api.auto();
  preload([paths.auto(), paths.mail()]);
  await api.mail();
  assert.equal(asked.length, 1);
});

test("one answer refused inside the batch: only that screen gets the error", async () => {
  forgetAll(); asked.length = 0; refuse = "/access";
  preload([paths.auto(), paths.access()]);
  await assert.rejects(api.access(), /Not allowed/);
  assert.deepEqual(await api.auto(), { path: "/auto" });
  refuse = null;
});

test("an older plugin without /batch: the screens still load, one request each", async () => {
  forgetAll(); asked.length = 0; noBatch = true;
  preload([paths.auto(), paths.mail()]);
  assert.deepEqual(await api.auto(), { path: "/auto", alone: true });
  assert.deepEqual(asked, [["batch", "/auto", "/mail"], ["alone", "/auto"], ["alone", "/mail"]]);
  noBatch = false;
});

test("background loading: the small answers in one request, then the big ones one by one", async () => {
  forgetAll(); asked.length = 0;
  const list = [paths.changes(8), paths.review("candidate", 30, 0, "sent_back"), paths.suggestions(), paths.catalog(),
                paths.duplicates(), paths.shopChanges(), paths.cleanup(), paths.auto(), paths.priceChanges(),
                paths.access(), paths.mail()];
  await prefetch(list);
  await settle();
  assert.deepEqual(asked[0], ["batch", ...list.filter(batchable)]);
  assert.deepEqual(asked.slice(1), [["alone", "/suggestions"], ["alone", "/catalog/duplicates"], ["alone", "/cleanup"]]);
  assert.equal(asked.length, 4);                     // was 11
});
