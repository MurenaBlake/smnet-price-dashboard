// 0.25.15: the change-type chips on Tổng quan (format.js kindsOf). Run: node --test tests/kinds.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { kindsOf } from "../src/format.js";

const sug = (change_pct, market = [{}, {}], state = "open") => ({ state, change_pct, market });

test("raises and cuts, within and beyond one run's 20%", () => {
  assert.deepEqual(kindsOf(sug(12.2)), ["upSmall"]);            // P1
  assert.deepEqual(kindsOf(sug(20)), ["upSmall"]);
  assert.deepEqual(kindsOf(sug(221.8)), ["upBig"]);             // P2
  assert.deepEqual(kindsOf(sug(-15.5)), ["downSmall"]);         // P3
  assert.deepEqual(kindsOf(sug(-69.8)), ["downBig"]);           // P4
});

test("as the screen shows it: -20,01% is shown -20,0% and counts as within 20%", () => {
  assert.deepEqual(kindsOf(sug(-20.01)), ["downSmall"]);
  assert.deepEqual(kindsOf(sug(-20.06)), ["downBig"]);
});

test("only one competitor is a chip of its own, on top of the direction", () => {
  assert.deepEqual(kindsOf(sug(-16.3, [{ site: "phongvu" }])), ["downSmall", "one"]);   // P5
});

test("not open, no suggestion, no change: no chip", () => {
  assert.deepEqual(kindsOf(undefined), []);
  assert.deepEqual(kindsOf(sug(10, [{}], "applied")), []);
  assert.deepEqual(kindsOf(sug(null)), []);
  assert.deepEqual(kindsOf(sug(0, [{}, {}])), []);
});
