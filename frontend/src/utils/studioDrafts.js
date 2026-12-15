/* =======================================================
   Frontend Utility: Media Studio IndexedDB Drafts Vault
   File: frontend/src/utils/studioDrafts.js
======================================================= */

const DB_NAME = "nhm_studio_drafts_v1";
const DB_VERSION = 1;
const STORE_NAME = "drafts";
const MAX_DRAFTS_PER_KIND = 12;

function openDraftsDb() {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      return reject(new Error("Draft storage is unavailable in this browser."));
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("kind_updated", ["kind", "updatedAt"], { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Could not open drafts database."));
  });
}

/**
 * Saves or updates a composer draft (including the actual File/Blob + studioState).
 */
export async function saveStudioDraft({
  id = null,
  kind = "post", // "post" | "story" | "admin"
  file,
  mediaType = "video",
  studioState = null,
  caption = "",
  soundTitle = "",
  extraMeta = {},
  thumbBlob = null
}) {
  if (!file) {
    throw new Error("Select a photo or video before saving a draft.");
  }

  const db = await openDraftsDb();
  const draftId = id || `draft_${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const now = Date.now();

  const record = {
    id: draftId,
    kind,
    updatedAt: now,
    mediaType,
    fileName: file.name || (mediaType === "image" ? "photo.jpg" : "video.mp4"),
    fileType: file.type || (mediaType === "image" ? "image/jpeg" : "video/mp4"),
    fileSize: file.size || 0,
    fileBlob: file,
    thumbBlob: thumbBlob || null,
    studioState: studioState || null,
    caption: String(caption || ""),
    soundTitle: String(soundTitle || ""),
    extraMeta: extraMeta || {}
  };

  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Failed saving draft."));
  });

  // Prune oldest drafts beyond MAX_DRAFTS_PER_KIND
  try {
    const all = await listStudioDrafts(kind, { includeBlobs: false });
    if (all.length > MAX_DRAFTS_PER_KIND) {
      const toRemove = all.slice(MAX_DRAFTS_PER_KIND);
      await Promise.all(toRemove.map((d) => deleteStudioDraft(d.id)));
    }
  } catch (_) {}

  db.close();
  return draftId;
}

/**
 * Lists saved drafts for a given composer kind ("post" | "story" | "admin"), newest first.
 */
export async function listStudioDrafts(kind = "post", { includeBlobs = false } = {}) {
  try {
    const db = await openDraftsDb();
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
    db.close();

    return rows
      .filter((r) => !kind || r.kind === kind)
      .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        updatedAt: r.updatedAt,
        mediaType: r.mediaType,
        fileName: r.fileName,
        fileType: r.fileType,
        fileSize: r.fileSize,
        caption: r.caption || "",
        soundTitle: r.soundTitle || "",
        extraMeta: r.extraMeta || {},
        thumbBlob: r.thumbBlob || null,
        ...(includeBlobs ? { fileBlob: r.fileBlob, studioState: r.studioState } : {})
      }));
  } catch (err) {
    console.warn("[STUDIO DRAFTS] list failed:", err?.message || err);
    return [];
  }
}

/**
 * Loads a complete draft record including reconstructing a File object for seamless resume.
 */
export async function getStudioDraft(id) {
  if (!id) return null;
  const db = await openDraftsDb();
  const row = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  if (!row || !row.fileBlob) return null;

  let restoredFile = row.fileBlob;
  if (!(restoredFile instanceof File)) {
    try {
      restoredFile = new File([row.fileBlob], row.fileName || "media.mp4", {
        type: row.fileType || row.fileBlob.type || "video/mp4",
        lastModified: row.updatedAt || Date.now()
      });
    } catch (_) {}
  }

  return {
    ...row,
    file: restoredFile
  };
}

/**
 * Deletes a draft from IndexedDB.
 */
export async function deleteStudioDraft(id) {
  if (!id) return;
  try {
    const db = await openDraftsDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    console.warn("[STUDIO DRAFTS] delete failed:", err?.message || err);
  }
}
