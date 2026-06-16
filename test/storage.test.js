import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_PLAN } from "../src/domain.js";
import { loadStoredPlan, saveStoredPlan, STORAGE_KEY, STORAGE_MAX_BYTES } from "../src/storage.js";

function createMemoryStorage(entries = {}) {
  const data = new Map(Object.entries(entries));
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    removeItem(key) {
      data.delete(key);
    },
    setItem(key, value) {
      data.set(key, value);
    }
  };
}

test("破損した保存データは削除して初期値へ戻す", () => {
  const storage = createMemoryStorage({ [STORAGE_KEY]: "{broken-json" });
  const plan = loadStoredPlan(storage);

  assert.equal(plan.initialAssets, DEFAULT_PLAN.initialAssets);
  assert.equal(storage.getItem(STORAGE_KEY), null);
});

test("保存データのサイズ上限を超えた場合は削除して初期値へ戻す", () => {
  const storage = createMemoryStorage({ [STORAGE_KEY]: "x".repeat(STORAGE_MAX_BYTES + 1) });
  const plan = loadStoredPlan(storage);

  assert.equal(plan.annualIncome, DEFAULT_PLAN.annualIncome);
  assert.equal(storage.getItem(STORAGE_KEY), null);
});

test("保存時に正規化し、上限内のデータだけ永続化する", () => {
  const storage = createMemoryStorage();
  const result = saveStoredPlan(storage, { initialAssets: "1e308", years: 100, events: [] });
  const saved = JSON.parse(storage.getItem(STORAGE_KEY));

  assert.equal(result.saved, true);
  assert.equal(saved.initialAssets, 100000);
  assert.equal(saved.years, 50);
});
