// 1.0 (7 Dec 2026, Khanh): Tự động shows its rules as a table, one rule per row (format.js ruleRows).
// Run: node --test tests/rules.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { ruleRows } from "../src/format.js";

const STAGING = { step: 20, max_prices: 2000, allow_lower: "one_shop", allow_sale: true, max_plan_days: 3, min_days: 6,
  max_sets: 5000, trash_days: 30, crawler_days: 30 };
const W = {   // the words, as i18n.jsx gives them (short test copy)
  step: ["Bước giá", (n) => `tối đa ${n}%`], perRun: ["Số giá", (n) => (n >= 2000 ? "tất cả" : `tối đa ${n}`)],
  lower: ["Tăng / giảm", { one_shop: "một", agreed: "hai", known_cost: "vốn", true: "cả hai", false: "chỉ tăng" }],
  sale: ["Khuyến mãi", ["để yên", "được đổi"]], planDays: ["Giá đối thủ", (n) => `${n} ngày`],
  minDays: ["Khoảng cách", (n) => `${n} ngày`], sets: ["Nhóm trùng", (n) => (n >= 5000 ? "hết" : `${n}`), (d) => `rác ${d}`],
  young: ["Sản phẩm mới", (n) => `dưới ${n}`],
};

test("staging's rules, in order, one per row", () => {
  assert.deepEqual(ruleRows(STAGING, W), [
    ["Bước giá", "tối đa 20%"], ["Số giá", "tất cả"], ["Tăng / giảm", "một"], ["Khuyến mãi", "được đổi"],
    ["Giá đối thủ", "3 ngày"], ["Khoảng cách", "6 ngày"], ["Nhóm trùng", "hết · rác 30"], ["Sản phẩm mới", "dưới 30"],
  ]);
});

test("other settings, and rows left out when a rule is off", () => {
  const rows = ruleRows({ ...STAGING, max_prices: 400, allow_lower: false, allow_sale: false, max_plan_days: undefined,
    max_sets: 200, trash_days: 0, crawler_days: 0 }, W);
  assert.deepEqual(rows.map((r) => r[1]), ["tối đa 20%", "tối đa 400", "chỉ tăng", "để yên", "3 ngày", "6 ngày", "200"]);
  assert.equal(ruleRows({ ...STAGING, allow_lower: true }, W)[2][1], "cả hai");
  assert.equal(ruleRows({ ...STAGING, allow_lower: "known_cost" }, W)[2][1], "vốn");
});

test("no limits yet: no rows", () => {
  assert.deepEqual(ruleRows(null, W), []);
});
