import { DEFAULT_PLAN, normalizePlan } from "./domain.js";

export const STORAGE_KEY = "lifeplan-mvp-v1";
export const STORAGE_MAX_BYTES = 20000;

export function loadStoredPlan(storage) {
  const saved = storage.getItem(STORAGE_KEY);
  if (!saved) return normalizePlan(DEFAULT_PLAN);
  if (saved.length > STORAGE_MAX_BYTES) {
    storage.removeItem(STORAGE_KEY);
    return normalizePlan(DEFAULT_PLAN);
  }
  try {
    return normalizePlan(JSON.parse(saved) || DEFAULT_PLAN);
  } catch {
    storage.removeItem(STORAGE_KEY);
    return normalizePlan(DEFAULT_PLAN);
  }
}

export function saveStoredPlan(storage, plan) {
  const normalized = normalizePlan(plan);
  const serialized = JSON.stringify(normalized);
  if (serialized.length > STORAGE_MAX_BYTES) {
    storage.removeItem(STORAGE_KEY);
    return { saved: false, plan: normalized };
  }
  storage.setItem(STORAGE_KEY, serialized);
  return { saved: true, plan: normalized };
}
