/** Kitchens kept on this device, newest first. */
export interface SavedDesign {
  name: string;
  query: string;
  finish: string;
  at: number;
}

const SAVED_KEY = "compose-saved-v1";

const SAVED_EVENT = "compose-saved-change";
let savedMemory = "[]";

export function getSavedSnapshot(): string {
  try {
    return window.localStorage.getItem(SAVED_KEY) ?? savedMemory;
  } catch {
    return savedMemory;
  }
}

export function subscribeSaved(cb: () => void): () => void {
  window.addEventListener("storage", cb);
  window.addEventListener(SAVED_EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(SAVED_EVENT, cb);
  };
}

export function parseSaved(raw: string): SavedDesign[] {
  try {
    const list = JSON.parse(raw) as SavedDesign[];
    return Array.isArray(list) ? list.filter((d) => d && typeof d.query === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}

export function writeSaved(list: SavedDesign[]) {
  savedMemory = JSON.stringify(list);
  try {
    window.localStorage.setItem(SAVED_KEY, savedMemory);
  } catch {
    // private mode or storage full: kept for this visit only; the share link still works
  }
  window.dispatchEvent(new Event(SAVED_EVENT));
}

