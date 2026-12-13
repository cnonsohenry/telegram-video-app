import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Send,
  Loader2,
  Heart,
  ThumbsDown,
  Search,
  ChevronDown,
  ChevronUp,
  Smile,
  ImagePlus,
  Trash2
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { showToast, promptEmailVerification } from "../utils/toast";
import { renderClickableCaption } from "./ClickableCaption";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import MediaPickerSheet from "./MediaPickerSheet";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import { useScrollLock } from "../utils/scrollLock";
import { useVisualViewport } from "../hooks/useVisualViewport";
import useSmoothWheelScroll from "../hooks/useSmoothWheelScroll";
import { useSheetDragDismiss } from "../hooks/useSwipeGestures";
import { useDesktopMiddlePaneRect } from "../utils/desktopSheetAnchor";
import {
  CHAT_QUICK_EMOJIS,
  CHAT_STICKERS,
  CHAT_COLORS,
  compressChatImage,
  preloadChatImage
} from "../utils/chatTheme";

export function generateSearchPhrase(video) {
  if (video?.search_phrase && typeof video.search_phrase === "string" && video.search_phrase.trim()) {
    return video.search_phrase.trim().toLowerCase();
  }

  const caption = (video?.caption || "").trim();
  const seo = (video?.seo_description || "").trim();
  const category = (video?.category || "").toLowerCase().trim();

  // 1. Hashtags
  const hashtags = (caption.match(/#([a-zA-Z0-9_]+)/g) || []).map(h => h.slice(1).toLowerCase());
  if (hashtags.length >= 2) {
    return hashtags.slice(0, 3).join(" ");
  } else if (hashtags.length === 1) {
    return `${category || "nigerian"} ${hashtags[0]}`;
  }

  const fillerRegex = /\b(this|that|these|those|the|a|an|is|are|was|were|been|being|have|has|had|do|does|did|will|would|shall|should|can|could|may|might|must|you|your|yours|me|my|mine|we|us|our|ours|he|him|his|she|her|hers|it|its|they|them|their|theirs|think|handle|feel|feeling|know|want|see|watch|watching|look|looking|get|getting|got|and|or|but|if|then|else|when|where|why|how|all|any|both|each|few|more|most|other|some|such|no|nor|not|only|own|same|so|than|too|very|just|baby|babe|boo|dear|hey|hi|hello|peek|ready|press|play|video|clip|tape|homemade|captivating|unleashes|showcases|indulging|into|world|behind|doors|closed|night|unfolds|inner|couldn|didn|doesn|don|wasn|weren|haven|hasn|hadn|won|wouldn|ain|gonna|wanna|gotta)\b/gi;

  const cleanCap = caption
    .replace(/https?:\/\/\S+/g, "")
    .replace(/@\w+/g, "")
    .replace(/#\w+/g, "")
    .replace(/['’]/g, "")
    .replace(/[^\w\s]/gi, " ")
    .replace(fillerRegex, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  const capWords = cleanCap.split(" ").filter(w => w.length > 2);
  if (capWords.length >= 2) {
    return capWords.slice(0, 3).join(" ");
  }

  if (seo) {
    const cleanSeo = seo
      .replace(/['’]/g, "")
      .replace(/[^\w\s]/gi, " ")
      .replace(fillerRegex, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    const seoWords = cleanSeo.split(" ").filter(w => w.length > 2);
    if (seoWords.length >= 2) {
      return seoWords.slice(0, 3).join(" ");
    }
  }

  if (capWords.length === 1) {
    return `${category || "nigerian"} ${capWords[0]}`;
  }

  const categoryFallbacks = {
    baddies: "nigerian baddie dance",
    afrobeat: "afrobeat music vibes",
    premium: "vip exclusive tape",
    model: "fashion glamour model",
    fitness: "baddie fitness workout",
    community: "viral nigerian moments"
  };

  return categoryFallbacks[category] || (category ? `${category} trending viral` : "nigerian viral dance");
}

export function stripParentMention(content, parentUsername) {
  if (!content || typeof content !== "string") return "";
  let text = content;
  if (parentUsername) {
    const escaped = parentUsername.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(`^@${escaped}\\s*`, 'i'), '');
  }
  return text.replace(/^@\w+\s*/, '');
}

function desktopBlur(isDesktop, px, desktopBg) {
  if (!isDesktop) {
    return { backdropFilter: "none", WebkitBackdropFilter: "none" };
  }
  return {
    ...(desktopBg ? { backgroundColor: desktopBg } : {}),
    backdropFilter: `blur(${px}px)`,
    WebkitBackdropFilter: `blur(${px}px)`
  };
}

function getStoredUser() {
  try {
    const raw = localStorage.getItem("user");
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

export default function CommentSectionModal({ video, onClose, zIndex, lockScroll = true }) {
  const [comments, setComments] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [newComment, setNewComment] = useState("");
  const [isPosting, setIsPosting] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [showStickerTray, setShowStickerTray] = useState(false);
  const [showMediaPicker, setShowMediaPicker] = useState(false);
  const [lightboxImageUrl, setLightboxImageUrl] = useState(null);
  const [expandedReplies, setExpandedReplies] = useState(() => new Set());
  const [replyingTo, setReplyingTo] = useState(null); // { parentId, username, displayName, targetCommentId }
  const [currentUser] = useState(() => getStoredUser());
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 1024 : false
  );
  const middlePaneRect = useDesktopMiddlePaneRect(Boolean(video), isDesktop);
  const [hasEntered, setHasEntered] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const isClosingRef = useRef(false);
  const closeTimerRef = useRef(null);
  const listRef = useRef(null);
  const sheetRef = useRef(null);
  const backdropRef = useRef(null);
  useSmoothWheelScroll(listRef, { enabled: isDesktop });
  const inputRef = useRef(null);
  const localObjectUrlsRef = useRef(new Set());
  const pushedLightboxRef = useRef(false);
  const lightboxImageUrlRef = useRef(null);
  lightboxImageUrlRef.current = lightboxImageUrl;
  const showMediaPickerRef = useRef(false);
  showMediaPickerRef.current = showMediaPicker;
  const handleCloseSheetRef = useRef(null);

  useSheetDragDismiss({
    sheetRef,
    backdropRef,
    scrollRef: listRef,
    enabled: Boolean(!isDesktop && video && !isClosing && !showMediaPicker && !lightboxImageUrl),
    onDismiss: () => handleCloseSheetRef.current?.()
  });

  const focusComposer = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    try {
      el.focus({ preventScroll: true });
    } catch (_) {
      el.focus();
    }
  }, []);

  // Track desktop breakpoint (width-only so mobile soft keyboard never toggles state)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleResize = () => {
      const next = window.innerWidth > 1024;
      setIsDesktop((prev) => (prev === next ? prev : next));
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Lock entrance animations once settled so GPU tile repaints / app resume never replay them
  useEffect(() => {
    const timer = setTimeout(() => setHasEntered(true), 320);
    return () => clearTimeout(timer);
  }, []);

  // 🟢 Generate TikTok-style search phrase for this video
  const searchPhrase = useMemo(() => generateSearchPhrase(video), [video]);

  const videoCreatorId = video?.uploader_id || video?.user_id || video?.creator_id || video?.creator?.id || null;
  const videoCreatorHandle = String(
    video?.uploader_username || video?.creator_username || video?.username || video?.creator?.username || ""
  )
    .toLowerCase()
    .replace(/^@/, "")
    .trim();

  // 🟢 Lock background scroll so only the modal scrolls
  useScrollLock(lockScroll);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);
  const viewport = useVisualViewport(!isDesktop);

  // Clean up lingering optimistic image object URLs on unmount
  useEffect(() => {
    const urls = localObjectUrlsRef.current;
    return () => {
      urls.forEach((u) => {
        try { URL.revokeObjectURL(u); } catch (_) {}
      });
      urls.clear();
    };
  }, []);

  // Lightbox overlay history & Escape key handling (preserves commentModal: true)
  const openLightbox = useCallback((url) => {
    if (!url) return;
    setLightboxImageUrl(url);
    const curState = window.history.state || {};
    if (!curState.commentLightbox) {
      window.history.pushState(
        { ...curState, commentModal: true, commentLightbox: true },
        document.title
      );
      pushedLightboxRef.current = true;
    }
  }, []);

  const closeLightbox = useCallback(() => {
    if (pushedLightboxRef.current && window.history.state?.commentLightbox) {
      pushedLightboxRef.current = false;
      setLightboxImageUrl(null);
      window.history.back();
      return;
    }
    pushedLightboxRef.current = false;
    setLightboxImageUrl(null);
  }, []);

  useEffect(() => {
    const handlePopState = (e) => {
      const st = e.state || {};
      if (lightboxImageUrlRef.current && !st.commentLightbox) {
        pushedLightboxRef.current = false;
        setLightboxImageUrl(null);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key !== "Escape") return;
      if (lightboxImageUrlRef.current) {
        e.preventDefault();
        e.stopPropagation();
        closeLightbox();
      } else if (!showMediaPickerRef.current) {
        e.preventDefault();
        e.stopPropagation();
        handleCloseSheetRef.current?.();
      }
    };
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [closeLightbox]);

  // 🟢 Fetch comments with instant response and loading feedback
  useEffect(() => {
    if (!video?.message_id) return;
    let isMounted = true;
    setIsLoading(true);
    const token = localStorage.getItem("token");
    fetch(`${APP_CONFIG.apiUrl}/api/comments/${video.message_id}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    })
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (isMounted) {
          setComments(Array.isArray(data) ? data : []);
          setIsLoading(false);
        }
      })
      .catch(err => {
        console.error("Failed to load comments", err);
        if (isMounted) setIsLoading(false);
      });
    return () => { isMounted = false; };
  }, [video?.message_id]);

  // 🟢 Structured top-level comments with stacked replies
  const structuredComments = useMemo(() => {
    const parents = [];
    const repliesMap = new Map();

    comments.forEach(c => {
      const pid = c.parent_id ? String(c.parent_id) : null;
      if (pid) {
        if (!repliesMap.has(pid)) {
          repliesMap.set(pid, []);
        }
        repliesMap.get(pid).push(c);
      } else {
        parents.push({ ...c, replies: [] });
      }
    });

    parents.forEach(p => {
      const pKey = String(p.id);
      const threadReplies = repliesMap.get(pKey) || [];
      threadReplies.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
      p.replies = threadReplies;
    });

    parents.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return parents;
  }, [comments]);

  const ensureVerifiedAuth = (action = "comment") => {
    const token = localStorage.getItem("token");
    if (!token) {
      window.dispatchEvent(new CustomEvent("promptLogin", { detail: { action } }));
      return null;
    }
    const latestUser = getStoredUser() || currentUser;
    if (latestUser && !latestUser.email_verified && latestUser.role !== "admin") {
      promptEmailVerification({ reason: action, email: latestUser.email || "" });
      return null;
    }
    return { token, user: latestUser };
  };

  const resetComposerHeight = () => {
    if (inputRef.current) {
      inputRef.current.style.height = "auto";
    }
  };

  const submitCommentPayload = async ({
    contentText = "",
    mediaUrl = null,
    mediaType = null,
    parentId = null,
    onRollback = null
  }) => {
    const auth = ensureVerifiedAuth("comment");
    if (!auth) return false;

    const cleanText = String(contentText || "").trim();
    if (!cleanText && !mediaUrl) return false;

    const optimisticId = -Date.now() - Math.floor(Math.random() * 1000);
    const optimisticComment = {
      id: optimisticId,
      message_id: video.message_id,
      user_id: auth.user?.id,
      username: auth.user?.username || "you",
      display_name: auth.user?.display_name || auth.user?.username || "You",
      avatar_url: auth.user?.avatar_url || null,
      is_verified: Boolean(auth.user?.is_verified),
      content: cleanText,
      parent_id: parentId,
      media_url: mediaUrl,
      media_type: mediaType,
      likes_count: 0,
      user_liked: false,
      user_disliked: false,
      created_at: new Date().toISOString(),
      _optimistic: true
    };

    setComments((prev) => [...prev, optimisticComment]);
    if (parentId) {
      setExpandedReplies((prev) => new Set(prev).add(String(parentId)));
    } else if (listRef.current) {
      listRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }

    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/comments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${auth.token}`
        },
        body: JSON.stringify({
          message_id: video.message_id,
          content: cleanText,
          parent_id: parentId,
          media_url: mediaUrl,
          media_type: mediaType
        })
      });

      if (res.status === 403) {
        const errData = await res.json().catch(() => ({}));
        setComments((prev) => prev.filter((c) => c.id !== optimisticId));
        if (onRollback) onRollback();
        if (errData.requires_email_verification) {
          promptEmailVerification({ reason: "comment", email: errData.email || auth.user?.email || "" });
        } else {
          showToast(errData.error || "Unable to post comment", "error");
        }
        return false;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.comment) {
        throw new Error(data.error || "Failed to post comment");
      }

      setComments((prev) => prev.map((c) => (c.id === optimisticId ? data.comment : c)));
      window.dispatchEvent(
        new CustomEvent("commentAdded", {
          detail: { message_id: video.message_id, comment: data.comment }
        })
      );
      return true;
    } catch (err) {
      console.error("Post failed", err);
      setComments((prev) => prev.filter((c) => c.id !== optimisticId));
      if (onRollback) onRollback();
      showToast(err.message || "Could not post comment", "error");
      return false;
    }
  };

  const handlePost = async (e) => {
    if (e) e.preventDefault();
    if (isPosting || uploadingMedia) return;

    const draftSnapshot = newComment;
    const replySnapshot = replyingTo;
    const parentIdToSend = replyingTo ? replyingTo.parentId : null;
    let commentTextToSend = newComment.trim();
    if (!commentTextToSend) return;
    if (parentIdToSend && commentTextToSend.startsWith("@")) {
      commentTextToSend = commentTextToSend.replace(/^@\w+\s*/, "").trim();
    }

    const auth = ensureVerifiedAuth("comment");
    if (!auth) return;

    setIsPosting(true);
    setNewComment("");
    setReplyingTo(null);
    setShowStickerTray(false);
    resetComposerHeight();

    await submitCommentPayload({
      contentText: commentTextToSend,
      parentId: parentIdToSend,
      onRollback: () => {
        setNewComment(draftSnapshot);
        setReplyingTo(replySnapshot);
      }
    });

    setIsPosting(false);
  };

  const handleSendSticker = async (sticker) => {
    if (isPosting || uploadingMedia) return;
    const auth = ensureVerifiedAuth("comment");
    if (!auth) return;

    const parentIdToSend = replyingTo ? replyingTo.parentId : null;
    setShowStickerTray(false);
    setReplyingTo(null);
    setIsPosting(true);
    await submitCommentPayload({
      contentText: sticker,
      mediaType: "sticker",
      parentId: parentIdToSend
    });
    setIsPosting(false);
  };

  const handleImagePicked = async (file) => {
    if (!file || uploadingMedia || isPosting) return;
    const auth = ensureVerifiedAuth("comment");
    if (!auth) return;

    const draftSnapshot = newComment;
    const replySnapshot = replyingTo;
    let captionText = newComment.trim();
    const parentIdToSend = replyingTo ? replyingTo.parentId : null;
    if (parentIdToSend && captionText.startsWith("@")) {
      captionText = captionText.replace(/^@\w+\s*/, "").trim();
    }

    setNewComment("");
    setReplyingTo(null);
    setShowStickerTray(false);
    resetComposerHeight();
    setUploadingMedia(true);

    const localUrl = URL.createObjectURL(file);
    localObjectUrlsRef.current.add(localUrl);
    const tempId = -Date.now() - Math.floor(Math.random() * 1000);
    const optimistic = {
      id: tempId,
      message_id: video.message_id,
      user_id: auth.user?.id,
      username: auth.user?.username || "you",
      display_name: auth.user?.display_name || auth.user?.username || "You",
      avatar_url: auth.user?.avatar_url || null,
      is_verified: Boolean(auth.user?.is_verified),
      content: captionText,
      parent_id: parentIdToSend,
      media_url: localUrl,
      media_type: "image",
      likes_count: 0,
      user_liked: false,
      user_disliked: false,
      created_at: new Date().toISOString(),
      _optimistic: true,
      _uploading: true
    };

    setComments((prev) => [...prev, optimistic]);
    if (parentIdToSend) {
      setExpandedReplies((prev) => new Set(prev).add(String(parentIdToSend)));
    } else if (listRef.current) {
      listRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }

    try {
      const processedFile = await compressChatImage(file, 1280, 0.82);
      const formData = new FormData();
      formData.append("file", processedFile);

      const upRes = await fetch(`${APP_CONFIG.apiUrl}/api/comments/upload-media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${auth.token}` },
        body: formData
      });
      const upData = await upRes.json().catch(() => ({}));
      if (upRes.status === 403 && upData.requires_email_verification) {
        promptEmailVerification({ reason: "comment", email: upData.email || auth.user?.email || "" });
        throw new Error(upData.error || "Email verification required");
      }
      if (!upRes.ok || !upData.media_url) {
        throw new Error(upData.error || "Failed to upload picture");
      }

      const sendRes = await fetch(`${APP_CONFIG.apiUrl}/api/comments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${auth.token}`
        },
        body: JSON.stringify({
          message_id: video.message_id,
          content: captionText,
          parent_id: parentIdToSend,
          media_url: upData.media_url,
          media_type: "image"
        })
      });
      const sendData = await sendRes.json().catch(() => ({}));
      if (!sendRes.ok || !sendData.success || !sendData.comment) {
        throw new Error(sendData.error || "Failed to post picture comment");
      }

      await preloadChatImage(sendData.comment.media_url, 2200);
      setComments((prev) => prev.map((c) => (c.id === tempId ? sendData.comment : c)));
      window.dispatchEvent(
        new CustomEvent("commentAdded", {
          detail: { message_id: video.message_id, comment: sendData.comment }
        })
      );
    } catch (err) {
      setComments((prev) => prev.filter((c) => c.id !== tempId));
      if (draftSnapshot) setNewComment(draftSnapshot);
      if (replySnapshot) setReplyingTo(replySnapshot);
      showToast(err.message || "Could not post picture", "error");
    } finally {
      setUploadingMedia(false);
      localObjectUrlsRef.current.delete(localUrl);
      try { URL.revokeObjectURL(localUrl); } catch (_) {}
    }
  };

  const handleDeleteComment = async (commentId) => {
    if (!commentId || Number(commentId) < 0) return;
    const token = localStorage.getItem("token");
    if (!token) return;

    const prevSnapshot = comments;
    const targetIdStr = String(commentId);
    setComments((prev) =>
      prev.filter((c) => String(c.id) !== targetIdStr && String(c.parent_id || "") !== targetIdStr)
    );

    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/comments/${commentId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to delete comment");
      }
      window.dispatchEvent(
        new CustomEvent("commentDeleted", {
          detail: {
            message_id: video.message_id,
            id: commentId,
            comments_count: typeof data.comments_count === "number" ? data.comments_count : undefined
          }
        })
      );
    } catch (err) {
      setComments(prevSnapshot);
      showToast(err.message || "Could not delete comment", "error");
    }
  };

  const handleReplyClick = (targetComment, isChild = false, parentId = null) => {
    if (!targetComment) return;
    const rootParentId = isChild ? parentId : targetComment.id;
    setReplyingTo({
      parentId: rootParentId,
      username: targetComment.username,
      displayName: targetComment.display_name || targetComment.username,
      targetCommentId: targetComment.id
    });
    focusComposer();
  };

  const handleCancelReply = () => {
    setReplyingTo(null);
  };

  const toggleReplies = (parentId) => {
    const idKey = String(parentId);
    setExpandedReplies(prev => {
      const next = new Set(prev);
      if (next.has(idKey)) {
        next.delete(idKey);
      } else {
        next.add(idKey);
      }
      return next;
    });
  };

  const handleLikeComment = async (commentId) => {
    const token = localStorage.getItem("token");
    if (!token) {
      window.dispatchEvent(new CustomEvent("promptLogin", { detail: { action: "like" } }));
      return;
    }

    const userStr = localStorage.getItem("user");
    let currentUser = null;
    try { currentUser = userStr ? JSON.parse(userStr) : null; } catch (_) {}
    if (currentUser && !currentUser.email_verified && currentUser.role !== "admin") {
      promptEmailVerification({ reason: "like", email: currentUser.email || "" });
      return;
    }

    // Optimistic UI update
    setComments(prevComments =>
      prevComments.map(c => {
        if (c.id === commentId) {
          const wasLiked = Boolean(c.user_liked);
          const currentLikes = Number(c.likes_count || 0);
          return {
            ...c,
            user_liked: !wasLiked,
            user_disliked: false, // liking removes any dislike
            likes_count: wasLiked ? Math.max(0, currentLikes - 1) : currentLikes + 1
          };
        }
        return c;
      })
    );

    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/comments/${commentId}/like`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        }
      });
      if (res.status === 403) {
        const errData = await res.json();
        if (errData.requires_email_verification) {
          // Revert optimistic update
          setComments(prevComments =>
            prevComments.map(c => {
              if (c.id === commentId) {
                const wasLiked = Boolean(c.user_liked);
                const currentLikes = Number(c.likes_count || 0);
                return {
                  ...c,
                  user_liked: !wasLiked,
                  likes_count: wasLiked ? Math.max(0, currentLikes - 1) : currentLikes + 1
                };
              }
              return c;
            })
          );
          promptEmailVerification({ reason: "like", email: errData.email || currentUser?.email || "" });
          return;
        }
      }
      if (res.ok) {
        const data = await res.json();
        if (typeof data.likes_count !== "undefined") {
          setComments(prevComments =>
            prevComments.map(c => c.id === commentId ? { 
              ...c, 
              likes_count: data.likes_count, 
              user_liked: Boolean(data.user_liked),
              user_disliked: Boolean(data.user_disliked)
            } : c)
          );
        }
      }
    } catch (err) {
      console.error("Failed to toggle comment like:", err);
    }
  };

  const handleDislikeComment = async (commentId) => {
    const token = localStorage.getItem("token");
    if (!token) {
      window.dispatchEvent(new CustomEvent("promptLogin", { detail: { action: "dislike" } }));
      return;
    }

    const userStr = localStorage.getItem("user");
    let currentUser = null;
    try { currentUser = userStr ? JSON.parse(userStr) : null; } catch (_) {}
    if (currentUser && !currentUser.email_verified && currentUser.role !== "admin") {
      promptEmailVerification({ reason: "dislike", email: currentUser.email || "" });
      return;
    }

    // Optimistic UI update
    setComments(prevComments =>
      prevComments.map(c => {
        if (c.id === commentId) {
          const wasDisliked = Boolean(c.user_disliked);
          const wasLiked = Boolean(c.user_liked);
          const currentLikes = Number(c.likes_count || 0);
          return {
            ...c,
            user_disliked: !wasDisliked,
            user_liked: false, // disliking removes any like
            likes_count: wasLiked ? Math.max(0, currentLikes - 1) : currentLikes
          };
        }
        return c;
      })
    );

    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/comments/${commentId}/dislike`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        }
      });
      if (res.status === 403) {
        const errData = await res.json();
        if (errData.requires_email_verification) {
          promptEmailVerification({ reason: "dislike", email: errData.email || currentUser?.email || "" });
          return;
        }
      }
      if (res.ok) {
        const data = await res.json();
        setComments(prevComments =>
          prevComments.map(c => c.id === commentId ? {
            ...c,
            user_disliked: Boolean(data.user_disliked),
            user_liked: Boolean(data.user_liked),
            likes_count: typeof data.likes_count !== "undefined" ? data.likes_count : c.likes_count
          } : c)
        );
      }
    } catch (err) {
      console.error("Failed to toggle comment dislike:", err);
    }
  };

  const handleSearchPhraseClick = () => {
    if (!searchPhrase) return;
    if (typeof onClose === "function") {
      onClose(true);
    }
    window.dispatchEvent(new CustomEvent("openSearchModal", { detail: { query: searchPhrase } }));
  };

  const formatCommentDate = (dateStr) => {
    if (!dateStr) return "";
    const now = new Date();
    const date = new Date(dateStr);
    const diffSec = Math.floor((now - date) / 1000);
    if (diffSec < 60) return "Just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `${diffHours}h`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays}d`;
    const diffWeeks = Math.floor(diffDays / 7);
    if (diffWeeks < 52) return `${diffWeeks}w`;
    return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  const handleCloseSheet = (e) => {
    if (e && typeof e.stopPropagation === "function") {
      e.stopPropagation();
    }
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    try {
      if (document.activeElement && document.activeElement !== document.body && typeof document.activeElement.blur === "function") {
        document.activeElement.blur();
      }
    } catch (_) {}
    setIsClosing(true);
    closeTimerRef.current = setTimeout(() => {
      if (typeof onClose === "function") {
        onClose();
      }
    }, 170);
  };
  handleCloseSheetRef.current = handleCloseSheet;

  const renderCommentEntry = (item, { isReply = false, rootParentId = item.id, parentUsername = null } = {}) => {
    const isMine = Boolean(
      currentUser &&
      ((currentUser.id && item.user_id && String(currentUser.id) === String(item.user_id)) ||
        (currentUser.username &&
          item.username &&
          currentUser.username.toLowerCase() === String(item.username).toLowerCase()))
    );
    const isCreator = Boolean(
      (videoCreatorId && item.user_id && String(videoCreatorId) === String(item.user_id)) ||
        (videoCreatorHandle &&
          item.username &&
          videoCreatorHandle === String(item.username).toLowerCase().replace(/^@/, "").trim())
    );
    const canDelete = Boolean(!item._optimistic && (isMine || currentUser?.role === "admin"));
    const isSticker = item.media_type === "sticker";
    const isImage = item.media_type === "image" && Boolean(item.media_url);
    const displayText = isReply ? stripParentMention(item.content, parentUsername) : item.content;
    const mentionStyle = { color: "#d1d5db", fontWeight: "600" };

    const openProfile = () => {
      if (item.username) {
        try {
          if (document.activeElement && document.activeElement !== document.body && typeof document.activeElement.blur === "function") {
            document.activeElement.blur();
          }
        } catch (_) {}
        window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: item.username }));
      }
    };

    return (
      <div style={isReply ? replyItemStyle : commentItemStyle}>
        <img
          src={resolveAvatar(item.avatar_url, item.display_name || item.username, item.user_id || item.username)}
          alt="avatar"
          crossOrigin="anonymous"
          referrerPolicy="no-referrer-when-downgrade"
          style={isReply ? replyAvatarStyle : commentAvatarStyle}
          onError={(e) => handleAvatarError(e, item.display_name || item.username, item.user_id || item.username)}
          onClick={openProfile}
        />
        <div style={commentContentWrapper}>
          {/* Author Line + Timestamp */}
          <div style={commentAuthorRowStyle}>
            <span
              onClick={openProfile}
              title={item.username ? `View @${item.username}'s profile` : undefined}
              style={getCreatorDisplayNameStyle(
                item.username,
                item.display_name || item.username,
                {
                  ...commentDisplayNameStyle,
                  fontSize: isReply ? "12px" : "12.5px",
                  color: "#f4f4f5",
                  cursor: item.username ? "pointer" : "default"
                }
              )}
            >
              {item.display_name || item.username}
            </span>
            {item.is_verified && <TwitterVerifiedBadge size={11.5} style={{ flexShrink: 0 }} />}
            {isCreator && <span style={creatorPillStyle}>Creator</span>}
            {isMine && !isCreator && <span style={youTagStyle}>You</span>}
            <span style={{ color: "rgba(161, 161, 170, 0.45)", fontSize: "11px" }}>·</span>
            <span className="nhm-tabular" style={commentDateStyle}>{formatCommentDate(item.created_at)}</span>
          </div>

          {/* Unboxed Comment Text / Clean Media Frame / Compact Sticker */}
          {isSticker ? (
            <div
              style={{
                fontSize: isReply ? "34px" : "40px",
                lineHeight: 1.08,
                padding: "2px 0",
                width: "fit-content",
                opacity: item._optimistic ? 0.75 : 1
              }}
            >
              {displayText}
            </div>
          ) : isImage ? (
            <div
              style={{
                position: "relative",
                width: "fit-content",
                maxWidth: "min(196px, 100%)",
                marginTop: "4px",
                opacity: item._optimistic && !item._uploading ? 0.75 : 1
              }}
            >
              <img
                src={item.media_url}
                alt="Comment attachment"
                referrerPolicy="origin"
                decoding="async"
                loading="eager"
                onClick={() => openLightbox(item.media_url)}
                style={{
                  display: "block",
                  width: "100%",
                  maxWidth: "184px",
                  maxHeight: "220px",
                  borderRadius: "14px",
                  border: "none",
                  objectFit: "cover",
                  cursor: "pointer",
                  backgroundColor: "#16181e"
                }}
              />
              {item._uploading && (
                <div
                  style={{
                    position: "absolute",
                    bottom: displayText ? "34px" : "8px",
                    right: "8px",
                    display: "flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "4px 9px",
                    borderRadius: "9999px",
                    backgroundColor: "rgba(10, 11, 13, 0.86)",
                    border: "none",
                    fontSize: "10.5px",
                    fontWeight: "600",
                    color: "#e5e7eb",
                    ...desktopBlur(isDesktop, 6)
                  }}
                >
                  <Loader2 size={10} className="nhm-spin" color="#e5e7eb" />
                  <span>Sending</span>
                </div>
              )}
              {displayText && (
                <div style={{ ...commentBubbleTextStyle, marginTop: "4px", fontSize: isReply ? "13px" : "13.5px" }}>
                  {renderClickableCaption(displayText, undefined, mentionStyle)}
                </div>
              )}
            </div>
          ) : (
            <div
              style={{
                ...commentBubbleTextStyle,
                marginTop: "2px",
                fontSize: isReply ? "13px" : "13.5px",
                opacity: item._optimistic ? 0.72 : 1
              }}
            >
              {renderClickableCaption(displayText, undefined, mentionStyle)}
            </div>
          )}

          {/* Sleek Action Row */}
          <div style={commentActionRowStyle}>
            <div style={commentActionLeftStyle}>
              <button
                type="button"
                onClick={() => handleReplyClick(item, isReply, rootParentId)}
                style={commentReplyBtnStyle}
              >
                Reply
              </button>
              {canDelete && (
                <button
                  type="button"
                  onClick={() => handleDeleteComment(item.id)}
                  className="comment-action-btn"
                  style={commentDeleteBtnStyle}
                  aria-label="Delete comment"
                  title="Delete comment"
                >
                  <Trash2 size={16} strokeWidth={1.7} />
                </button>
              )}
            </div>

            <div style={commentActionRightStyle}>
              <button
                type="button"
                onClick={() => handleLikeComment(item.id)}
                style={isReply ? replyLikeBtnStyle : commentLikeBtnStyle}
                className="comment-action-btn"
                aria-label={isReply ? "Like reply" : "Like comment"}
              >
                <Heart
                  size={isReply ? 17.5 : 18.5}
                  strokeWidth={1.75}
                  color={item.user_liked ? "#fb7185" : "#71717a"}
                  fill={item.user_liked ? "#fb7185" : "none"}
                />
                {Number(item.likes_count || 0) > 0 && (
                  <span
                    className="nhm-tabular"
                    style={{
                      fontSize: "11.5px",
                      color: item.user_liked ? "#fb7185" : "#71717a",
                      fontWeight: 600
                    }}
                  >
                    {item.likes_count}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => handleDislikeComment(item.id)}
                style={isReply ? replyDislikeBtnStyle : commentDislikeBtnStyle}
                className="comment-action-btn"
                aria-label={isReply ? "Dislike reply" : "Dislike comment"}
              >
                <ThumbsDown
                  size={isReply ? 17 : 17.5}
                  strokeWidth={1.75}
                  color={item.user_disliked ? "#fb7185" : "#71717a"}
                  fill={item.user_disliked ? "#fb7185" : "none"}
                />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const frozenViewportBoxRef = useRef(null);
  const hasDraftText = Boolean(newComment.trim());
  const commentCountDisplay = isLoading ? (video.comments_count || 0) : comments.length;
  const hasMobileViewportBox = !isDesktop && viewport.height > 120;
  const liveMobileBackdropBox = hasMobileViewportBox
    ? {
        top: `${viewport.top}px`,
        left: `${viewport.left}px`,
        right: "auto",
        bottom: "auto",
        width: viewport.width > 0 ? `${viewport.width}px` : "100%",
        height: `${viewport.height}px`
      }
    : {};
  if (!isClosing) {
    frozenViewportBoxRef.current = liveMobileBackdropBox;
  }
  const mobileBackdropBox = isClosing && frozenViewportBoxRef.current
    ? frozenViewportBoxRef.current
    : liveMobileBackdropBox;
  const isMobileKeyboardOpen = !isDesktop && viewport.keyboardOpen;

  const backdropAnimation = isClosing
    ? "nhmCommentFadeOut 0.17s ease-out forwards"
    : hasEntered
      ? "none"
      : "nhmCommentFadeIn 0.18s ease-out forwards";

  const sheetAnimation = isClosing
    ? "nhmCommentSheetDown 0.17s cubic-bezier(0.32, 0.72, 0, 1) forwards"
    : hasEntered || isMobileKeyboardOpen
      ? "none"
      : "nhmCommentSheetUp 0.24s cubic-bezier(0.16, 1, 0.3, 1) forwards";

  const isPlayerSideAnchor = Boolean(isDesktop && middlePaneRect?.isPlayerSidePane);
  const desktopSheetWidth = isDesktop
    ? (middlePaneRect ? `${middlePaneRect.width}px` : "620px")
    : undefined;

  const modalContent = (
    <>
      <div
        ref={backdropRef}
        data-bottom-sheet-overlay="true"
        style={{
          ...commentBackdropStyle,
          justifyContent: "flex-end",
          alignItems: isPlayerSideAnchor ? "stretch" : (isDesktop && middlePaneRect ? "flex-start" : "center"),
          ...(isPlayerSideAnchor
            ? {
                top: `${middlePaneRect.top ?? 0}px`,
                bottom: "auto",
                left: `${middlePaneRect.left}px`,
                right: "auto",
                width: `${middlePaneRect.width}px`,
                height: typeof middlePaneRect.height === "number" ? `${middlePaneRect.height}px` : "100%",
                borderRadius: "0 20px 20px 0",
                backgroundColor: "rgba(9, 10, 14, 0.34)"
              }
            : {}),
          ...mobileBackdropBox,
          zIndex: zIndex || 1000050,
          animation: backdropAnimation,
          pointerEvents: "auto"
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (e.target === e.currentTarget) handleCloseSheet(e);
        }}
      >
        {/* Borderless fluid comment sheet */}
        <div
          ref={sheetRef}
          style={{
            ...commentBottomSheetStyle,
            width: isPlayerSideAnchor ? "100%" : (isDesktop && middlePaneRect ? desktopSheetWidth : "100%"),
            maxWidth: isPlayerSideAnchor ? "100%" : (isDesktop ? desktopSheetWidth : "560px"),
            marginLeft: isPlayerSideAnchor ? 0 : (isDesktop && middlePaneRect ? `${middlePaneRect.left}px` : undefined),
            height: isPlayerSideAnchor
              ? "calc(100% - 72px)"
              : isDesktop
                ? "min(78%, 680px)"
                : isMobileKeyboardOpen
                  ? viewport.height < 420
                    ? "100%"
                    : "calc(100% - 8px)"
                  : "min(73%, 660px)",
            maxHeight: isPlayerSideAnchor
              ? "calc(100% - 72px)"
              : isDesktop
                ? "min(84%, 720px)"
                : isMobileKeyboardOpen
                  ? viewport.height < 420
                    ? "100%"
                    : "calc(100% - 8px)"
                  : "min(76%, 700px)",
            backgroundColor: isPlayerSideAnchor ? "rgba(14, 15, 19, 0.96)" : commentBottomSheetStyle.backgroundColor,
            border: isDesktop && !isPlayerSideAnchor ? "1px solid rgba(255, 255, 255, 0.08)" : "none",
            borderTop: "1px solid rgba(255, 255, 255, 0.08)",
            borderBottom: isDesktop ? "none" : undefined,
            borderRadius: isPlayerSideAnchor
              ? "18px 18px 0 0"
              : isDesktop
                ? "24px 24px 0 0"
                : isMobileKeyboardOpen && viewport.height < 400
                  ? "16px 16px 0 0"
                  : "24px 24px 0 0",
            boxShadow: isDesktop
              ? "0 -10px 32px rgba(0, 0, 0, 0.42)"
              : commentBottomSheetStyle.boxShadow,
            animation: sheetAnimation,
            pointerEvents: isClosing ? "none" : "auto"
          }}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget && !isClosingRef.current) {
              setHasEntered(true);
            }
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Seamless Header */}
          <div
            style={{
              ...commentFrostedHeaderStyle,
              ...desktopBlur(isDesktop, 20, "rgba(14, 15, 19, 0.9)")
            }}
          >
            {!isDesktop && (
              <div style={dragHandleWrapper}>
                <div style={dragHandlePill} />
              </div>
            )}

            {searchPhrase && (
              <div
                style={searchPhraseRowStyle}
                onClick={handleSearchPhraseClick}
                role="button"
                tabIndex={0}
                onMouseEnter={(e) => {
                  const textEl = e.currentTarget.querySelector(".search-phrase-text");
                  if (textEl) textEl.style.textDecoration = "underline";
                }}
                onMouseLeave={(e) => {
                  const textEl = e.currentTarget.querySelector(".search-phrase-text");
                  if (textEl) textEl.style.textDecoration = "none";
                }}
              >
                <Search size={14} strokeWidth={1.85} color="var(--atelier-calm-blue, #78b2e0)" style={{ flexShrink: 0 }} />
                <span style={searchPhraseLabelStyle}>Search</span>
                <span style={searchPhraseDotStyle}>·</span>
                <span className="search-phrase-text" style={searchPhraseTextStyle}>{searchPhrase}</span>
              </div>
            )}

            <div style={{
              ...commentHeaderWrapperStyle,
              padding: isDesktop ? "14px 16px 10px 18px" : "4px 12px 10px 16px"
            }}>
              <h3 style={commentHeaderTitleStyle}>
                {commentCountDisplay} {commentCountDisplay === 1 ? "Comment" : "Comments"}
              </h3>
              <button
                type="button"
                onClick={handleCloseSheet}
                style={closeBottomSheetBtnStyle}
                aria-label="Close comments"
              >
                <X size={18} strokeWidth={2} color="#e5e7eb" />
              </button>
            </div>
          </div>

          {/* Comment List */}
          <div style={commentsListStyle} className="custom-scrollbar" ref={listRef}>
            {isLoading ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "14px", padding: "6px 0" }}>
                {[1, 2, 3].map((i) => (
                  <div key={i} style={{ display: "flex", gap: "10px", alignItems: "flex-start", opacity: 0.55 }}>
                    <div style={{ width: "30px", height: "30px", borderRadius: "50%", backgroundColor: "#16181e", animation: "nhmCommentSkeletonPulse 1.5s infinite" }} />
                    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "6px" }}>
                      <div style={{ width: "86px", height: "10px", borderRadius: "9999px", backgroundColor: "#16181e", animation: "nhmCommentSkeletonPulse 1.5s infinite" }} />
                      <div style={{ width: "68%", height: "14px", borderRadius: "9999px", backgroundColor: "#16181e", animation: "nhmCommentSkeletonPulse 1.5s infinite" }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : structuredComments.length === 0 ? (
              <div style={emptyCommentsStateStyle}>
                <div style={emptyCommentsPillStyle}>
                  No remarks yet — share a thought or reaction below.
                </div>
              </div>
            ) : (
              structuredComments.map((p, idx) => (
                <div
                  key={p.id}
                  style={
                    idx === structuredComments.length - 1
                      ? { ...commentItemContainerStyle, borderBottom: "none", paddingBottom: "2px" }
                      : commentItemContainerStyle
                  }
                >
                  {renderCommentEntry(p, { isReply: false, rootParentId: p.id })}

                  {p.replies && p.replies.length > 0 && (
                        <div style={repliesWrapperStyle}>
                          {/* View Replies Toggle Button (ONLY when collapsed) */}
                          {!expandedReplies.has(String(p.id)) && (
                            <div style={repliesToggleRowStyle}>
                              <div style={repliesLineDecorator} />
                              <button 
                                type="button"
                                onClick={() => toggleReplies(p.id)}
                                style={repliesToggleBtnStyle}
                              >
                                <span>
                                  {`View ${p.replies.length} ${p.replies.length === 1 ? "reply" : "replies"}`}
                                </span>
                                <ChevronDown size={15} color="#a1a1aa" />
                              </button>
                            </div>
                          )}

                          {/* Expanded Nested Replies */}
                          {expandedReplies.has(String(p.id)) && (
                            <div style={repliesThreadContainerStyle}>
                              {p.replies.map((reply) => (
                                <div key={reply.id}>
                                  {renderCommentEntry(reply, {
                                    isReply: true,
                                    rootParentId: p.id,
                                    parentUsername: p.username
                                  })}
                                </div>
                              ))}

                              {/* Bottom Hide Replies Toggle: ONLY place "Hide replies" appears */}
                              <div style={repliesBottomHideRowStyle}>
                                <div style={repliesLineDecorator} />
                                <button 
                                  type="button"
                                  onClick={() => toggleReplies(p.id)}
                                  style={repliesToggleBtnStyle}
                                >
                                  <span>Hide replies</span>
                                  <ChevronUp size={15} color="#a1a1aa" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                </div>
              ))
            )}
          </div>

          {/* Floating Transparent Bottom Composer (Stickers Tray + Reply Pill + Capsule) */}
          <form
            onSubmit={handlePost}
            style={{
              ...composerBottomWrapperStyle,
              padding: isMobileKeyboardOpen ? "4px 0 8px 0" : composerBottomWrapperStyle.padding
            }}
          >
            {replyingTo && (
              <div
                style={{
                  ...replyingBannerStyle,
                  ...desktopBlur(isDesktop, 14, CHAT_COLORS.composerBg)
                }}
              >
                <span style={replyingBannerTextStyle}>
                  Replying to{" "}
                  <span style={{ color: "#f4f4f5", fontWeight: 700 }}>
                    {replyingTo.displayName || replyingTo.username}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={handleCancelReply}
                  style={cancelReplyBtnStyle}
                  aria-label="Cancel reply"
                >
                  <X size={17} color="#a1a1aa" />
                </button>
              </div>
            )}

            {/* Stickers & Reactions Floating Tray */}
            {showStickerTray && (
              <div
                style={{
                  ...stickerTrayCardStyle,
                  ...desktopBlur(isDesktop, 16, "#14161c")
                }}
              >
                <div style={stickerTrayHeaderStyle}>
                  <span style={stickerTrayTitleStyle}>STICKERS & REACTIONS</span>
                  <button
                    type="button"
                    onClick={() => setShowStickerTray(false)}
                    style={stickerTrayCloseBtnStyle}
                    aria-label="Close stickers"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div style={quickEmojiRowStyle}>
                  {CHAT_QUICK_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => {
                        setNewComment((prev) => `${prev}${em}`);
                        focusComposer();
                      }}
                      style={quickEmojiBtnStyle}
                    >
                      {em}
                    </button>
                  ))}
                </div>

                <div style={stickerGridStyle}>
                  {CHAT_STICKERS.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => handleSendSticker(st)}
                      style={stickerBtnStyle}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Pill Composer + Send Circle */}
            <div style={{
              ...composerCapsuleRowStyle,
              ...(isPlayerSideAnchor ? { padding: "0 10px", gap: "6px" } : {})
            }}>
              <div
                style={{
                  ...composerCapsuleStyle,
                  ...(isPlayerSideAnchor ? { minHeight: "46px", padding: "3px 6px", gap: "2px" } : {}),
                  ...desktopBlur(isDesktop, 14, "#16181e")
                }}
              >
                <button
                  type="button"
                  onClick={() => setShowStickerTray((v) => !v)}
                  aria-label="Stickers and emojis"
                  style={{
                    ...composerIconBtnStyle,
                    ...(isPlayerSideAnchor ? { width: "36px", height: "36px" } : {}),
                    color: showStickerTray ? "#f3f4f6" : "#8e929c"
                  }}
                >
                  <Smile size={isPlayerSideAnchor ? 20 : 22} strokeWidth={1.75} />
                </button>

                <textarea
                  ref={inputRef}
                  rows={1}
                  value={newComment}
                  onPointerDown={() => {
                    if (showStickerTray) setShowStickerTray(false);
                  }}
                  onFocus={() => {
                    setHasEntered(true);
                    viewport.resync();
                  }}
                  onBlur={() => viewport.resync()}
                  onChange={(e) => {
                    setNewComment(e.target.value);
                    e.target.style.height = "auto";
                    e.target.style.height = `${Math.min(e.target.scrollHeight, 128)}px`;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handlePost();
                    }
                  }}
                  placeholder={
                    replyingTo
                      ? `Reply to ${replyingTo.displayName || replyingTo.username}...`
                      : "Write a remark..."
                  }
                  style={{
                    ...composerTextareaStyle,
                    ...(isPlayerSideAnchor ? { fontSize: "14.5px", padding: "10px 4px", minHeight: "40px" } : {})
                  }}
                />

                <button
                  type="button"
                  disabled={uploadingMedia || isPosting}
                  onClick={() => {
                    const auth = ensureVerifiedAuth("comment");
                    if (!auth) return;
                    setShowStickerTray(false);
                    setShowMediaPicker(true);
                  }}
                  aria-label="Add picture"
                  title="Add picture"
                  style={{
                    ...composerIconBtnStyle,
                    ...(isPlayerSideAnchor ? { width: "36px", height: "36px" } : {}),
                    color: uploadingMedia ? "#f3f4f6" : "#8e929c",
                    cursor: uploadingMedia ? "wait" : "pointer"
                  }}
                >
                  {uploadingMedia ? (
                    <Loader2 size={20} className="nhm-spin" color="#f3f4f6" />
                  ) : (
                    <ImagePlus size={isPlayerSideAnchor ? 20 : 22} strokeWidth={1.75} />
                  )}
                </button>
              </div>

              <button
                type="submit"
                disabled={isPosting || uploadingMedia || !hasDraftText}
                onMouseDown={(e) => e.preventDefault()}
                style={{
                  width: isPlayerSideAnchor ? "44px" : "50px",
                  height: isPlayerSideAnchor ? "44px" : "50px",
                  borderRadius: "50%",
                  border: "none",
                  backgroundColor: hasDraftText ? "#f3f4f6" : "#16181e",
                  color: hasDraftText ? "#0a0b0d" : "#71717a",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: hasDraftText && !isPosting ? "pointer" : "default",
                  flexShrink: 0,
                  transition: "background-color 0.15s ease, color 0.15s ease",
                  ...(!hasDraftText ? desktopBlur(isDesktop, 14) : {})
                }}
                aria-label="Send comment"
              >
                {isPosting ? <Loader2 size={isPlayerSideAnchor ? 18 : 20} className="nhm-spin" /> : <Send size={isPlayerSideAnchor ? 18 : 20} strokeWidth={1.85} />}
              </button>
            </div>
          </form>
        </div>
      </div>

      <MediaPickerSheet
        isOpen={showMediaPicker}
        onClose={() => setShowMediaPicker(false)}
        mediaType="image"
        title="Comment with picture"
        subtitle="Choose a photo from your library, camera, or files"
        onSelectFile={handleImagePicked}
      />

      {lightboxImageUrl && (
        <div
          onClick={closeLightbox}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: Math.max((zIndex || 1000220) + 2, 2000050),
            backgroundColor: "rgba(0, 0, 0, 0.94)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
            ...desktopBlur(isDesktop, 12)
          }}
        >
          <button
            type="button"
            onClick={closeLightbox}
            aria-label="Close image preview"
            style={{
              position: "absolute",
              top: "18px",
              right: "18px",
              width: "46px",
              height: "46px",
              borderRadius: "50%",
              backgroundColor: "rgba(39, 39, 42, 0.88)",
              border: "none",
              color: "#f4f4f5",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer"
            }}
          >
            <X size={24} />
          </button>
          <img
            src={lightboxImageUrl}
            alt="Full view"
            referrerPolicy="origin"
            decoding="async"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: "100%",
              maxHeight: "88dvh",
              borderRadius: "14px",
              objectFit: "contain"
            }}
          />
        </div>
      )}
    </>
  );

  return typeof document !== "undefined"
    ? createPortal(modalContent, document.body)
    : modalContent;
}

// ─── STYLES ───────────────────────────────────────────────────────────────────

const commentBackdropStyle = {
  position: "fixed",
  inset: 0,
  width: "100%",
  height: "100%",
  zIndex: 1000050,
  backgroundColor: "rgba(0, 0, 0, 0.32)",
  display: "flex",
  flexDirection: "column",
  justifyContent: "flex-end",
  alignItems: "center",
  overflow: "hidden",
  overscrollBehavior: "contain",
  touchAction: "none",
  transform: "translateZ(0)"
};

const commentBottomSheetStyle = {
  position: "relative",
  isolation: "isolate",
  contain: "layout style",
  width: "100%",
  maxWidth: "560px",
  maxHeight: "min(76%, 700px)",
  backgroundColor: "#0e0f13",
  borderRadius: "24px 24px 0 0",
  display: "flex",
  flexDirection: "column",
  boxSizing: "border-box",
  overflow: "hidden",
  transform: "translate3d(0, 0, 0)",
  backfaceVisibility: "hidden",
  WebkitBackfaceVisibility: "hidden",
  boxShadow: "0 -6px 24px rgba(0, 0, 0, 0.28)"
};

const commentFrostedHeaderStyle = {
  position: "relative",
  zIndex: 2,
  backgroundColor: "rgba(14, 15, 19, 0.96)",
  borderBottom: "none",
  flexShrink: 0
};

const dragHandleWrapper = {
  width: "100%",
  display: "flex",
  justifyContent: "center",
  paddingTop: "8px",
  paddingBottom: "2px",
  flexShrink: 0
};

const dragHandlePill = {
  width: "36px",
  height: "3.5px",
  borderRadius: "9999px",
  backgroundColor: "rgba(255, 255, 255, 0.18)"
};

const commentHeaderWrapperStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "3px 14px 8px 16px",
  flexShrink: 0
};

const commentHeaderTitleStyle = {
  margin: 0,
  fontFamily: "inherit",
  fontSize: "16px",
  fontWeight: 700,
  color: "#f4f4f5",
  letterSpacing: "-0.02em"
};

const closeBottomSheetBtnStyle = {
  width: "40px",
  height: "40px",
  borderRadius: "50%",
  backgroundColor: "#16181e",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  transition: "opacity 0.15s ease",
  flexShrink: 0,
  touchAction: "manipulation"
};

const commentsListStyle = {
  position: "relative",
  zIndex: 1,
  backgroundColor: "transparent",
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  padding: "6px 16px 12px 16px",
  display: "flex",
  flexDirection: "column",
  gap: "12px",
  willChange: "scroll-position",
  overscrollBehavior: "contain",
  overscrollBehaviorY: "contain",
  WebkitOverflowScrolling: "touch",
  touchAction: "pan-y"
};

const emptyCommentsStateStyle = {
  flex: 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "16px 12px"
};

const emptyCommentsPillStyle = {
  padding: "10px 16px",
  borderRadius: "9999px",
  backgroundColor: "#14161b",
  color: "#8e929c",
  fontSize: "13px",
  textAlign: "center"
};

const commentItemStyle = {
  display: "flex",
  gap: "10px",
  alignItems: "flex-start"
};

const commentAvatarStyle = {
  width: "30px",
  height: "30px",
  borderRadius: "50%",
  objectFit: "cover",
  flexShrink: 0,
  border: "none",
  backgroundColor: "#16181e",
  cursor: "pointer",
  marginTop: "1px"
};

const commentContentWrapper = {
  display: "flex",
  flexDirection: "column",
  flex: 1,
  minWidth: 0
};

const commentAuthorRowStyle = {
  display: "flex",
  alignItems: "center",
  gap: "6px",
  flexWrap: "wrap",
  lineHeight: 1.2
};

const commentDisplayNameStyle = {
  fontSize: "12.5px",
  fontWeight: "600",
  color: "#f4f4f5",
  letterSpacing: "-0.01em"
};

const creatorPillStyle = {
  fontSize: "9.5px",
  fontWeight: "700",
  color: "#d1d5db",
  backgroundColor: "#1a1d24",
  border: "none",
  padding: "1.5px 7px",
  borderRadius: "9999px",
  letterSpacing: "0.02em"
};

const youTagStyle = {
  fontSize: "10px",
  fontWeight: "600",
  color: "#9ca3af"
};

const commentBubbleTextStyle = {
  fontSize: "13.5px",
  color: "#e4e4e7",
  margin: 0,
  lineHeight: "1.42",
  whiteSpace: "pre-wrap",
  wordBreak: "break-word"
};

const commentDeleteBtnStyle = {
  background: "none",
  border: "none",
  color: "#71717a",
  cursor: "pointer",
  minWidth: "34px",
  minHeight: "32px",
  padding: "4px 6px",
  borderRadius: "9999px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  opacity: 0.78,
  WebkitTapHighlightColor: "transparent"
};

const composerBottomWrapperStyle = {
  position: "relative",
  zIndex: 2,
  display: "flex",
  flexDirection: "column",
  width: "100%",
  boxSizing: "border-box",
  padding: "8px 0 max(12px, env(safe-area-inset-bottom)) 0",
  backgroundColor: "#0e0f13",
  borderTop: "none",
  flexShrink: 0
};

const stickerTrayCardStyle = {
  margin: "0 12px 8px 12px",
  padding: "12px",
  borderRadius: "24px",
  backgroundColor: "#14161c",
  border: "1px solid rgba(255, 255, 255, 0.07)",
  boxShadow: "0 6px 20px rgba(0, 0, 0, 0.26)"
};

const stickerTrayHeaderStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  marginBottom: "8px",
  padding: "0 4px"
};

const stickerTrayTitleStyle = {
  fontSize: "11px",
  fontWeight: "600",
  color: "#8e929c",
  letterSpacing: "0.08em"
};

const stickerTrayCloseBtnStyle = {
  background: "none",
  border: "none",
  color: "#8e929c",
  cursor: "pointer",
  width: "34px",
  height: "34px",
  borderRadius: "50%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 0
};

const quickEmojiRowStyle = {
  display: "flex",
  justifyContent: "space-between",
  gap: "6px",
  paddingBottom: "10px",
  marginBottom: "8px",
  borderBottom: "none"
};

const quickEmojiBtnStyle = {
  flex: 1,
  minWidth: 0,
  height: "36px",
  borderRadius: "9999px",
  border: "none",
  backgroundColor: "#1b1e26",
  fontSize: "19px",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const stickerGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(4, 1fr)",
  gap: "8px",
  maxHeight: "170px",
  overflowY: "auto"
};

const stickerBtnStyle = {
  height: "52px",
  borderRadius: "16px",
  border: "none",
  backgroundColor: "#1b1e26",
  fontSize: "30px",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const composerCapsuleRowStyle = {
  width: "100%",
  minWidth: 0,
  boxSizing: "border-box",
  padding: "0 12px",
  display: "flex",
  alignItems: "flex-end",
  gap: "8px"
};

const composerCapsuleStyle = {
  flex: 1,
  minWidth: 0,
  maxWidth: "100%",
  minHeight: "52px",
  borderRadius: "9999px",
  backgroundColor: "#16181e",
  border: "none",
  display: "flex",
  alignItems: "flex-end",
  padding: "4px 8px",
  gap: "4px",
  boxSizing: "border-box",
  overflow: "hidden"
};

const composerIconBtnStyle = {
  width: "42px",
  height: "42px",
  borderRadius: "50%",
  border: "none",
  background: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  flexShrink: 0,
  touchAction: "manipulation"
};

const composerTextareaStyle = {
  flex: 1,
  minWidth: 0,
  width: "100%",
  maxWidth: "100%",
  minHeight: "44px",
  maxHeight: "128px",
  backgroundColor: "transparent",
  color: "#f4f4f5",
  border: "none",
  padding: "10px 6px",
  fontSize: "15.5px",
  outline: "none",
  resize: "none",
  lineHeight: "1.4",
  fontFamily: "inherit",
  boxSizing: "border-box"
};

const replyingBannerStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  margin: "0 12px 8px 12px",
  padding: "6px 10px 6px 14px",
  borderRadius: "9999px",
  backgroundColor: "#16181e",
  border: "none"
};

const replyingBannerTextStyle = {
  fontSize: "12px",
  color: "#9ca3af"
};

const cancelReplyBtnStyle = {
  background: "none",
  border: "none",
  cursor: "pointer",
  width: "32px",
  height: "32px",
  borderRadius: "50%",
  padding: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const commentActionRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  marginTop: "2px",
  width: "100%"
};

const commentActionLeftStyle = {
  display: "flex",
  alignItems: "center",
  gap: "12px"
};

const commentActionRightStyle = {
  display: "flex",
  alignItems: "center",
  gap: "2px"
};

const commentDateStyle = { 
  fontSize: "11px", 
  color: "#71717a", 
  fontWeight: "400" 
};

const commentReplyBtnStyle = {
  background: "none",
  border: "none",
  minHeight: "32px",
  padding: "4px 6px 4px 0",
  fontSize: "12px",
  fontWeight: "600",
  color: "#8e929c",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  transition: "color 0.15s ease"
};

const commentLikeBtnStyle = {
  background: "none",
  border: "none",
  minWidth: "38px",
  minHeight: "34px",
  padding: "4px 7px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "5px",
  cursor: "pointer",
  color: "#71717a",
  borderRadius: "9999px",
  WebkitTapHighlightColor: "transparent"
};

const commentDislikeBtnStyle = {
  background: "none",
  border: "none",
  minWidth: "36px",
  minHeight: "34px",
  padding: "4px 6px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  color: "#71717a",
  borderRadius: "9999px",
  WebkitTapHighlightColor: "transparent"
};

const replyLikeBtnStyle = {
  ...commentLikeBtnStyle,
  minWidth: "34px",
  minHeight: "32px",
  padding: "3px 6px"
};

const replyDislikeBtnStyle = {
  ...commentDislikeBtnStyle,
  minWidth: "32px",
  minHeight: "32px",
  padding: "3px 5px"
};

// ─── SEARCH PHRASE STYLES (UNBOXED) ──────────────────────────────────────────

const searchPhraseRowStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  margin: "2px 16px 2px 16px",
  padding: "2px 0",
  background: "none",
  backgroundColor: "transparent",
  border: "none",
  cursor: "pointer",
  userSelect: "none",
  width: "fit-content"
};

const searchPhraseLabelStyle = {
  fontSize: "12px",
  color: "rgba(120, 178, 224, 0.72)",
  fontWeight: "500"
};

const searchPhraseDotStyle = {
  fontSize: "12px",
  color: "rgba(120, 178, 224, 0.45)"
};

const searchPhraseTextStyle = {
  fontSize: "12.5px",
  fontWeight: "600",
  color: "var(--atelier-calm-blue, #78b2e0)",
  letterSpacing: "-0.01em",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  transition: "text-decoration 0.15s ease"
};

// ─── STACKED REPLIES & THREAD STYLES ─────────────────────────────────────────

const commentItemContainerStyle = {
  display: "flex",
  flexDirection: "column",
  paddingBottom: "6px",
  borderBottom: "none"
};

const repliesWrapperStyle = {
  marginTop: "4px",
  marginLeft: "40px"
};

const repliesToggleRowStyle = {
  display: "flex",
  alignItems: "center",
  gap: "7px",
  marginTop: "2px"
};

const repliesLineDecorator = {
  width: "18px",
  height: "1px",
  backgroundColor: "rgba(255, 255, 255, 0.14)"
};

const repliesToggleBtnStyle = {
  background: "none",
  border: "none",
  minHeight: "28px",
  padding: "2px 6px",
  borderRadius: "9999px",
  fontSize: "11.5px",
  fontWeight: "600",
  color: "#8e929c",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  gap: "5px",
  transition: "color 0.15s ease"
};

const repliesThreadContainerStyle = {
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  marginTop: "6px",
  paddingLeft: "10px",
  marginLeft: "2px",
  borderLeft: "1px solid rgba(255, 255, 255, 0.1)"
};

const replyItemStyle = {
  display: "flex",
  gap: "8px",
  alignItems: "flex-start"
};

const replyAvatarStyle = {
  width: "22px",
  height: "22px",
  borderRadius: "50%",
  objectFit: "cover",
  flexShrink: 0,
  border: "none",
  backgroundColor: "#16181e",
  cursor: "pointer",
  marginTop: "1px"
};

const repliesBottomHideRowStyle = {
  display: "flex",
  alignItems: "center",
  gap: "7px",
  paddingTop: "2px"
};