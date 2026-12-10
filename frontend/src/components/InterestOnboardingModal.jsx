import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { Sparkles, Check, X, ArrowRight, Loader2, Users } from "lucide-react";
import { APP_CONFIG } from "../config";
import { getAuthAndViewerHeaders } from "../utils/viewer";
import { showToast } from "../utils/toast";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import useModalHistory from "../hooks/useModalHistory";
import { trackEvent } from "../utils/behaviorTracker";

const INTEREST_OPTIONS = [
  { id: "knacks", label: "Knacks", desc: "Short viral moments" },
  { id: "baddies", label: "Baddies", desc: "Style & lifestyle" },
  { id: "hotties", label: "Hotties", desc: "Models & glamour" },
  { id: "amateurs", label: "Amateurs", desc: "Real & candid clips" },
  { id: "college", label: "College", desc: "Campus energy" },
  { id: "premium", label: "VIP Exclusives", desc: "Long-form creator drops" },
  { id: "community", label: "Community", desc: "Web creator uploads" }
];

export default function InterestOnboardingModal({
  isOpen,
  isExiting = false,
  onClose,
  user = null,
  onSaved = null,
  zIndex = 1000320
}) {
  const handleSafeClose = useModalHistory(Boolean(isOpen && !isExiting), onClose, "interestOnboarding");
  const [step, setStep] = useState(1);
  const [selectedCats, setSelectedCats] = useState(() =>
    Array.isArray(user?.settings?.preferred_categories)
      ? user.settings.preferred_categories
      : ["knacks", "baddies"]
  );
  const [suggestedCreators, setSuggestedCreators] = useState([]);
  const [loadingCreators, setLoadingCreators] = useState(false);
  const [followedSet, setFollowedSet] = useState(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    if (Array.isArray(user?.settings?.preferred_categories) && user.settings.preferred_categories.length > 0) {
      setSelectedCats(user.settings.preferred_categories);
    }
  }, [isOpen, user?.settings?.preferred_categories]);

  const toggleCategory = (catId) => {
    setSelectedCats((prev) =>
      prev.includes(catId) ? prev.filter((c) => c !== catId) : [...prev, catId]
    );
  };

  const loadMatchingCreators = async () => {
    setLoadingCreators(true);
    try {
      const catQuery = selectedCats.join(",");
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/creator/featured/list?limit=8&exclude_following=1&categories=${encodeURIComponent(catQuery)}`,
        { headers: getAuthAndViewerHeaders() }
      );
      if (res.ok) {
        const data = await res.json();
        setSuggestedCreators(data.creators || []);
      }
    } catch { /* ignore */ } finally {
      setLoadingCreators(false);
    }
  };

  const handleNextStep = () => {
    if (selectedCats.length === 0) {
      showToast("Pick at least 1 category to personalize your feed", "info");
      return;
    }
    setStep(2);
    loadMatchingCreators();
  };

  const handleFollowToggle = async (creator) => {
    const uname = creator?.username;
    if (!uname) return;
    const token = localStorage.getItem("token");
    if (!token) return;

    const already = followedSet.has(uname);
    setFollowedSet((prev) => {
      const next = new Set(prev);
      if (already) next.delete(uname);
      else next.add(uname);
      return next;
    });

    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(uname)}/follow`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        setFollowedSet((prev) => {
          const next = new Set(prev);
          if (already) next.add(uname);
          else next.delete(uname);
          return next;
        });
      }
    } catch { /* ignore */ }
  };

  const persistPreferences = async (skipped = false) => {
    setSaving(true);
    const catsToSave = skipped && selectedCats.length === 0 ? ["knacks", "baddies"] : selectedCats;
    try {
      const token = localStorage.getItem("token");
      if (token) {
        const res = await fetch(`${APP_CONFIG.apiUrl}/api/personalization/preferences`, {
          method: "POST",
          headers: getAuthAndViewerHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            preferred_categories: catsToSave,
            onboarding_completed: true
          })
        });
        if (res.ok) {
          const data = await res.json();
          if (onSaved && data?.settings) {
            onSaved(data.settings);
          }
        }
      }
      window.dispatchEvent(new CustomEvent("personalizationUpdated", { detail: { preferred_categories: catsToSave } }));
      trackEvent("onboarding_complete", {
        target_type: "preferences",
        target_id: skipped ? "skipped" : catsToSave.join(","),
        metadata: { categories: catsToSave, skipped, followed_count: followedSet.size }
      });
      if (!skipped) {
        showToast("Your For You feed is now personalized", "success");
      }
    } catch {
      if (!skipped) showToast("Could not save preferences", "error");
    } finally {
      setSaving(false);
      handleSafeClose();
    }
  };

  if (!isOpen && !isExiting) return null;

  return createPortal(
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex,
        backgroundColor: "rgba(0, 0, 0, 0.34)",
        backdropFilter: "none",
        WebkitBackdropFilter: "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        boxSizing: "border-box",
        pointerEvents: isExiting ? "none" : "auto",
        animation: isExiting
          ? "nhmBackdropOut 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
          : "nhmBackdropIn 180ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) persistPreferences(true);
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: "460px",
          maxHeight: "88dvh",
          overflowY: "auto",
          backgroundColor: "#18181b",
          border: "1px solid rgba(255, 255, 255, 0.08)",
          borderRadius: "22px",
          padding: "22px 20px 20px 20px",
          boxShadow: "0 12px 34px rgba(0, 0, 0, 0.34)",
          color: "#f4f4f5",
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          gap: "16px",
          animation: isExiting
            ? "nhmCardOut 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
            : "nhmCardIn 210ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
        }}
      >
        {/* Header */}
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div
              style={{
                width: "36px",
                height: "36px",
                borderRadius: "12px",
                backgroundColor: "rgba(225, 29, 72, 0.14)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0
              }}
            >
              <Sparkles size={18} color="#f43f5e" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: "18px", fontWeight: "800", color: "#f4f4f5" }}>
                {step === 1 ? "Personalize your feed" : "Creators matching your vibe"}
              </h2>
              <p style={{ margin: "2px 0 0 0", fontSize: "12.5px", color: "#a1a1aa" }}>
                {step === 1
                  ? "Pick what you want to see more of on For You & Home."
                  : "Follow a few favorites to fill your Following tab."}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => persistPreferences(true)}
            aria-label="Skip"
            style={{
              background: "#27272a",
              border: "none",
              width: "32px",
              height: "32px",
              borderRadius: "50%",
              color: "#a1a1aa",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              flexShrink: 0
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Step 1: Category Selection */}
        {step === 1 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "10px" }}>
            {INTEREST_OPTIONS.map((opt) => {
              const active = selectedCats.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => toggleCategory(opt.id)}
                  style={{
                    textAlign: "left",
                    padding: "12px 14px",
                    borderRadius: "14px",
                    border: active
                      ? "1.5px solid #e4e4e7"
                      : "1px solid rgba(255, 255, 255, 0.08)",
                    backgroundColor: active ? "#e4e4e7" : "#27272a",
                    color: active ? "#09090b" : "#f4f4f5",
                    cursor: "pointer",
                    display: "flex",
                    flexDirection: "column",
                    gap: "3px",
                    transition: "all 0.15s ease"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                    <span style={{ fontSize: "14px", fontWeight: "700" }}>{opt.label}</span>
                    {active && <Check size={15} strokeWidth={2.8} />}
                  </div>
                  <span style={{ fontSize: "11.5px", opacity: active ? 0.72 : 0.65 }}>
                    {opt.desc}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Step 2: Matching Creators */}
        {step === 2 && (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {loadingCreators ? (
              <div style={{ padding: "32px 0", display: "flex", justifyContent: "center", color: "#a1a1aa" }}>
                <Loader2 className="animate-spin" size={24} />
              </div>
            ) : suggestedCreators.length === 0 ? (
              <div style={{ padding: "24px", textAlign: "center", color: "#a1a1aa", background: "#27272a", borderRadius: "14px" }}>
                <Users size={24} style={{ marginBottom: "8px", opacity: 0.7 }} />
                <div style={{ fontSize: "13px" }}>You're all set! Ready to explore your feed.</div>
              </div>
            ) : (
              suggestedCreators.map((c) => {
                const isFollowed = followedSet.has(c.username) || Boolean(c.is_following);
                return (
                  <div
                    key={c.username}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "12px",
                      padding: "10px 12px",
                      borderRadius: "14px",
                      backgroundColor: "#27272a"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                      <img
                        src={resolveAvatar(c.avatar_url, c.display_name || c.username, c.id || c.username)}
                        onError={(e) => handleAvatarError(e, c.display_name || c.username, c.id || c.username)}
                        alt={c.username}
                        style={{ width: "42px", height: "42px", borderRadius: "50%", objectFit: "cover", flexShrink: 0 }}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                          <span style={{ fontSize: "13.5px", fontWeight: "700", color: "#f4f4f5", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {c.display_name || c.username}
                          </span>
                          {c.is_verified && <TwitterVerifiedBadge size={13} />}
                        </div>
                        <div style={{ fontSize: "12px", color: "#a1a1aa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          @{c.username} · {c.creator_category || "Creator"}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleFollowToggle(c)}
                      style={{
                        border: isFollowed ? "1px solid rgba(255, 255, 255, 0.14)" : "none",
                        backgroundColor: isFollowed ? "rgba(255, 255, 255, 0.08)" : "#e4e4e7",
                        color: isFollowed ? "#a1a1aa" : "#09090b",
                        borderRadius: "9999px",
                        padding: "7px 14px",
                        fontSize: "12.5px",
                        fontWeight: "700",
                        cursor: "pointer",
                        flexShrink: 0
                      }}
                    >
                      {isFollowed ? "Following" : "Follow"}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Footer Actions */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", marginTop: "4px" }}>
          {step === 1 ? (
            <>
              <button
                type="button"
                onClick={() => persistPreferences(true)}
                style={{
                  background: "#27272a",
                  color: "#d4d4d8",
                  border: "none",
                  borderRadius: "9999px",
                  padding: "11px 18px",
                  fontSize: "13.5px",
                  fontWeight: "600",
                  cursor: "pointer"
                }}
              >
                Skip for now
              </button>
              <button
                type="button"
                onClick={handleNextStep}
                style={{
                  flex: 1,
                  background: "#e4e4e7",
                  color: "#09090b",
                  border: "none",
                  borderRadius: "9999px",
                  padding: "11px 18px",
                  fontSize: "13.5px",
                  fontWeight: "800",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px"
                }}
              >
                <span>Continue</span>
                <ArrowRight size={15} />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setStep(1)}
                style={{
                  background: "#27272a",
                  color: "#d4d4d8",
                  border: "none",
                  borderRadius: "9999px",
                  padding: "11px 18px",
                  fontSize: "13.5px",
                  fontWeight: "600",
                  cursor: "pointer"
                }}
              >
                Back
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => persistPreferences(false)}
                style={{
                  flex: 1,
                  background: "#e4e4e7",
                  color: "#09090b",
                  border: "none",
                  borderRadius: "9999px",
                  padding: "11px 18px",
                  fontSize: "13.5px",
                  fontWeight: "800",
                  cursor: saving ? "default" : "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px"
                }}
              >
                {saving ? <Loader2 className="animate-spin" size={16} /> : <span>Start Watching</span>}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
