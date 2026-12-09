import { useState, useEffect, useCallback, useRef } from "react";

// 🟢 IMPORT YOUR CENTRAL CONFIG
import { APP_CONFIG } from "../config";
import { getAuthAndViewerHeaders } from "../utils/viewer";
import { warmGalleryThumbnails, scheduleIdlePrefetch } from "../utils/galleryPrefetch";
import { trackEvent } from "../utils/behaviorTracker";

const CACHE_TTL_MS = 3 * 60 * 1000;
const MAX_FEED_CACHE_ENTRIES = 12;
const videosFeedMemoryCache = new Map();

function readFeedCache(key) {
  const entry = videosFeedMemoryCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) {
    videosFeedMemoryCache.delete(key);
    return null;
  }
  return entry;
}

function writeFeedCache(key, entry) {
  if (!key) return;
  if (videosFeedMemoryCache.size >= MAX_FEED_CACHE_ENTRIES && !videosFeedMemoryCache.has(key)) {
    const oldestKey = videosFeedMemoryCache.keys().next().value;
    if (oldestKey) videosFeedMemoryCache.delete(oldestKey);
  }
  videosFeedMemoryCache.set(key, { ...entry, ts: Date.now() });
}

function mergeUniqueVideos(prevList, nextList, isNew) {
  const combined = isNew ? nextList : [...prevList, ...nextList];
  const uniqueMap = new Map();
  for (const v of combined) {
    uniqueMap.set(`${v.chat_id}:${v.message_id}`, v);
  }
  return Array.from(uniqueMap.values());
}

function buildVideosUrl(currentCategory, targetPage, limit, seed) {
  if (currentCategory === "likes") {
    if (!localStorage.getItem("token")) return null;
    return `${APP_CONFIG.apiUrl}/api/interactions/liked?page=${targetPage}&limit=${limit}`;
  }
  if (currentCategory === "saved") {
    if (!localStorage.getItem("token")) return null;
    return `${APP_CONFIG.apiUrl}/api/interactions/saved?page=${targetPage}&limit=${limit}`;
  }
  if (currentCategory === "reposts") {
    if (!localStorage.getItem("token")) return null;
    return `${APP_CONFIG.apiUrl}/api/interactions/reposts?page=${targetPage}&limit=${limit}`;
  }
  if (currentCategory === "history") {
    return `${APP_CONFIG.apiUrl}/api/interactions/history?page=${targetPage}&limit=${limit}`;
  }

  let url = `${APP_CONFIG.apiUrl}/api/videos?page=${targetPage}&limit=${limit}&category=${currentCategory}`;
  if (currentCategory === "trends" || currentCategory.startsWith("trends")) {
    if (!url.includes("sort=")) url += `&sort=trending`;
  } else if (currentCategory === "premium" || url.includes("sort=random") || url.includes("sort=for_you")) {
    if (!url.includes("seed=")) {
      url += url.includes("sort=") ? `&seed=${seed}` : `&sort=for_you&seed=${seed}`;
    }
  }
  return url;
}

export function useVideos(currentCategory, limit = 12, enabled = true) {
  const fetchKey = `${currentCategory}:${limit}`;
  const initialCached = readFeedCache(fetchKey);

  const [videos, setVideos] = useState(() => initialCached?.videos || []);
  const [sidebarSuggestions, setSidebarSuggestions] = useState(() => initialCached?.sidebarSuggestions || []);
  const [page, setPage] = useState(() => initialCached?.page || 1);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(() => (initialCached ? Boolean(initialCached.hasMore) : true));

  const isFetching = useRef(false);
  const initializedKeyRef = useRef(initialCached ? fetchKey : null);
  const hasInitialFetchedRef = useRef(Boolean(initialCached));
  const sessionSeed = useRef(initialCached?.seed || Math.random().toString(36).substring(7));
  const activeKeyRef = useRef(fetchKey);
  const prefetchedNextRef = useRef(null);
  const prefetchPromiseRef = useRef(null);
  const cancelIdlePrefetchRef = useRef(null);

  activeKeyRef.current = fetchKey;

  const clearPrefetchBuffer = useCallback(() => {
    if (cancelIdlePrefetchRef.current) {
      cancelIdlePrefetchRef.current();
      cancelIdlePrefetchRef.current = null;
    }
    prefetchedNextRef.current = null;
    prefetchPromiseRef.current = null;
  }, []);

  /**
   * Silently pre-fetches the next page into memory and warms its thumbnails during browser idle time,
   * allowing the subsequent loadMore() call to flush in 0ms with zero spinner wait.
   */
  const scheduleNextPagePrefetch = useCallback((nextPage, keySnapshot, seedSnapshot) => {
    if (cancelIdlePrefetchRef.current) {
      cancelIdlePrefetchRef.current();
      cancelIdlePrefetchRef.current = null;
    }
    if (!enabled || nextPage < 2) return;
    if (
      prefetchedNextRef.current &&
      prefetchedNextRef.current.fetchKey === keySnapshot &&
      prefetchedNextRef.current.page === nextPage
    ) {
      return;
    }

    cancelIdlePrefetchRef.current = scheduleIdlePrefetch(() => {
      if (activeKeyRef.current !== keySnapshot) return;
      const url = buildVideosUrl(currentCategory, nextPage, limit, seedSnapshot);
      if (!url) return;

      const reqPromise = fetch(url, { headers: getAuthAndViewerHeaders() })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (activeKeyRef.current !== keySnapshot || !Array.isArray(data?.videos)) return null;
          const nextHasMore = data.hasMore !== undefined ? Boolean(data.hasMore) : data.videos.length >= limit;
          const buffered = {
            fetchKey: keySnapshot,
            page: nextPage,
            videos: data.videos,
            hasMore: nextHasMore
          };
          prefetchedNextRef.current = buffered;
          warmGalleryThumbnails(data.videos, { limit: 24 });
          return buffered;
        })
        .catch(() => null)
        .finally(() => {
          if (prefetchPromiseRef.current?.page === nextPage && prefetchPromiseRef.current?.fetchKey === keySnapshot) {
            prefetchPromiseRef.current = null;
          }
        });

      prefetchPromiseRef.current = { fetchKey: keySnapshot, page: nextPage, promise: reqPromise };
    }, 500);
  }, [currentCategory, limit, enabled]);

  const fetchData = useCallback(async (targetPage, isNew) => {
    if (isFetching.current) return;

    const keySnapshot = `${currentCategory}:${limit}`;
    const seedSnapshot = sessionSeed.current;
    const url = buildVideosUrl(currentCategory, targetPage, limit, seedSnapshot);

    if (!url) {
      setVideos([]);
      setHasMore(false);
      setLoading(false);
      setLoadingMore(false);
      return;
    }

    isFetching.current = true;
    if (isNew) {
      setLoading(true);
    } else {
      setLoadingMore(true);
    }

    try {
      const res = await fetch(url, { headers: getAuthAndViewerHeaders() });
      const data = await res.json();

      if (activeKeyRef.current !== keySnapshot) return;

      if (Array.isArray(data?.videos)) {
        const nextHasMore = data.hasMore !== undefined ? Boolean(data.hasMore) : data.videos.length >= limit;
        const nextPageNum = targetPage + 1;

        setVideos((prev) => {
          const merged = mergeUniqueVideos(prev, data.videos, isNew);
          writeFeedCache(keySnapshot, {
            videos: merged,
            sidebarSuggestions: isNew && Array.isArray(data.suggestions) ? data.suggestions : sidebarSuggestions,
            page: nextPageNum,
            hasMore: nextHasMore,
            seed: seedSnapshot
          });
          return merged;
        });

        if (isNew && Array.isArray(data.suggestions)) {
          setSidebarSuggestions(data.suggestions);
        }

        setHasMore(nextHasMore);
        setPage(nextPageNum);
        if (!isNew && targetPage >= 2) {
          trackEvent("feed_depth", {
            event_category: "discovery",
            target_type: "home",
            target_id: String(currentCategory || "home"),
            value_num: targetPage,
          });
        }

        // Immediately warm decoded thumbnails for this batch and pre-buffer the next page
        warmGalleryThumbnails(data.videos, { limit: 24 });
        if (nextHasMore) {
          scheduleNextPagePrefetch(nextPageNum, keySnapshot, seedSnapshot);
        }
      }
    } catch (err) {
      console.error("Fetch Error:", err);
    } finally {
      setLoading(false);
      setLoadingMore(false);
      isFetching.current = false;
    }
  }, [currentCategory, limit, scheduleNextPagePrefetch, sidebarSuggestions]);

  // Initial Load Effect (0ms cache hydration on revisit + deferred tab activation)
  useEffect(() => {
    if (initializedKeyRef.current !== fetchKey) {
      initializedKeyRef.current = fetchKey;
      clearPrefetchBuffer();
      isFetching.current = false;

      const cached = readFeedCache(fetchKey);
      if (cached && cached.videos.length > 0) {
        hasInitialFetchedRef.current = true;
        sessionSeed.current = cached.seed || Math.random().toString(36).substring(7);
        setVideos(cached.videos);
        setSidebarSuggestions(cached.sidebarSuggestions || []);
        setPage(cached.page || 2);
        setHasMore(Boolean(cached.hasMore));
        setLoading(false);
        setLoadingMore(false);
        warmGalleryThumbnails(cached.videos, { limit: 18 });
        if (cached.hasMore) {
          scheduleNextPagePrefetch(cached.page || 2, fetchKey, sessionSeed.current);
        }
      } else {
        hasInitialFetchedRef.current = false;
        setHasMore(true);
        setVideos([]);
        setSidebarSuggestions([]);
        setPage(1);
        setLoadingMore(false);
        sessionSeed.current = Math.random().toString(36).substring(7);
      }
    }

    if (enabled && !hasInitialFetchedRef.current) {
      hasInitialFetchedRef.current = true;
      fetchData(1, true);
    }
  }, [fetchKey, enabled, fetchData, clearPrefetchBuffer, scheduleNextPagePrefetch]);

  useEffect(() => clearPrefetchBuffer, [clearPrefetchBuffer]);

  useEffect(() => {
    const handleNotInterested = (e) => {
      const targetId = String(e.detail?.message_id || e.detail?.id || "");
      if (!targetId) return;
      setVideos((prev) => {
        const next = prev.filter((v) => String(v.message_id || v.id) !== targetId);
        const existing = readFeedCache(activeKeyRef.current);
        if (existing) writeFeedCache(activeKeyRef.current, { ...existing, videos: next });
        return next;
      });
    };
    const handleHistoryCleared = () => {
      if (currentCategory === "history") {
        videosFeedMemoryCache.delete(activeKeyRef.current);
        setVideos([]);
        setHasMore(false);
      }
    };
    const handleRepostChanged = (e) => {
      const { message_id, reposted, reposts_count, video } = e.detail || {};
      const targetId = String(message_id || "");
      if (!targetId) return;

      if (currentCategory === "reposts") {
        if (!reposted) {
          setVideos((prev) => prev.filter((v) => String(v.message_id || "") !== targetId));
        } else if (video) {
          setVideos((prev) => {
            const exists = prev.some((v) => String(v.message_id || "") === targetId);
            if (exists) {
              return prev.map((v) =>
                String(v.message_id || "") === targetId
                  ? { ...v, is_reposted: true, reposts_count: typeof reposts_count === "number" ? reposts_count : v.reposts_count }
                  : v
              );
            }
            return [{ ...video, is_reposted: true, reposts_count: typeof reposts_count === "number" ? reposts_count : Number(video.reposts_count || 0) }, ...prev];
          });
        }
      } else {
        setVideos((prev) =>
          prev.map((v) =>
            String(v.message_id || "") === targetId
              ? {
                  ...v,
                  is_reposted: Boolean(reposted),
                  reposts_count: typeof reposts_count === "number" ? reposts_count : v.reposts_count
                }
              : v
          )
        );
      }
    };
    window.addEventListener("videoNotInterested", handleNotInterested);
    window.addEventListener("watchHistoryCleared", handleHistoryCleared);
    window.addEventListener("videoRepostChanged", handleRepostChanged);
    return () => {
      window.removeEventListener("videoNotInterested", handleNotInterested);
      window.removeEventListener("watchHistoryCleared", handleHistoryCleared);
      window.removeEventListener("videoRepostChanged", handleRepostChanged);
    };
  }, [currentCategory]);

  const loadMore = useCallback(async () => {
    if (loading || loadingMore || isFetching.current || !hasMore) return;

    const keySnapshot = activeKeyRef.current;
    const seedSnapshot = sessionSeed.current;

    // 1. Instant 0ms flush if next page is already pre-buffered in memory
    const buffered = prefetchedNextRef.current;
    if (buffered && buffered.fetchKey === keySnapshot && buffered.page === page) {
      prefetchedNextRef.current = null;
      const nextPageNum = page + 1;
      setVideos((prev) => {
        const merged = mergeUniqueVideos(prev, buffered.videos, false);
        writeFeedCache(keySnapshot, {
          videos: merged,
          sidebarSuggestions,
          page: nextPageNum,
          hasMore: buffered.hasMore,
          seed: seedSnapshot
        });
        return merged;
      });
      setHasMore(buffered.hasMore);
      setPage(nextPageNum);
      if (buffered.hasMore) {
        scheduleNextPagePrefetch(nextPageNum, keySnapshot, seedSnapshot);
      }
      return;
    }

    // 2. Join an already-running background prefetch rather than firing a duplicate request
    if (
      prefetchPromiseRef.current &&
      prefetchPromiseRef.current.fetchKey === keySnapshot &&
      prefetchPromiseRef.current.page === page
    ) {
      isFetching.current = true;
      setLoadingMore(true);
      try {
        const resolved = await prefetchPromiseRef.current.promise;
        if (activeKeyRef.current !== keySnapshot) return;
        if (resolved) {
          prefetchedNextRef.current = null;
          const nextPageNum = page + 1;
          setVideos((prev) => {
            const merged = mergeUniqueVideos(prev, resolved.videos, false);
            writeFeedCache(keySnapshot, {
              videos: merged,
              sidebarSuggestions,
              page: nextPageNum,
              hasMore: resolved.hasMore,
              seed: seedSnapshot
            });
            return merged;
          });
          setHasMore(resolved.hasMore);
          setPage(nextPageNum);
          if (resolved.hasMore) {
            scheduleNextPagePrefetch(nextPageNum, keySnapshot, seedSnapshot);
          }
          return;
        }
      } finally {
        setLoadingMore(false);
        isFetching.current = false;
      }
    }

    // 3. Fallback direct network fetch
    await fetchData(page, false);
  }, [loading, loadingMore, hasMore, page, fetchData, scheduleNextPagePrefetch, sidebarSuggestions]);

  const refresh = useCallback(async () => {
    clearPrefetchBuffer();
    videosFeedMemoryCache.delete(activeKeyRef.current);
    sessionSeed.current = Math.random().toString(36).substring(7);
    isFetching.current = false;
    await fetchData(1, true);
  }, [clearPrefetchBuffer, fetchData]);

  return {
    videos,
    sidebarSuggestions,
    loading,
    loadingMore,
    hasMore,
    loadMore,
    refresh
  };
}
