import assert from "node:assert/strict";
import test from "node:test";
import { NET_INCOME_RATE_TABLE, estimateNetIncome, estimateNetRatio } from "../src/net-income.js";

test("アンカー点（年収帯の境界）では表の手取り率をそのまま乗じた値になる", () => {
  assert.equal(estimateNetIncome(300), 246);
  assert.equal(estimateNetIncome(500), 400);
  assert.equal(estimateNetIncome(2000), 1360);
  assert.equal(estimateNetIncome(3000), 1860);
});

test("アンカー間は手取り率を線形補間してから乗じる", () => {
  assert.equal(estimateNetRatio(400), 0.81);
  assert.equal(estimateNetIncome(400), 324);
});

test("アンカー範囲外は端の手取り率へクランプする", () => {
  assert.equal(estimateNetIncome(100), 82);
  assert.equal(estimateNetIncome(5000), 3100);
});

test("非数値・0以下・無限大は0を返す", () => {
  assert.equal(estimateNetIncome(0), 0);
  assert.equal(estimateNetIncome(-100), 0);
  assert.equal(estimateNetIncome("abc"), 0);
  assert.equal(estimateNetIncome(Infinity), 0);
});

test("手取り額は年収100万から3500万まで単調増加する", () => {
  let previous = -Infinity;
  for (let gross = 100; gross <= 3500; gross += 50) {
    const net = estimateNetIncome(gross);
    assert.equal(net > previous, true, `gross=${gross} で単調増加していない (net=${net}, previous=${previous})`);
    previous = net;
  }
});

test("estimateNetRatioはアンカー間を補間した手取り率を返す", () => {
  assert.equal(estimateNetRatio(300), 0.82);
  assert.equal(estimateNetRatio(2000), 0.68);
  assert.equal(estimateNetRatio(400), 0.81);
  assert.equal(estimateNetRatio(0), 0);
  assert.equal(estimateNetRatio(-1), 0);
});

test("制度値テーブルは出典・URL・取得日を持ち凍結されている", () => {
  assert.equal(NET_INCOME_RATE_TABLE.retrievedAt, "2026-07-09");
  assert.equal(typeof NET_INCOME_RATE_TABLE.source, "string");
  assert.equal(NET_INCOME_RATE_TABLE.sourceUrl.startsWith("https://"), true);
  assert.equal(typeof NET_INCOME_RATE_TABLE.note, "string");
  assert.equal(Object.isFrozen(NET_INCOME_RATE_TABLE.brackets), true);
  assert.equal(Object.isFrozen(NET_INCOME_RATE_TABLE.brackets[0]), true);
});
