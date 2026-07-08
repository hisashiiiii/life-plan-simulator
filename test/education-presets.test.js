import assert from "node:assert/strict";
import test from "node:test";
import { PLAN_LIMITS, normalizeRecurringItem } from "../src/domain.js";
import {
  EDUCATION_COST_DATA,
  EDUCATION_PATH_PRESETS,
  createEducationItems
} from "../src/education-presets.js";

const BASE_YEAR = 2026;
const allPublicPath = EDUCATION_PATH_PRESETS.find((preset) => preset.id === "all-public").path;

test("オール公立の進路は将来の誕生年から5段階の教育費行を生成する", () => {
  const items = createEducationItems({ birthYear: 2030, path: allPublicPath }, BASE_YEAR);

  assert.equal(items.length, 5);
  assert.deepEqual(items.map(({ name, startYear, endYear, annualAmount }) => ({ name, startYear, endYear, annualAmount })), [
    { name: "教育費 幼稚園(公立)", startYear: 2033, endYear: 2035, annualAmount: 18.5 },
    { name: "教育費 小学校(公立)", startYear: 2036, endYear: 2041, annualAmount: 36.7 },
    { name: "教育費 中学校(公立)", startYear: 2042, endYear: 2044, annualAmount: 54.2 },
    { name: "教育費 高校(公立)", startYear: 2045, endYear: 2047, annualAmount: 59.7 },
    { name: "教育費 大学(国公立)", startYear: 2048, endYear: 2051, annualAmount: 65 }
  ]);
  for (const item of items) {
    assert.equal(item.type, "expense");
    assert.equal(item.growthRate, 0);
  }
});

test("過去に終了した段階は生成せず、途中の段階は開始年を基準年へ丸める", () => {
  const items = createEducationItems({ birthYear: BASE_YEAR - 8, path: allPublicPath }, BASE_YEAR);

  assert.equal(items.some((item) => item.name.includes("幼稚園")), false);
  const elementary = items.find((item) => item.name.includes("小学校"));
  assert.equal(elementary.startYear, BASE_YEAR);
  assert.equal(elementary.endYear, BASE_YEAR - 8 + 11);
  assert.equal(items.length, 4);
});

test("大学なしは4行になり、私立理系は年額160万円になる", () => {
  const noUniversity = createEducationItems({
    birthYear: 2030,
    path: { ...allPublicPath, university: "none" }
  }, BASE_YEAR);
  assert.equal(noUniversity.length, 4);
  assert.equal(noUniversity.some((item) => item.name.includes("大学")), false);

  const science = createEducationItems({
    birthYear: 2030,
    path: { ...allPublicPath, university: "privateScience" }
  }, BASE_YEAR);
  assert.equal(science.find((item) => item.name.includes("大学")).annualAmount, 160);
  assert.equal(science.find((item) => item.name.includes("大学")).name, "教育費 大学(私立理系)");
});

test("子ラベル付きでも名称は上限40文字以内でnormalizeRecurringItemで値が変わらない", () => {
  const items = createEducationItems({ birthYear: 2030, path: allPublicPath, childLabel: "第1子" }, BASE_YEAR);

  for (const item of items) {
    assert.equal(item.name.startsWith("第1子 教育費"), true);
    assert.equal(item.name.length <= PLAN_LIMITS.recurringItemNameMaxLength, true);
    assert.deepEqual(normalizeRecurringItem(item, item.id, new Set(), BASE_YEAR), item);
  }
});

test("妥当範囲外や非数値の誕生年は空配列を返す", () => {
  assert.deepEqual(createEducationItems({ birthYear: BASE_YEAR - 31, path: allPublicPath }, BASE_YEAR), []);
  assert.deepEqual(createEducationItems({ birthYear: BASE_YEAR + 21, path: allPublicPath }, BASE_YEAR), []);
  assert.deepEqual(createEducationItems({ birthYear: "invalid", path: allPublicPath }, BASE_YEAR), []);
  assert.deepEqual(createEducationItems({}, BASE_YEAR), []);
});

test("制度値データは出典・URL・取得日を持ち凍結されている", () => {
  assert.equal(EDUCATION_COST_DATA.retrievedAt, "2026-07-08");
  for (const stage of Object.values(EDUCATION_COST_DATA.stages)) {
    assert.equal(typeof stage.source, "string");
    assert.equal(stage.sourceUrl.startsWith("https://"), true);
    assert.equal(typeof stage.note, "string");
  }
  assert.equal(Object.isFrozen(EDUCATION_COST_DATA.stages.elementary.annualAmounts), true);
  assert.equal(EDUCATION_PATH_PRESETS.length, 4);
  assert.equal(Object.isFrozen(EDUCATION_PATH_PRESETS[0].path), true);
});
