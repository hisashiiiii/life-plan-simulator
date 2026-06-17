import { DEFAULT_PLAN, createSaveData, normalizePlan, normalizeSaveData, updateScenarioPlan } from "./domain.js";

export const STORAGE_KEY = "lifeplan-local-v1";
export const LEGACY_STORAGE_KEY = "lifeplan-mvp-v1";
export const STORAGE_MAX_BYTES = 100000;
export const IDB_DATABASE_NAME = "lifeplan-simulator";
export const IDB_DATABASE_VERSION = 1;
export const IDB_STORE_NAME = "save-data";

const statusMessages = {
  empty: "初期データで開始しました",
  loaded: "保存データを読み込みました",
  migrated: "旧保存データを新形式へ移行しました",
  corrupted: "破損した保存データを初期化しました",
  tooLarge: "保存データが上限を超えたため初期化しました",
  unsupported: "未対応の保存データ形式のため初期状態で表示しています",
  saveFailed: "保存できませんでした",
  importFailed: "インポートできませんでした",
  exported: "JSONをエクスポートしました",
  imported: "JSONをインポートしました",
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

export function exportSaveData(data) {
  return JSON.stringify(normalizeSaveData(data), null, 2);
}

export function importSaveData(text) {
  try {
    const parsed = JSON.parse(text);
    return result("imported", normalizeSaveData(parsed));
  } catch (error) {
    return result("importFailed", defaultData(), { error });
  }
}

function removeNewData(storage) {
  storage.removeItem(STORAGE_KEY);
}

function loadSerializedData(saved, removeData) {
  if (byteLength(saved) > STORAGE_MAX_BYTES) {
    removeData();
    return result("tooLarge");
  }
  try {
    return result("loaded", normalizeSaveData(JSON.parse(saved)));
  } catch (error) {
    if (/Unsupported schemaVersion|Unsupported currencyUnit/.test(error.message)) {
      return result("unsupported", defaultData(), { error });
    }
    removeData();
    return result("corrupted", defaultData(), { error });
  }
}

function loadNewData(storage, saved) {
  return loadSerializedData(saved, () => removeNewData(storage));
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

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result), { once: true });
    request.addEventListener("error", () => reject(request.error), { once: true });
  });
}

export function createIndexedDbAdapter(indexedDB, options = {}) {
  if (!indexedDB) return null;
  const databaseName = options.databaseName || IDB_DATABASE_NAME;
  const storeName = options.storeName || IDB_STORE_NAME;
  const key = options.key || STORAGE_KEY;
  let openPromise;

  function openDatabase() {
    if (openPromise) return openPromise;
    openPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName, IDB_DATABASE_VERSION);
      request.addEventListener("upgradeneeded", () => {
        request.result.createObjectStore(storeName);
      }, { once: true });
      request.addEventListener("success", () => resolve(request.result), { once: true });
      request.addEventListener("error", () => reject(request.error), { once: true });
      request.addEventListener("blocked", () => reject(new Error("IndexedDB upgrade blocked")), { once: true });
    });
    return openPromise;
  }

  async function withStore(mode, callback) {
    const database = await openDatabase();
    const transaction = database.transaction(storeName, mode);
    const store = transaction.objectStore(storeName);
    const value = await callback(store);
    await new Promise((resolve, reject) => {
      transaction.addEventListener("complete", resolve, { once: true });
      transaction.addEventListener("abort", () => reject(transaction.error), { once: true });
      transaction.addEventListener("error", () => reject(transaction.error), { once: true });
    });
    return value;
  }

  return {
    type: "indexeddb",
    async load() {
      try {
        const saved = await withStore("readonly", (store) => requestToPromise(store.get(key)));
        if (!saved) return result("empty");
        return loadSerializedData(saved, () => {
          withStore("readwrite", (store) => requestToPromise(store.delete(key))).catch(() => {});
        });
      } catch (error) {
        return result("saveFailed", defaultData(), { error });
      }
    },
    async save(data) {
      try {
        const { normalized, serialized } = serializeData(data);
        await withStore("readwrite", (store) => requestToPromise(store.put(serialized, key)));
        return { saved: true, status: "saved", message: statusMessages.saved, data: normalized };
      } catch (error) {
        return {
          saved: false,
          status: error.code === "tooLarge" ? "tooLarge" : "saveFailed",
          message: error.code === "tooLarge" ? "保存上限を超えたため未保存です" : "ブラウザへ保存できませんでした。JSONエクスポートで退避できます。",
          data,
          error
        };
      }
    },
    async delete() {
      try {
        await withStore("readwrite", (store) => requestToPromise(store.delete(key)));
      } catch {
        // Deletion still clears the in-memory UI through the returned default data.
      }
      return result("empty");
    }
  };
}

export function createLocalStorageAdapter(storage) {
  return {
    type: "localStorage",
    load: async () => loadStoredData(storage),
    save: async (data) => saveStoredData(storage, data),
    delete: async () => deleteStoredData(storage)
  };
}

export async function createBrowserStorageAdapter({ indexedDB, localStorage } = globalThis) {
  const indexedDbAdapter = createIndexedDbAdapter(indexedDB);
  if (indexedDbAdapter) {
    const loaded = await indexedDbAdapter.load();
    if (loaded.status !== "saveFailed") {
      const legacy = loadStoredData(localStorage);
      if (loaded.status === "empty" && ["loaded", "migrated"].includes(legacy.status)) {
        await indexedDbAdapter.save(legacy.data);
        deleteStoredData(localStorage);
        return indexedDbAdapter;
      }
      return indexedDbAdapter;
    }
  }
  return createLocalStorageAdapter(localStorage);
}
