import React, { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { X, ArrowLeft, Check, Film, Loader2, Plus } from "lucide-react";
import { APP_CONFIG } from "../config";
import { showToast } from "../utils/toast";
import useModalHistory from "../hooks/useModalHistory";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { getNextOverlayZIndex } from "../utils/zIndex";
import StoryComposerModal from "./StoryComposerModal";
import { pickStoryMediaDirectly } from "../utils/directMediaPicker";

export default function StoryArchiveModal({
  isOpen,
  onClose,
  username,
  user = null,
  targetUserId = null,
  editingHighlight = null,
  onHighlightCreated,
  onHighlightUpdated,
  onPostStory
}) {
  const handleSafeClose = useModalHistory(isOpen, onClose, "storyArchive");
  const [modalZIndex, setModalZIndex] = useState(1000230);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 768 : false
  );
  const scrollAreaRef = useRef(null);
  useSmoothWheelScroll(scrollAreaRef, { enabled: Boolean(isOpen && isDesktop) });

  const [step, setStep] = useState(1); // 1 = select stories, 2 = title & cover
  const [stories, setStories] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [title, setTitle] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showInlineComposer, setShowInlineComposer] = useState(false);
  const [pendingStoryFile, setPendingStoryFile] = useState(null);

  const isEditMode = Boolean(editingHighlight?.id);

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth > 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const fetchArchive = useCallback(async () => {
    if (!username) {
      setLoading(false);
      return;
    }
    const token = localStorage.getItem("token");
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(username)}/stories/archive?include_active=1`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.ok) {
        const data = await res.json();
        setStories(data.archive || []);
      } else {
        setStories([]);
      }
    } catch (err) {
      console.warn("[FETCH ARCHIVE ERROR]", err);
      setStories([]);
    } finally {
      setLoading(false);
    }
  }, [username]);

  useEffect(() => {
    if (!isOpen || !username) return;
    setModalZIndex(getNextOverlayZIndex());
    setStep(1);
    setSelectedIds(
      editingHighlight?.story_ids && Array.isArray(editingHighlight.story_ids)
        ? editingHighlight.story_ids.map(Number)
        : []
    );
    setTitle(editingHighlight?.title || "");
    setCoverUrl(editingHighlight?.cover_url || "");
    setShowInlineComposer(false);
    fetchArchive();
  }, [isOpen, username, editingHighlight, fetchArchive]);

  useEffect(() => {
    if (scrollAreaRef.current) {
      scrollAreaRef.current.scrollTop = 0;
    }
  }, [step]);

  if (!isOpen) return null;

  const toggleSelectStory = (storyId) => {
    setSelectedIds((prev) =>
      prev.includes(storyId) ? prev.filter((id) => id !== storyId) : [...prev, storyId]
    );
  };

  const handleGoToStep2 = () => {
    if (selectedIds.length === 0) return;
    const firstSelected = stories.find((s) => s.id === selectedIds[0]);
    if (!coverUrl && firstSelected?.thumbnail_url) {
      setCoverUrl(firstSelected.thumbnail_url);
    }
    if (!title) {
      setTitle("Highlights");
    }
    setStep(2);
  };

  const handleSaveHighlight = async () => {
    if (selectedIds.length === 0 || saving) return;
    const token = localStorage.getItem("token");
    if (!token) return;

    setSaving(true);
    try {
      const endpoint = isEditMode
        ? `${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(username)}/highlights/${editingHighlight.id}`
        : `${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(username)}/highlights`;

      const res = await fetch(endpoint, {
        method: isEditMode ? "PATCH" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          title: title.trim() || "Highlights",
          cover_url: coverUrl || undefined,
          story_ids: selectedIds
        })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        showToast(isEditMode ? "Highlight updated!" : "Story Highlight created!", "success");
        if (isEditMode) {
          onHighlightUpdated?.(data.highlight);
        } else {
          onHighlightCreated?.(data.highlight);
        }
        window.dispatchEvent(
          new CustomEvent("highlightsUpdated", {
            detail: { action: isEditMode ? "updated" : "created", highlight: data.highlight, username }
          })
        );
        handleSafeClose();
      } else {
        showToast(data.error || "Failed to save highlight", "error");
      }
    } catch (err) {
      console.error("[SAVE HIGHLIGHT ERROR]", err);
      showToast("Network error saving highlight", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleTriggerStoryPost = () => {
    if (onPostStory) {
      handleSafeClose();
      onPostStory();
    } else {
      const opened = pickStoryMediaDirectly((file) => {
        setPendingStoryFile(file);
        setShowInlineComposer(true);
      });
      if (!opened) setShowInlineComposer(true);
    }
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return "";
    const d = new Date(dateStr);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  const selectedStoriesForCover = stories.filter((s) => selectedIds.includes(s.id));
  const isStep1Ready = selectedIds.length > 0;
  const isStep2Ready = Boolean(!saving && title.trim());

  return createPortal(
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: modalZIndex,
        backgroundColor: "rgba(0, 0, 0, 0.56)",
        display: "flex",
        alignItems: isDesktop ? "center" : "flex-end",
        justifyContent: "center",
        padding: isDesktop ? "18px" : "0",
        boxSizing: "border-box"
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) handleSafeClose();
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: isDesktop ? "490px" : "580px",
          height: isDesktop ? "min(86dvh, 700px)" : "88dvh",
          maxHeight: isDesktop ? "86dvh" : "92dvh",
          backgroundColor: "#0e0f13",
          border: isDesktop ? "1px solid rgba(255, 255, 255, 0.06)" : "none",
          borderTop: !isDesktop ? "1px solid rgba(255, 255, 255, 0.07)" : undefined,
          borderRadius: isDesktop ? "24px" : "24px 24px 0 0",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: isDesktop ? "0 18px 44px rgba(0, 0, 0, 0.48)" : "0 -8px 28px rgba(0, 0, 0, 0.38)",
          color: "#e5e7eb",
          animation: isDesktop
            ? "nhmAuthFadeUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
            : "nhmSheetSlideUp 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {!isDesktop && (
          <div style={{ display: "flex", justifyContent: "center", paddingTop: "10px", paddingBottom: "2px", flexShrink: 0 }}>
            <div style={{ width: "36px", height: "3.5px", borderRadius: "9999px", backgroundColor: "rgba(255, 255, 255, 0.16)" }} />
          </div>
        )}

        {/* HEADER */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: isDesktop ? "14px 18px 10px 18px" : "8px 16px 10px 16px",
            flexShrink: 0
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
            {step === 2 ? (
              <button
                type="button"
                className="nhm-tactile"
                onClick={() => setStep(1)}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#e5e7eb",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  minWidth: "48px",
                  minHeight: "48px",
                  width: "48px",
                  height: "48px",
                  margin: "-8px 0 -8px -12px",
                  padding: 0,
                  WebkitTapHighlightColor: "transparent"
                }}
                aria-label="Back"
              >
                <ArrowLeft size={21} strokeWidth={2.2} />
              </button>
            ) : (
              <button
                type="button"
                className="nhm-tactile"
                onClick={handleSafeClose}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#9ca3af",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  minWidth: "48px",
                  minHeight: "48px",
                  width: "48px",
                  height: "48px",
                  margin: "-8px 0 -8px -12px",
                  padding: 0,
                  WebkitTapHighlightColor: "transparent"
                }}
                aria-label="Close"
              >
                <X size={21} strokeWidth={2} />
              </button>
            )}
            <h2
              style={{
                margin: 0,
                fontSize: "15.5px",
                fontWeight: "700",
                letterSpacing: "-0.015em",
                color: "#f3f4f6"
              }}
            >
              {step === 1
                ? (isEditMode ? "Edit Highlight Stories" : "Story Archive")
                : (isEditMode ? "Save Highlight" : "New Highlight")}
            </h2>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            {step === 1 && stories.length > 0 && (
              <button
                type="button"
                className="nhm-tactile"
                onClick={handleTriggerStoryPost}
                style={{
                  backgroundColor: "#16181e",
                  color: "#e5e7eb",
                  border: "none",
                  borderRadius: "9999px",
                  padding: "8px 13px",
                  fontSize: "12.5px",
                  fontWeight: "600",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "4px"
                }}
              >
                <Plus size={14} />
                <span>Story</span>
              </button>
            )}

            {step === 1 ? (
              <button
                type="button"
                className="nhm-tactile"
                onClick={handleGoToStep2}
                disabled={!isStep1Ready}
                style={{
                  backgroundColor: isStep1Ready ? "#f3f4f6" : "#16181e",
                  color: isStep1Ready ? "#0a0b0d" : "#6b7280",
                  border: "none",
                  borderRadius: "9999px",
                  padding: "8px 16px",
                  fontSize: "13px",
                  fontWeight: "700",
                  cursor: isStep1Ready ? "pointer" : "not-allowed",
                  transition: "background-color 0.18s ease, color 0.18s ease"
                }}
              >
                Next {selectedIds.length > 0 && `(${selectedIds.length})`}
              </button>
            ) : (
              <button
                type="button"
                className="nhm-tactile"
                onClick={handleSaveHighlight}
                disabled={!isStep2Ready}
                style={{
                  backgroundColor: isStep2Ready ? "#f3f4f6" : "#16181e",
                  color: isStep2Ready ? "#0a0b0d" : "#6b7280",
                  border: "none",
                  borderRadius: "9999px",
                  padding: "8px 18px",
                  fontSize: "13px",
                  fontWeight: "700",
                  cursor: isStep2Ready ? "pointer" : "not-allowed",
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                  transition: "background-color 0.18s ease, color 0.18s ease"
                }}
              >
                {saving ? <Loader2 size={14} className="nhm-spin" /> : "Done"}
              </button>
            )}
          </div>
        </div>

        {/* BODY */}
        <div
          ref={scrollAreaRef}
          style={{
            flex: 1,
            overflowY: "auto",
            WebkitOverflowScrolling: "touch",
            padding: isDesktop ? "8px 18px 22px 18px" : "6px 16px calc(22px + env(safe-area-inset-bottom)) 16px",
            boxSizing: "border-box"
          }}
        >
          <div
            key={step}
            style={{
              animation: "nhmAuthFadeUp 0.22s cubic-bezier(0.16, 1, 0.3, 1)"
            }}
          >
            {step === 1 ? (
              <div>
                <p
                  style={{
                    fontSize: "13px",
                    color: "#9ca3af",
                    margin: "0 0 14px 0",
                    lineHeight: "1.45"
                  }}
                >
                  {isEditMode
                    ? "Select or unselect stories included in this Highlight reel."
                    : "Select active or archived stories to curate into a profile Highlight reel."}
                </p>

                {loading ? (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      height: "300px",
                      gap: "12px",
                      color: "#9ca3af"
                    }}
                  >
                    <Loader2 size={24} className="nhm-spin" />
                    <span style={{ fontSize: "13.5px" }}>Loading stories...</span>
                  </div>
                ) : stories.length === 0 ? (
                  <div
                    style={{
                      backgroundColor: "#111215",
                      borderRadius: "20px",
                      padding: "42px 24px",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "12px",
                      textAlign: "center",
                      marginTop: "12px"
                    }}
                  >
                    <div
                      style={{
                        width: "52px",
                        height: "52px",
                        borderRadius: "50%",
                        backgroundColor: "#16181e",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center"
                      }}
                    >
                      <Film size={24} strokeWidth={1.7} color="#9ca3af" />
                    </div>
                    <span style={{ fontSize: "15.5px", fontWeight: "700", color: "#f3f4f6" }}>
                      No Stories Yet
                    </span>
                    <span style={{ fontSize: "13px", maxWidth: "280px", color: "#9ca3af", lineHeight: "1.48" }}>
                      Share a 24-hour photo or video Story first — it stays in your archive so you can pin it to Highlights anytime.
                    </span>
                    <button
                      type="button"
                      className="nhm-tactile"
                      onClick={handleTriggerStoryPost}
                      style={{
                        marginTop: "6px",
                        backgroundColor: "#f3f4f6",
                        color: "#0a0b0d",
                        border: "none",
                        borderRadius: "9999px",
                        padding: "11px 20px",
                        fontSize: "13px",
                        fontWeight: "700",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "6px"
                      }}
                    >
                      <Plus size={15} />
                      <span>Post First Story</span>
                    </button>
                  </div>
                ) : (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(3, 1fr)",
                      gap: "8px"
                    }}
                  >
                    {stories.map((s) => {
                      const isSelected = selectedIds.includes(s.id);
                      const selIndex = selectedIds.indexOf(s.id) + 1;

                      return (
                        <div
                          key={s.id}
                          className="nhm-tactile"
                          onClick={() => toggleSelectStory(s.id)}
                          style={{
                            position: "relative",
                            aspectRatio: "9/16",
                            borderRadius: "14px",
                            overflow: "hidden",
                            cursor: "pointer",
                            backgroundColor: "#111215",
                            border: isSelected ? "2px solid #f3f4f6" : "2px solid transparent",
                            transition: "border-color 0.16s ease, opacity 0.16s ease",
                            boxSizing: "border-box"
                          }}
                        >
                          <img
                            src={s.thumbnail_url || "/assets/default-avatar.png"}
                            alt="Story"
                            loading="lazy"
                            decoding="async"
                            style={{
                              width: "100%",
                              height: "100%",
                              objectFit: "cover",
                              display: "block"
                            }}
                          />

                          {s.is_active && (
                            <div
                              style={{
                                position: "absolute",
                                top: "7px",
                                left: "7px",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                                fontSize: "10px",
                                fontWeight: "700",
                                letterSpacing: "0.02em",
                                backgroundColor: "rgba(10, 11, 13, 0.72)",
                                backdropFilter: "blur(6px)",
                                WebkitBackdropFilter: "blur(6px)",
                                color: "#e5e7eb",
                                padding: "3px 7px",
                                borderRadius: "9999px"
                              }}
                            >
                              <span
                                style={{
                                  width: "5px",
                                  height: "5px",
                                  borderRadius: "50%",
                                  backgroundColor: "#34d399"
                                }}
                              />
                              <span>Live</span>
                            </div>
                          )}

                          {/* Date Badge */}
                          <div
                            style={{
                              position: "absolute",
                              bottom: "7px",
                              left: "7px",
                              fontSize: "10.5px",
                              fontWeight: "600",
                              backgroundColor: "rgba(10, 11, 13, 0.68)",
                              color: "#e5e7eb",
                              padding: "3px 7px",
                              borderRadius: "8px",
                              backdropFilter: "blur(6px)",
                              WebkitBackdropFilter: "blur(6px)"
                            }}
                          >
                            {formatDate(s.created_at)}
                          </div>

                          {/* Select Circle Indicator */}
                          <div
                            style={{
                              position: "absolute",
                              top: "7px",
                              right: "7px",
                              width: "22px",
                              height: "22px",
                              borderRadius: "50%",
                              backgroundColor: isSelected ? "#f3f4f6" : "rgba(10, 11, 13, 0.45)",
                              border: isSelected ? "none" : "1.5px solid rgba(255, 255, 255, 0.72)",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              color: isSelected ? "#0a0b0d" : "#f3f4f6",
                              fontSize: "11px",
                              fontWeight: "700",
                              boxSizing: "border-box",
                              transition: "background-color 0.16s ease"
                            }}
                          >
                            {isSelected && selIndex}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div
                style={{
                  paddingTop: "10px",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "16px"
                }}
              >
                {/* Cover Preview Circle */}
                <div
                  style={{
                    width: "90px",
                    height: "90px",
                    borderRadius: "50%",
                    padding: "3px",
                    backgroundColor: "#14161b",
                    border: "1.5px solid rgba(255, 255, 255, 0.14)",
                    boxSizing: "border-box",
                    marginTop: "6px"
                  }}
                >
                  <img
                    src={coverUrl || selectedStoriesForCover[0]?.thumbnail_url || "/assets/default-avatar.png"}
                    alt="Highlight Cover"
                    style={{
                      width: "100%",
                      height: "100%",
                      borderRadius: "50%",
                      objectFit: "cover",
                      display: "block"
                    }}
                  />
                </div>

                {/* Title Input Card */}
                <div
                  style={{
                    width: "100%",
                    backgroundColor: "#111215",
                    borderRadius: "18px",
                    padding: "16px",
                    boxSizing: "border-box"
                  }}
                >
                  <label
                    style={{
                      display: "block",
                      fontSize: "11.5px",
                      color: "#9ca3af",
                      marginBottom: "8px",
                      fontWeight: "700",
                      textTransform: "uppercase",
                      letterSpacing: "0.06em"
                    }}
                  >
                    Highlight Name
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value.slice(0, 40))}
                    placeholder="e.g. Vibes, Highlights, Vacation..."
                    autoFocus
                    style={{
                      width: "100%",
                      backgroundColor: "#16181e",
                      border: "none",
                      borderRadius: "12px",
                      padding: "12px 14px",
                      color: "#f3f4f6",
                      fontSize: "14.5px",
                      outline: "none",
                      boxSizing: "border-box"
                    }}
                  />
                </div>

                {/* Choose Cover Row Card */}
                <div
                  style={{
                    width: "100%",
                    backgroundColor: "#111215",
                    borderRadius: "18px",
                    padding: "16px",
                    boxSizing: "border-box"
                  }}
                >
                  <label
                    style={{
                      display: "block",
                      fontSize: "11.5px",
                      color: "#9ca3af",
                      marginBottom: "10px",
                      fontWeight: "700",
                      textTransform: "uppercase",
                      letterSpacing: "0.06em"
                    }}
                  >
                    Tap to Select Cover Story
                  </label>
                  <div
                    style={{
                      display: "flex",
                      gap: "10px",
                      overflowX: "auto",
                      paddingBottom: "4px"
                    }}
                  >
                    {selectedStoriesForCover.map((s) => {
                      const isCover = coverUrl === s.thumbnail_url;
                      return (
                        <div
                          key={s.id}
                          className="nhm-tactile"
                          onClick={() => setCoverUrl(s.thumbnail_url)}
                          style={{
                            width: "62px",
                            height: "92px",
                            borderRadius: "12px",
                            overflow: "hidden",
                            flexShrink: 0,
                            cursor: "pointer",
                            position: "relative",
                            backgroundColor: "#16181e",
                            border: isCover ? "2px solid #f3f4f6" : "2px solid transparent",
                            boxSizing: "border-box"
                          }}
                        >
                          <img
                            src={s.thumbnail_url || "/assets/default-avatar.png"}
                            alt="Select Cover"
                            style={{
                              width: "100%",
                              height: "100%",
                              objectFit: "cover",
                              display: "block"
                            }}
                          />
                          {isCover && (
                            <div
                              style={{
                                position: "absolute",
                                inset: 0,
                                backgroundColor: "rgba(10, 11, 13, 0.35)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center"
                              }}
                            >
                              <div
                                style={{
                                  width: "24px",
                                  height: "24px",
                                  borderRadius: "50%",
                                  backgroundColor: "#f3f4f6",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center"
                                }}
                              >
                                <Check size={14} color="#0a0b0d" strokeWidth={2.8} />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {showInlineComposer && (
        <StoryComposerModal
          isOpen={showInlineComposer}
          onClose={() => {
            setShowInlineComposer(false);
            setPendingStoryFile(null);
          }}
          user={user || { username, is_creator: true }}
          targetUserId={targetUserId}
          initialFile={pendingStoryFile}
          onSuccess={({ story }) => {
            if (story) {
              setStories((prev) => [story, ...prev.filter((x) => x.id !== story.id)]);
              setSelectedIds((prev) => (prev.includes(story.id) ? prev : [story.id, ...prev]));
            }
          }}
        />
      )}
    </div>,
    document.body
  );
}
