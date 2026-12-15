/* =======================================================
   Frontend Component: Saved Studio Drafts Picker Sheet
   File: frontend/src/components/StudioDraftsSheet.jsx
======================================================= */
import React, { useEffect, useState } from "react";
import { Bookmark, Trash2, Clock, Film, Image as ImageIcon, X } from "lucide-react";

function formatRelativeTime(ts) {
  const diffSec = Math.max(0, Math.floor((Date.now() - Number(ts || 0)) / 1000));
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export default function StudioDraftsSheet({
  drafts = [],
  onSelectDraft,
  onDeleteDraft,
  onClose,
  title = "Saved Drafts"
}) {
  const [thumbUrls, setThumbUrls] = useState({});

  useEffect(() => {
    const map = {};
    const created = [];
    for (const d of drafts) {
      if (d?.thumbBlob instanceof Blob) {
        const u = URL.createObjectURL(d.thumbBlob);
        map[d.id] = u;
        created.push(u);
      }
    }
    setThumbUrls(map);
    return () => {
      created.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [drafts]);

  return (
    <div
      style={{
        background: "#18181b",
        border: "1px solid #27272a",
        borderRadius: "14px",
        padding: "12px",
        display: "flex",
        flexDirection: "column",
        gap: "10px"
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "13px", fontWeight: 700, color: "#fafafa" }}>
          <Bookmark size={14} color="#f43f5e" />
          <span>{title} ({drafts.length})</span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            style={{
              width: "28px",
              height: "28px",
              borderRadius: "8px",
              border: "1px solid #27272a",
              background: "#09090b",
              color: "#a1a1aa",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer"
            }}
            aria-label="Close drafts"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {drafts.length === 0 ? (
        <div style={{ fontSize: "12px", color: "#71717a", textAlign: "center", padding: "14px 8px" }}>
          No saved drafts yet. Edit a clip or photo and tap <strong>Save → Save to Drafts</strong> to continue later.
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(145px, 1fr))", gap: "8px", maxHeight: "220px", overflowY: "auto" }}>
          {drafts.map((d) => (
            <div
              key={d.id}
              onClick={() => onSelectDraft?.(d.id)}
              style={{
                background: "#09090b",
                border: "1px solid #27272a",
                borderRadius: "11px",
                overflow: "hidden",
                cursor: "pointer",
                position: "relative",
                display: "flex",
                flexDirection: "column"
              }}
            >
              <div style={{ height: "86px", background: "#111114", position: "relative", overflow: "hidden" }}>
                {thumbUrls[d.id] ? (
                  <img
                    src={thumbUrls[d.id]}
                    alt={d.fileName || "Draft"}
                    style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                  />
                ) : (
                  <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "#52525b" }}>
                    {d.mediaType === "image" ? <ImageIcon size={22} /> : <Film size={22} />}
                  </div>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteDraft?.(d.id);
                  }}
                  style={{
                    position: "absolute",
                    top: "6px",
                    right: "6px",
                    width: "24px",
                    height: "24px",
                    borderRadius: "999px",
                    border: "none",
                    background: "rgba(9,9,11,0.78)",
                    color: "#fca5a5",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer"
                  }}
                  aria-label="Delete draft"
                >
                  <Trash2 size={12} />
                </button>
              </div>

              <div style={{ padding: "7px 8px", display: "flex", flexDirection: "column", gap: "3px" }}>
                <div style={{ fontSize: "11.5px", fontWeight: 600, color: "#f4f4f5", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {d.caption || d.fileName || "Untitled Draft"}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "4px", fontSize: "10.5px", color: "#71717a" }}>
                  <Clock size={10} />
                  <span>{formatRelativeTime(d.updatedAt)}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
