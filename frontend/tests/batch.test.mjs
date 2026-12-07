// Several answers in one request (src/cache.js askMany, 0.25.14). Run: node --test tests/batch.test.mjs
// (in smnet-price-dashboard/frontend; needs Node 18 or newer, nothing else).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ask, askMany, forget, forgetAll, kept } from "../src/cache.js";

// a pretend server: counts the requests (one /batch = one request) and what each asked for
function server({ fail = false, refuse = [], leaveOut = [] } = {}) {
  const requests = [];
  const fetchMany = (list) => {
    requests.push(["batch", ...list]);
    if (fail) return Promise.reject(new Error("404 rest_no_route"));        // an older plugin without /batch
    const out = {};
    for (const p of list) {
      if (leaveOut.includes(p)) continue;
      out[p] = refuse.includes(p) ? new Error(`refused ${p}`) : { path: p };
    }
    return Promise.resolve(out);
  };
  const fetchAnswer = (path) => { requests.push(["alone", path]); return Promise.resolve({ path, alone: true }); };
  return { requests, fetchMany, fetchAnswer };
}

test("several answers: ONE request, and each answer is kept under its own path", async () => {
  forgetAll();
  const s = server();
  const results = await askMany(["/auto", "/mail", "/access"], s.fetchMany, s.fetchAnswer);
  assert.deepEqual(s.requests, [["batch", "/auto", "/mail", "/access"]]);
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "fulfilled", "fulfilled"]);
  assert.deepEqual(kept("/mail").data, { path: "/mail" });
});

test("a screen asking while the batch is on its way waits for it (no second request)", async () => {
  forgetAll();
  const s = server();
  const batch = askMany(["/auto", "/mail"], s.fetchMany, s.fetchAnswer);
  const mail = await ask("/mail", s.fetchAnswer);                    // what show() does
  await batch;
  assert.deepEqual(mail, { path: "/mail" });
  assert.equal(s.requests.length, 1);
});

test("an older plugin without /batch: every answer is asked on its own, nothing breaks", async () => {
  forgetAll();
  const s = server({ fail: true });
  const results = await askMany(["/auto", "/mail"], s.fetchMany, s.fetchAnswer);
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "fulfilled"]);
  assert.deepEqual(s.requests.slice(1), [["alone", "/auto"], ["alone", "/mail"]]);
  assert.equal(kept("/auto").data.alone, true);
});

test("one refused answer fails only that screen; the others arrive", async () => {
  forgetAll();
  const s = server({ refuse: ["/access"] });
  const results = await askMany(["/auto", "/access"], s.fetchMany, s.fetchAnswer);
  assert.equal(results[0].status, "fulfilled");
  assert.equal(results[1].status, "rejected");
  assert.match(results[1].reason.message, /refused \/access/);
  assert.equal(kept("/access"), null);
});

test("an answer missing from the batch is asked on its own", async () => {
  forgetAll();
  const s = server({ leaveOut: ["/mail"] });
  await askMany(["/auto", "/mail"], s.fetchMany, s.fetchAnswer);
  assert.deepEqual(s.requests, [["batch", "/auto", "/mail"], ["alone", "/mail"]]);
});

test("paths already on their way are not asked twice; one path alone needs no batch", async () => {
  forgetAll();
  const s = server();
  const first = ask("/auto", s.fetchAnswer);
  await askMany(["/auto", "/mail"], s.fetchMany, s.fetchAnswer);    // only /mail is left: asked alone
  await first;
  assert.deepEqual(s.requests, [["alone", "/auto"], ["alone", "/mail"]]);
});

test("your own action during the batch: its (older) answer is not kept", async () => {
  forgetAll();
  const s = server();
  const batch = askMany(["/auto", "/mail"], s.fetchMany, s.fetchAnswer);
  forget(["/auto"]);                                                  // e.g. the switch was clicked meanwhile
  await batch;
  assert.equal(kept("/auto"), null);
  assert.deepEqual(kept("/mail").data, { path: "/mail" });
});
