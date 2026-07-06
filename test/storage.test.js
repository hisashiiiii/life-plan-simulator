import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_PLAN, SCHEMA_VERSION, createSaveData } from "../src/domain.js";
import {
  LEGACY_STORAGE_KEY,
  STORAGE_KEY,
  STORAGE_MAX_BYTES,
  deleteStoredData,
  escapeCsvCell,
  exportCashflowCsv,
  exportEncryptedSaveData,
  exportSaveData,
  importEncryptedSaveData,
  importSaveData,
  createIndexedDbAdapter,
  createLocalStorageAdapter,
  loadStoredData,
  loadStoredPlan,
  saveStoredData,
  saveStoredPlan
} from "../src/storage.js";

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
  const loaded = loadStoredData(storage);

  assert.equal(loaded.status, "corrupted");
  assert.equal(loaded.data.scenarios[0].plan.initialAssets, DEFAULT_PLAN.initialAssets);
  assert.equal(storage.getItem(STORAGE_KEY), null);
});

test("保存データのサイズ上限を超えた場合は削除して初期値へ戻す", () => {
  const storage = createMemoryStorage({ [STORAGE_KEY]: "x".repeat(STORAGE_MAX_BYTES + 1) });
  const loaded = loadStoredData(storage);

  assert.equal(loaded.status, "tooLarge");
  assert.equal(loaded.data.scenarios[0].plan.annualIncome, DEFAULT_PLAN.annualIncome);
  assert.equal(storage.getItem(STORAGE_KEY), null);
});

test("新形式の保存時に正規化し、スキーマ情報を永続化する", () => {
  const storage = createMemoryStorage();
  const data = createSaveData({
    scenarios: [{ name: "強気プラン", plan: { initialAssets: "1e308", years: 100, events: [] } }]
  });
  const result = saveStoredData(storage, data);
  const saved = JSON.parse(storage.getItem(STORAGE_KEY));

  assert.equal(result.saved, true);
  assert.equal(saved.schemaVersion, SCHEMA_VERSION);
  assert.equal(saved.currencyUnit, "JPY_10000");
  assert.equal(saved.scenarios[0].name, "強気プラン");
  assert.equal(saved.scenarios[0].plan.initialAssets, 100000);
  assert.equal(saved.scenarios[0].plan.years, 50);
});

test("旧形式のlifeplan-mvp-v1を一度だけ新形式へ移行する", () => {
  const legacyPlan = { ...DEFAULT_PLAN, annualIncome: 900, events: [] };
  const storage = createMemoryStorage({ [LEGACY_STORAGE_KEY]: JSON.stringify(legacyPlan) });
  const loaded = loadStoredData(storage);
  const saved = JSON.parse(storage.getItem(STORAGE_KEY));

  assert.equal(loaded.status, "migrated");
  assert.equal(loaded.data.scenarios[0].plan.annualIncome, 900);
  assert.equal(saved.schemaVersion, SCHEMA_VERSION);
  assert.equal(saved.scenarios[0].plan.annualIncome, 900);
  assert.equal(storage.getItem(LEGACY_STORAGE_KEY), null);
});

test("未知のschemaVersionは保存内容を壊さず初期表示と明確な状態を返す", () => {
  const unknown = JSON.stringify({ schemaVersion: 999, scenarios: [] });
  const storage = createMemoryStorage({ [STORAGE_KEY]: unknown });
  const loaded = loadStoredData(storage);

  assert.equal(loaded.status, "unsupported");
  assert.equal(loaded.data.scenarios[0].plan.initialAssets, DEFAULT_PLAN.initialAssets);
  assert.equal(storage.getItem(STORAGE_KEY), unknown);
});

test("全削除は新旧キーを消して初期データを返す", () => {
  const storage = createMemoryStorage({
    [STORAGE_KEY]: JSON.stringify(createSaveData()),
    [LEGACY_STORAGE_KEY]: JSON.stringify(DEFAULT_PLAN)
  });
  const deleted = deleteStoredData(storage);

  assert.equal(deleted.data.scenarios[0].name, "基本プラン");
  assert.equal(storage.getItem(STORAGE_KEY), null);
  assert.equal(storage.getItem(LEGACY_STORAGE_KEY), null);
});

test("旧API互換のloadStoredPlanとsaveStoredPlanも新形式を使う", () => {
  const storage = createMemoryStorage();
  const result = saveStoredPlan(storage, { annualIncome: 880, events: [] });
  const plan = loadStoredPlan(storage);
  const saved = JSON.parse(storage.getItem(STORAGE_KEY));

  assert.equal(result.saved, true);
  assert.equal(plan.annualIncome, 880);
  assert.equal(saved.scenarios[0].plan.annualIncome, 880);
});

test("JSONエクスポートとインポートは保存契約を正規化して検証する", () => {
  const exported = exportSaveData(createSaveData({
    scenarios: [
      { id: "dup", name: "A", plan: { events: [{ id: "same", year: 2026, name: "A", amount: 1 }, { id: "same", year: 2027, name: "B", amount: 2 }] } },
      { id: "dup", name: "B", plan: { annualIncome: "1e308", events: [] } }
    ]
  }));
  const imported = importSaveData(exported);

  assert.equal(imported.status, "imported");
  assert.deepEqual(imported.data.scenarios.map((scenario) => scenario.id), ["dup", "dup-2"]);
  assert.deepEqual(imported.data.scenarios[0].plan.events.map((event) => event.id), ["same", "same-2"]);
  assert.equal(imported.data.scenarios[1].plan.annualIncome, 100000);
});

test("JSONインポートは破損JSONや未知スキーマを拒否する", () => {
  assert.equal(importSaveData("{broken").status, "importFailed");
  assert.equal(importSaveData(JSON.stringify({ schemaVersion: 999, currencyUnit: "JPY_10000" })).status, "importFailed");
});

test("localStorageアダプターは同じ保存契約で読み書きと削除を扱う", async () => {
  const storage = createMemoryStorage();
  const adapter = createLocalStorageAdapter(storage);
  const saved = await adapter.save(createSaveData({ scenarios: [{ plan: { annualIncome: 910, events: [] } }] }));
  const loaded = await adapter.load();
  const deleted = await adapter.delete();

  assert.equal(adapter.type, "localStorage");
  assert.equal(saved.saved, true);
  assert.equal(loaded.data.scenarios[0].plan.annualIncome, 910);
  assert.equal(deleted.status, "empty");
  assert.equal(storage.getItem(STORAGE_KEY), null);
});

test("IndexedDBアダプターはindexedDBがない環境では無効化できる", () => {
  assert.equal(createIndexedDbAdapter(null), null);
});

test("CSVエクスポートは表計算ソフトの数式注入をエスケープする", () => {
  assert.equal(escapeCsvCell("=1+1"), "\"'=1+1\"");
  assert.equal(escapeCsvCell("+SUM(A1:A2)"), "\"'+SUM(A1:A2)\"");
  assert.equal(escapeCsvCell("-cmd"), "\"'-cmd\"");
  assert.equal(escapeCsvCell("@cmd"), "\"'@cmd\"");
  assert.equal(escapeCsvCell("normal"), "\"normal\"");

  const csv = exportCashflowCsv([{ year: "=2026", income: 1, expenses: 2, eventAmount: 3, liabilityPayment: 4, investmentGain: 5, netCashflow: 6, closingAssets: 7, closingDebt: 8, netWorth: 9 }]);
  assert.match(csv, /"'=2026"/);
});

test("CSVエクスポートは負の数値セルをテキスト化せず数値として出力する", () => {
  assert.equal(escapeCsvCell(-150), "\"-150\"");
  assert.equal(escapeCsvCell(720), "\"720\"");
  assert.equal(escapeCsvCell("-150"), "\"-150\"");
  assert.equal(escapeCsvCell("720"), "\"720\"");

  const csv = exportCashflowCsv([{ year: 2026, income: 500, expenses: 300, eventAmount: -150, liabilityPayment: 0, investmentGain: -20, netCashflow: -150, closingAssets: 1000, closingDebt: 0, netWorth: 1000 }]);
  assert.match(csv, /"-150"/);
  assert.doesNotMatch(csv, /"'-150"/);
});

test("暗号化JSONバックアップは正しいパスフレーズで復元できる", async () => {
  const data = createSaveData({ scenarios: [{ name: "暗号化", plan: { annualIncome: 990, events: [] } }] });
  const encrypted = await exportEncryptedSaveData(data, "passphrase");
  const restored = await importEncryptedSaveData(encrypted, "passphrase");

  assert.match(encrypted, /lifeplan-encrypted-v1/);
  assert.equal(restored.status, "decrypted");
  assert.equal(restored.data.scenarios[0].name, "暗号化");
  assert.equal(restored.data.scenarios[0].plan.annualIncome, 990);
});

test("暗号化JSONバックアップは誤パスフレーズと改ざんを拒否する", async () => {
  const encrypted = await exportEncryptedSaveData(createSaveData(), "passphrase");
  const wrong = await importEncryptedSaveData(encrypted, "wrong-passphrase");
  const tamperedPayload = JSON.parse(encrypted);
  tamperedPayload.data = `${tamperedPayload.data.at(0) === "A" ? "B" : "A"}${tamperedPayload.data.slice(1)}`;
  const tampered = await importEncryptedSaveData(JSON.stringify(tamperedPayload), "passphrase");

  assert.equal(wrong.status, "importFailed");
  assert.equal(tampered.status, "importFailed");
});

test("平文JSONの旧形式は従来のインポートで復元できる", () => {
  const plain = exportSaveData(createSaveData({ scenarios: [{ plan: { annualIncome: 777, events: [] } }] }));
  const imported = importSaveData(plain);

  assert.equal(imported.status, "imported");
  assert.equal(imported.data.scenarios[0].plan.annualIncome, 777);
});
