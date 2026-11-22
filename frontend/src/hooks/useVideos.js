import { useState, useEffect, useCallback, useRef } from "react";

// 🟢 IMPORT YOUR CENTRAL CONFIG
import { APP_CONFIG } from "../config"; 
import { getAuthAndViewerHeaders } from "../utils/viewer";

export function useVideos(currentCategory, limit = 12, enabled = true) {
  const [videos, setVideos] = useState([]);
  const [sidebarSuggestions, setSidebarSuggestions] = useState([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const isFetching = useRef(false);
  const initializedKeyRef = useRef(null);
  const hasInitialFetchedRef = useRef(false);
  const sessionSeed = useRef(Math.random().toString(36).substring(7));

  const fetchData = useCallback(async (targetPage, isNew) => {
    if (isFetching.current) return;
    
    isFetching.current = true;
    setLoading(true);

    try {
      let url;
      const headers = getAuthAndViewerHeaders();
      if (currentCategory === "likes") {
        const token = localStorage.getItem("token");
        if (!token) {
          setVideos([]);
          setHasMore(false);
          setLoading(false);
          isFetching.current = false;
          return;
        }
        url = `${APP_CONFIG.apiUrl}/api/interactions/liked?page=${targetPage}&limit=${limit}`;
      } else if (currentCategory === "saved") {
        const token = localStorage.getItem("token");
        if (!token) {
          setVideos([]);
          setHasMore(false);
          setLoading(false);
          isFetching.current = false;
          return;
        }
        url = `${APP_CONFIG.apiUrl}/api/interactions/saved?page=${targetPage}&limit=${limit}`;
      } else if (currentCategory === "reposts") {
        const token = localStorage.getItem("token");
        if (!token) {
          setVideos([]);
          setHasMore(false);
          setLoading(false);
          isFetching.current = false;
          return;
        }
        url = `${APP_CONFIG.apiUrl}/api/interactions/reposts?page=${targetPage}&limit=${limit}`;
      } else if (currentCategory === "history") {
        url = `${APP_CONFIG.apiUrl}/api/interactions/history?page=${targetPage}&limit=${limit}`;
      } else {
        url = `${APP_CONFIG.apiUrl}/api/videos?page=${targetPage}&limit=${limit}&category=${currentCategory}`;
        
        if (currentCategory === "trends" || currentCategory.startsWith("trends")) {
          if (!url.includes("sort=")) url += `&sort=trending`;
        } else if (currentCategory === "premium" || url.includes("sort=random") || url.includes("sort=for_you")) {
          if (!url.includes("seed=")) {
            const sep = url.includes("sort=") ? `&seed=${sessionSeed.current}` : `&sort=for_you&seed=${sessionSeed.current}`;
            url += sep;
          }
        }
      }
      
      const res = await fetch(url, { headers });
      const data = await res.json();
      
      if (data?.videos) {
        setVideos(prev => {
          const combined = isNew ? data.videos : [...prev, ...data.videos];
          const uniqueMap = new Map();
          combined.forEach(v => uniqueMap.set(`${v.chat_id}:${v.message_id}`, v));
          return Array.from(uniqueMap.values());
        });

        if (isNew && Array.isArray(data.suggestions)) {
          setSidebarSuggestions(data.suggestions);
        }
        
        // If the server couldn't fill the limit, we hit the end!
        if (data.videos.length < limit) {
            setHasMore(false);
        } else {
            setHasMore(true);
        }
        setPage(targetPage + 1);
      }
    } catch (err) { 
      console.error("Fetch Error:", err); 
    } finally { 
      setLoading(false); 
      isFetching.current = false; 
    }
  }, [currentCategory, limit]);

  // Initial Load Effect (LOOP PROOF + optional deferred tab activation)
  useEffect(() => {
    const fetchKey = `${currentCategory}:${limit}`;
    if (initializedKeyRef.current !== fetchKey) {
      initializedKeyRef.current = fetchKey;
      hasInitialFetchedRef.current = false;
      isFetching.current = false;
      setHasMore(true);
      setVideos([]);
      setSidebarSuggestions([]);
      setPage(1);
      sessionSeed.current = Math.random().toString(36).substring(7);
    }

    if (enabled && !hasInitialFetchedRef.current) {
      hasInitialFetchedRef.current = true;
      fetchData(1, true);
    }
  }, [currentCategory, limit, enabled, fetchData]);

  useEffect(() => {
    const handleNotInterested = (e) => {
      const targetId = String(e.detail?.message_id || e.detail?.id || "");
      if (!targetId) return;
      setVideos((prev) => prev.filter((v) => String(v.message_id || v.id) !== targetId));
    };
    const handleHistoryCleared = () => {
      if (currentCategory === "history") {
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

  return { 
    videos, 
    sidebarSuggestions, 
    loading, 
    hasMore,
    loadMore: () => {
        if (!loading && hasMore) fetchData(page, false);
    },
    refresh: async () => {
        isFetching.current = false;
        await fetchData(1, true);
    }
  };
}