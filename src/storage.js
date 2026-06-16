import { DEFAULT_PLAN, createSaveData, normalizePlan, normalizeSaveData, updateScenarioPlan } from "./domain.js";

export const STORAGE_KEY = "lifeplan-local-v1";
export const LEGACY_STORAGE_KEY = "lifeplan-mvp-v1";
export const STORAGE_MAX_BYTES = 100000;

const statusMessages = {
  empty: "初期データで開始しました",
  loaded: "保存データを読み込みました",
  migrated: "旧保存データを新形式へ移行しました",
  corrupted: "破損した保存データを初期化しました",
  tooLarge: "保存データが上限を超えたため初期化しました",
  unsupported: "未対応の保存データ形式のため初期状態で表示しています",
  saveFailed: "保存できませんでした",
  saved: "保存しました"
};

function byteLength(value) {
  return new TextEncoder().encode(value).length;
}

function defaultData() {
  return createSaveData({ scenarios: [{ id: "scenario-default", name: "基本プラン", plan: DEFAULT_PLAN }] });
}

function result(status, data = defaultData(), details = {}) {
  return { status, message: statusMessages[status] || statusMessages.empty, data, ...details };
}

function serializeData(data) {
  const normalized = normalizeSaveData(data);
  const serialized = JSON.stringify(normalized);
  if (byteLength(serialized) > STORAGE_MAX_BYTES) {
    const error = new Error("Stored data exceeds size limit");
    error.code = "tooLarge";
    throw error;
  }
  return { normalized, serialized };
}

function removeNewData(storage) {
  storage.removeItem(STORAGE_KEY);
}

function loadNewData(storage, saved) {
  if (byteLength(saved) > STORAGE_MAX_BYTES) {
    removeNewData(storage);
    return result("tooLarge");
  }
  try {
    return result("loaded", normalizeSaveData(JSON.parse(saved)));
  } catch (error) {
    if (/Unsupported schemaVersion|Unsupported currencyUnit/.test(error.message)) {
      return result("unsupported", defaultData(), { error });
    }
    removeNewData(storage);
    return result("corrupted", defaultData(), { error });
  }
}

function migrateLegacyPlan(storage, saved) {
  if (byteLength(saved) > STORAGE_MAX_BYTES) {
    storage.removeItem(LEGACY_STORAGE_KEY);
    return result("tooLarge");
  }
  try {
    const plan = normalizePlan(JSON.parse(saved) || DEFAULT_PLAN);
    const data = createSaveData({
      scenarios: [{ id: "scenario-default", name: "基本プラン", plan }]
    });
    const { normalized, serialized } = serializeData(data);
    storage.setItem(STORAGE_KEY, serialized);
    storage.removeItem(LEGACY_STORAGE_KEY);
    return result("migrated", normalized);
  } catch (error) {
    storage.removeItem(LEGACY_STORAGE_KEY);
    return result("corrupted", defaultData(), { error });
  }
}

export function loadStoredData(storage) {
  const saved = storage.getItem(STORAGE_KEY);
  if (saved) return loadNewData(storage, saved);

  const legacy = storage.getItem(LEGACY_STORAGE_KEY);
  if (legacy) return migrateLegacyPlan(storage, legacy);

  return result("empty");
}

export function saveStoredData(storage, data) {
  try {
    const { normalized, serialized } = serializeData(data);
    storage.setItem(STORAGE_KEY, serialized);
    return { saved: true, status: "saved", message: statusMessages.saved, data: normalized };
  } catch (error) {
    return {
      saved: false,
      status: error.code === "tooLarge" ? "tooLarge" : "saveFailed",
      message: error.code === "tooLarge" ? "保存上限を超えたため未保存です" : "ブラウザへ保存できませんでした",
      data,
      error
    };
  }
}

export function deleteStoredData(storage) {
  storage.removeItem(STORAGE_KEY);
  storage.removeItem(LEGACY_STORAGE_KEY);
  return result("empty");
}

export function loadStoredPlan(storage) {
  const loaded = loadStoredData(storage);
  return loaded.data.scenarios[0]?.plan || normalizePlan(DEFAULT_PLAN);
}

export function saveStoredPlan(storage, plan) {
  const loaded = loadStoredData(storage);
  const scenario = loaded.data.scenarios[0];
  const data = updateScenarioPlan(loaded.data, scenario.id, plan);
  const saved = saveStoredData(storage, data);
  return { saved: saved.saved, plan: saved.data.scenarios[0].plan };
}
