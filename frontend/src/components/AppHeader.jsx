import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Search, X, ArrowLeft, Flame, TrendingUp, Play, Clock, Users, Bell } from "lucide-react";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import StoryAvatar from "./StoryAvatar";
import DiscoverCreatorsSection from "./DiscoverCreatorsSection";

// 🟢 IMPORT YOUR CENTRAL CONFIG
import { APP_CONFIG } from "../config";
import { getPostDisplayName } from "../utils/date";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { useScrollLock } from "../utils/scrollLock";
import { getAuthAndViewerHeaders } from "../utils/viewer";
import { promptLogin } from "../utils/toast";

export default function AppHeader({ 
  isDesktop, searchTerm, setSearchTerm, 
  user, onProfileClick, 
  suggestions = [],
  onVideoClick,
  onCreatorClick,
  onSearchSubmit,
  tab = "home"
}) {
  const [isSearchOpen, setIsSearchOpen] = useState(() => {
    const state = typeof window !== "undefined" ? window.history.state : null;
    const currentTab = state?.tab || (typeof window !== "undefined" && window.location.search.includes("tab=explore") ? "explore" : "home");
    return Boolean(
      state?.searchOpen &&
      !state?.creatorProfile &&
      !state?.videoPlayer &&
      !state?.storyPlayer &&
      (!tab || currentTab === tab)
    );
  });
  const isLoggedIn = user && (user.id || user.email);

  const overlayContentRef = useRef(null);
  const searchScrollPosRef = useRef(0);

  const [searchResults, setSearchResults] = useState([]);
  const [searchCreators, setSearchCreators] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSubmittedSearch, setHasSubmittedSearch] = useState(false);
  
  const [searchPage, setSearchPage] = useState(1);
  const [hasMoreResults, setHasMoreResults] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const [recentSearches, setRecentSearches] = useState(() => {
    try {
      const saved = localStorage.getItem("recent_searches");
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });
  const [liveTrendingKeywords, setLiveTrendingKeywords] = useState(APP_CONFIG.searchKeywords || []);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(() =>
    typeof window !== "undefined" ? Number(window.__unreadNotificationsCount || 0) : 0
  );

  useEffect(() => {
    const onNotifChanged = (e) => {
      setUnreadNotificationsCount(Number(e?.detail?.unreadCount ?? window.__unreadNotificationsCount ?? 0));
    };
    window.addEventListener("notificationsUnreadChanged", onNotifChanged);
    return () => window.removeEventListener("notificationsUnreadChanged", onNotifChanged);
  }, []);

  useEffect(() => {
    if (!isSearchOpen) return;
    fetch(`${APP_CONFIG.apiUrl}/api/search/suggestions?q=${encodeURIComponent(searchTerm || "")}`, {
      headers: getAuthAndViewerHeaders()
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        if (Array.isArray(data.trending) && data.trending.length > 0) {
          setLiveTrendingKeywords(data.trending.map((t) => String(t).replace(/^#/, "")));
        }
        if (Array.isArray(data.recent) && data.recent.length > 0 && recentSearches.length === 0) {
          setRecentSearches(data.recent);
          try { localStorage.setItem("recent_searches", JSON.stringify(data.recent)); } catch {}
        }
      })
      .catch(() => {});
  }, [isSearchOpen]);

  const isSearchOpenRef = useRef(false);
  useEffect(() => {
    isSearchOpenRef.current = isSearchOpen;
  }, [isSearchOpen]);

  const handleOpenSearch = () => {
    setIsSearchOpen(true);
    isSearchOpenRef.current = true;
    const currentState = window.history.state || {};
    if (currentState.commentModal) {
      window.history.replaceState(
        { ...currentState, commentModal: false, videoPlayer: false, searchOpen: true },
        document.title
      );
    } else if (!currentState.searchOpen) {
      window.history.pushState(
        { ...(window.history.state || {}), searchOpen: true, videoPlayer: false },
        document.title
      );
    }
  };

  const handleCloseSearch = () => {
    isSearchOpenRef.current = false;
    setIsSearchOpen(false);
    window.dispatchEvent(new CustomEvent("searchModalClosed"));
    if (window.history.state?.searchOpen) {
      window.history.back();
    }
  };

  useEffect(() => {
    const handleSearchPopState = (event) => {
      const state = event.state || {};
      const currentTab = window.__activeTab || state.tab || (window.location.search.includes("tab=explore") ? "explore" : "home");

      if (state.searchOpen && !state.creatorProfile && !state.videoPlayer && !state.storyPlayer) {
        if (!isSearchOpenRef.current && (!tab || currentTab === tab)) {
          isSearchOpenRef.current = true;
          setIsSearchOpen(true);
        }
      } else {
        if (isSearchOpenRef.current) {
          isSearchOpenRef.current = false;
          setIsSearchOpen(false);
          window.dispatchEvent(new CustomEvent("searchModalClosed"));
        }
      }
    };

    window.addEventListener("popstate", handleSearchPopState);
    return () => window.removeEventListener("popstate", handleSearchPopState);
  }, [tab]);

  useEffect(() => {
    if (isSearchOpen && overlayContentRef.current && searchScrollPosRef.current > 0) {
      overlayContentRef.current.scrollTop = searchScrollPosRef.current;
    }
  }, [isSearchOpen]);

  useEffect(() => {
    const handleOpenSearchModal = (e) => {
      const currentState = window.history.state || {};
      const currentTab = window.__activeTab || currentState.tab || (window.location.search.includes("tab=explore") ? "explore" : "home");
      if (!tab || currentTab === tab) {
        if (e?.detail?.query) {
          setSearchTerm(e.detail.query);
        }
        handleOpenSearch();
      }
    };
    window.addEventListener("openSearchModal", handleOpenSearchModal);
    return () => window.removeEventListener("openSearchModal", handleOpenSearchModal);
  }, [tab]);

  useScrollLock(Boolean(isSearchOpen));

  useEffect(() => {
    if (!searchTerm.trim()) {
      setSearchResults([]);
      setSearchCreators([]);
      setIsSearching(false);
      setHasMoreResults(false);
      setHasSubmittedSearch(false); 
      return;
    }

    setIsSearching(true);
    setSearchPage(1); 

    const delayDebounceFn = setTimeout(async () => {
      try {
        const res = await fetch(`${APP_CONFIG.apiUrl}/api/search?q=${encodeURIComponent(searchTerm)}&page=1&limit=15`, {
          headers: getAuthAndViewerHeaders()
        });
        if (res.ok) {
          const data = await res.json();
          setSearchResults(data.videos || []);
          setSearchCreators(data.creators || []);
          setHasMoreResults(data.hasMore);
        }
      } catch (err) {
        console.error("Search fetch failed", err);
      } finally {
        setIsSearching(false);
      }
    }, 400); 

    return () => clearTimeout(delayDebounceFn);
  }, [searchTerm]);

  const loadMoreResults = async () => {
    if (isLoadingMore || !hasMoreResults) return;
    
    setIsLoadingMore(true);
    const nextPage = searchPage + 1;
    
    try {
      // 🟢 THE FIX: Use dynamic API URL
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/search?q=${encodeURIComponent(searchTerm)}&page=${nextPage}&limit=15`);
      if (res.ok) {
        const data = await res.json();
        setSearchResults(prev => {
          const combined = [...prev, ...(data.videos || [])];
          const uniqueMap = new Map();
          combined.forEach(v => uniqueMap.set(v.message_id, v));
          return Array.from(uniqueMap.values());
        });
        setHasMoreResults(data.hasMore);
        setSearchPage(nextPage);
      }
    } catch (err) {
      console.error("Load more search failed", err);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleKeywordClick = (keyword) => {
    const term = (keyword || "").trim();
    if (!term) return;
    setSearchTerm(term);
    saveSearchHistory(term);
    setHasSubmittedSearch(true);
    if (typeof onSearchSubmit === 'function') {
      onSearchSubmit(term);
    }
  };

  const saveSearchHistory = (term) => {
    if (!term.trim()) return;
    const currentTerm = term.trim();
    const updatedSearches = [currentTerm, ...recentSearches.filter(s => s !== currentTerm)].slice(0, 5);
    setRecentSearches(updatedSearches);
    localStorage.setItem("recent_searches", JSON.stringify(updatedSearches));
  };

  const handleSearchSubmit = () => {
    const term = (searchTerm || "").trim();
    if (term) {
      saveSearchHistory(term);
      setHasSubmittedSearch(true);
      if (typeof onSearchSubmit === 'function') {
        onSearchSubmit(term);
      }
    }
  };

  const handleExecuteSearch = (video, e) => {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    saveSearchHistory(searchTerm);
    searchScrollPosRef.current = overlayContentRef.current?.scrollTop || 0;
    isSearchOpenRef.current = false;
    setIsSearchOpen(false);
    if (onVideoClick) {
      onVideoClick(video, e);
    }
  };

  const handleCreatorClick = (creatorOrUname, e) => {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    saveSearchHistory(searchTerm);
    searchScrollPosRef.current = overlayContentRef.current?.scrollTop || 0;
    isSearchOpenRef.current = false;
    setIsSearchOpen(false);
    const uname = typeof creatorOrUname === 'string' ? creatorOrUname : creatorOrUname?.username;
    if (onCreatorClick) {
      onCreatorClick(uname);
    } else {
      window.dispatchEvent(new CustomEvent("openCreatorProfile", { detail: uname }));
    }
  };

  const removeRecentSearch = (termToRemove, e) => {
    e.stopPropagation(); 
    const updated = recentSearches.filter(s => s !== termToRemove);
    setRecentSearches(updated);
    localStorage.setItem("recent_searches", JSON.stringify(updated));
  };

  return (
    <>
      {isSearchOpen && createPortal(
        <div style={searchOverlayStyle}>
          <div style={overlayHeaderStyle}>
            <button onClick={handleCloseSearch} style={searchBackBtnStyle} title="Back" aria-label="Back">
              <ArrowLeft size={28} strokeWidth={2.7} color="#f4f4f5" />
            </button>
            <div style={activeSearchBarStyle}>
              <Search size={16} color="#8e8e8e" />
              <input 
                autoFocus 
                type="text" 
                // 🟢 THE FIX: Dynamic placeholder
                placeholder={APP_CONFIG.searchPlaceholder} 
                value={searchTerm} 
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setHasSubmittedSearch(false); 
                }} 
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSearchSubmit(); 
                }}
                style={inputStyle} 
              />
              {searchTerm && <X size={16} color="#8e8e8e" style={{ cursor: "pointer" }} onClick={() => setSearchTerm("")} />}
            </div>
            <button onClick={handleSearchSubmit} style={searchActionBtnStyle}>Search</button>
          </div>

          <div ref={overlayContentRef} style={overlayContentStyle}>
            
            {!searchTerm.trim() ? (
              <>
                {recentSearches.length > 0 && (
                  <div style={sectionStyle}>
                    <h3 style={sectionTitleStyle}>Recent Searches</h3>
                    <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                      {recentSearches.map(term => (
                        <div key={term} onClick={() => handleKeywordClick(term)} style={recentSearchItemStyle}>
                          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                            <Clock size={16} color="#8e8e8e" />
                            <span style={{ color: "#ddd", fontSize: "15px" }}>{term}</span>
                          </div>
                          <button onClick={(e) => removeRecentSearch(term, e)} style={iconBtnStyle}>
                            <X size={16} color="#8e8e8e" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div style={sectionStyle}>
                  <h3 style={{ ...sectionTitleStyle, fontSize: "14px", color: "#a1a1aa", marginBottom: "10px" }}>
                    <TrendingUp size={15} color="#f43f5e" />
                    Trending Now
                  </h3>
                  <div style={keywordGridStyle}>
                    {liveTrendingKeywords.map(kw => (
                      <button key={kw} onClick={() => handleKeywordClick(kw)} style={keywordPillStyle}>
                        <TrendingUp size={14} color="#8e8e8e" />
                        {kw}
                      </button>
                    ))}
                  </div>
                </div>

                {suggestions.length > 0 && (
                  <div style={sectionStyle}>
                    <h3 style={sectionTitleStyle}>
                      <Flame size={16} color="#e11d48" fill="#e11d48" /> 
                      You may like
                    </h3>
                    <div style={suggestedContentGrid(isDesktop)}>
                      {suggestions.slice(0, 6).map(v => (
                        <div key={v.message_id} onClick={(e) => handleExecuteSearch(v, e)} style={suggestedVideoItem(isDesktop)}>
                          <div style={suggestedThumbWrapper(isDesktop)}>
                            <img src={v.thumbnail_url} style={suggestedThumb} alt="" />
                            {(v.category === "premium" || v.is_premium) ? (
                              <div style={{
                                position: "absolute",
                                top: "6px",
                                left: "6px",
                                background: "rgba(0, 0, 0, 0.55)",
                                color: "#d4d4d8",
                                border: "1px solid rgba(255, 255, 255, 0.18)",
                                padding: "2px 6px",
                                borderRadius: "4px",
                                fontSize: "9px",
                                fontWeight: "800",
                                letterSpacing: "0.5px",
                                zIndex: 2
                              }}>
                                VIP
                              </div>
                            ) : (
                              isDesktop && (
                                <div style={viewsOverlay}>
                                  <Play size={10} fill="#d4d4d8" strokeWidth={0} />
                                  {Number(v.views).toLocaleString()}
                                </div>
                              )
                            )}
                          </div>
                          <div style={suggestedVideoInfo(isDesktop)}>
                            {/* 🟢 THE FIX: Dynamic default caption */}
                            <p style={suggestedCaption}>{v.caption || APP_CONFIG.defaultCaption}</p>
                            <span style={suggestedUploader}>
                              {getPostDisplayName(v)} 
                              {!isDesktop && !(v.category === "premium" || v.is_premium) && <span style={{ color: "#555" }}> • {Number(v.views).toLocaleString()} views</span>}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div style={sectionStyle}>
                <h3 style={sectionTitleStyle}>
                  {isSearching && searchPage === 1 ? "Searching..." : `Results for "${searchTerm}"`}
                </h3>

                {searchResults.length === 0 && searchCreators.length === 0 && !isSearching ? (
                  <div style={{ textAlign: "center", padding: "40px 20px", color: "#888" }}>
                    <Search size={40} color="#333" style={{ marginBottom: "15px" }} />
                    <p style={{ margin: 0, fontSize: "16px", fontWeight: "600", color: "#ccc" }}>No results found</p>
                    <p style={{ margin: "5px 0 0 0", fontSize: "13px" }}>Try searching for a different user, creator, keyword or category.</p>
                  </div>
                ) : (
                  <>
                    {/* 🌟 MATCHING ACCOUNTS SECTION (Creators & Web Users) */}
                    {searchCreators.length > 0 && (
                      <div style={{ marginBottom: "16px" }}>
                        <DiscoverCreatorsSection 
                          creators={searchCreators}
                          onCreatorClick={handleCreatorClick}
                          title={`People (${searchCreators.length})`}
                          isSearch={true}
                          hideSeeAll={true}
                          hideDismiss={true}
                          style={{
                            background: "transparent",
                            borderTop: "none",
                            borderBottom: "none",
                            padding: "0 0 4px 0",
                            margin: 0
                          }}
                        />
                      </div>
                    )}

                    {/* Videos Header if both creators and videos exist */}
                    {searchCreators.length > 0 && searchResults.length > 0 && (
                      <h4 style={{ margin: "10px 0 12px 0", fontSize: "13px", fontWeight: "700", color: "#8e8e8e", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                        Videos
                      </h4>
                    )}

                    {!hasSubmittedSearch ? (
                      <div style={suggestedContentGrid(isDesktop)}>
                        {searchResults.slice(0, 8).map(v => (
                          <div key={`live-${v.message_id}`} onClick={(e) => handleExecuteSearch(v, e)} style={suggestedVideoItem(isDesktop)}>
                            <div style={suggestedThumbWrapper(isDesktop)}>
                              <img src={v.thumbnail_url} style={suggestedThumb} alt="" />
                              {(v.category === "premium" || v.is_premium) ? (
                                <div style={{
                                  position: "absolute",
                                  top: "6px",
                                  left: "6px",
                                  background: "rgba(0, 0, 0, 0.55)",
                                  color: "#d4d4d8",
                                  border: "1px solid rgba(255, 255, 255, 0.18)",
                                  padding: "2px 6px",
                                  borderRadius: "4px",
                                  fontSize: "9px",
                                  fontWeight: "800",
                                  letterSpacing: "0.5px",
                                  zIndex: 2
                                }}>
                                  VIP
                                </div>
                              ) : (
                                isDesktop && (
                                  <div style={viewsOverlay}>
                                    <Play size={10} fill="#d4d4d8" strokeWidth={0} />
                                    {Number(v.views).toLocaleString()}
                                  </div>
                                )
                              )}
                            </div>
                            <div style={suggestedVideoInfo(isDesktop)}>
                              {/* 🟢 THE FIX: Dynamic default caption */}
                              <p style={suggestedCaption}>{v.caption || APP_CONFIG.defaultCaption}</p>
                              <span style={suggestedUploader}>
                                {getPostDisplayName(v)} 
                                {!isDesktop && !(v.category === "premium" || v.is_premium) && <span style={{ color: "#555" }}> • {Number(v.views).toLocaleString()} views</span>}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div style={submittedContentGrid(isDesktop)}>
                        {searchResults.map(v => (
                          <div key={`grid-${v.message_id}`} onClick={(e) => handleExecuteSearch(v, e)} style={submittedVideoItem}>
                            <div style={submittedThumbWrapper}>
                              <img src={v.thumbnail_url} style={suggestedThumb} alt="" />
                              {(v.category === "premium" || v.is_premium) ? (
                                <div style={{
                                  position: "absolute",
                                  top: "6px",
                                  left: "6px",
                                  background: "rgba(0, 0, 0, 0.55)",
                                  color: "#d4d4d8",
                                  border: "1px solid rgba(255, 255, 255, 0.18)",
                                  padding: "2px 6px",
                                  borderRadius: "4px",
                                  fontSize: "9px",
                                  fontWeight: "800",
                                  letterSpacing: "0.5px",
                                  zIndex: 2
                                }}>
                                  VIP
                                </div>
                              ) : (
                                <div style={viewsOverlay}>
                                  <Play size={10} fill="#d4d4d8" strokeWidth={0} />
                                  {Number(v.views).toLocaleString()}
                                </div>
                              )}
                            </div>
                            <div style={submittedVideoInfo}>
                              {/* 🟢 THE FIX: Dynamic default caption */}
                              <p style={suggestedCaption}>{v.caption || APP_CONFIG.defaultCaption}</p>
                              <span style={suggestedUploader}>{getPostDisplayName(v)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    
                    {hasMoreResults && !isSearching && hasSubmittedSearch && (
                      <button 
                        onClick={loadMoreResults} 
                        style={showMoreButtonStyle}
                        disabled={isLoadingMore}
                      >
                        {isLoadingMore ? "Loading..." : "See More"}
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body 
      )}

      {/* 🟢 DEFAULT DESKTOP HEADER */}
      {isDesktop && (
        <header style={desktopHeaderStyle}>
          <div style={{ userSelect: "none" }}>
            {/* 🟢 THE FIX: Dynamic App Logo */}
            <h1 style={logoStyle}>
              {APP_CONFIG.appNamePrefix}
              <span style={{ color: "var(--primary-color)" }}>{APP_CONFIG.appNameSuffix}</span>
            </h1>
          </div>
          
          <div style={{ display: "flex", alignItems: "center", gap: "25px" }}>
            <div style={searchBarStyle} onClick={handleOpenSearch}>
              <Search size={18} color="#8e8e8e" />
              <div style={{ ...inputStyle, color: searchTerm ? "#d4d4d8" : "#8e8e8e", cursor: "text" }}>
                {searchTerm || APP_CONFIG.searchPlaceholder}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                if (!isLoggedIn) {
                  promptLogin("continue");
                  return;
                }
                window.dispatchEvent(new CustomEvent("openNotifications"));
              }}
              style={{
                background: "none",
                border: "none",
                padding: "6px",
                cursor: "pointer",
                position: "relative",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center"
              }}
              title="Notifications"
              aria-label="Notifications"
            >
              <Bell size={20} color="#d4d4d8" />
              {unreadNotificationsCount > 0 && (
                <span style={{
                  position: "absolute",
                  top: "-1px",
                  right: "-2px",
                  minWidth: "16px",
                  height: "16px",
                  padding: "0 4px",
                  borderRadius: "999px",
                  backgroundColor: "#e11d48",
                  color: "#ffffff",
                  fontSize: "9.5px",
                  fontWeight: "800",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: "1.5px solid #09090b",
                  lineHeight: 1
                }}>
                  {unreadNotificationsCount > 99 ? "99+" : unreadNotificationsCount}
                </span>
              )}
            </button>
            
            <button onClick={onProfileClick} style={profileBtnStyle}>
              {isLoggedIn ? (
                <img 
                  src={resolveAvatar(user?.avatar_url, user?.display_name || user?.username, user?.id || user?.username)} 
                  alt="Profile" 
                  crossOrigin="anonymous"
                  referrerPolicy="no-referrer-when-downgrade"
                  style={avatarStyle(isDesktop)} 
                  onError={(e) => handleAvatarError(e, user?.display_name || user?.username, user?.id || user?.username)}
                />
              ) : (
                <div style={loginBadgeStyle}>LOGIN</div>
              )}
            </button>
          </div>
        </header>
      )}

      {/* 🟢 DEFAULT MOBILE HEADER */}
      {!isDesktop && (
        <div style={mobileHeaderStyle}>
          {/* 🟢 THE FIX: Dynamic App Logo */}
          <h1 style={{ color: "#d4d4d8", fontSize: "18px", fontWeight: "900", margin: 0 }}>
            {APP_CONFIG.appNamePrefix}
            <span style={{ color: "var(--primary-color)" }}>{APP_CONFIG.appNameSuffix}</span>
          </h1>
          <div style={{ display: "flex", alignItems: "center", gap: "15px" }}>
            <Search size={22} color="#d4d4d8" onClick={handleOpenSearch} style={{ cursor: "pointer" }} />
            <button
              type="button"
              onClick={() => {
                if (!isLoggedIn) {
                  promptLogin("continue");
                  return;
                }
                window.dispatchEvent(new CustomEvent("openNotifications"));
              }}
              style={{
                background: "none",
                border: "none",
                padding: 0,
                cursor: "pointer",
                position: "relative",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center"
              }}
              aria-label="Notifications"
            >
              <Bell size={21} color="#d4d4d8" />
              {unreadNotificationsCount > 0 && (
                <span style={{
                  position: "absolute",
                  top: "-5px",
                  right: "-6px",
                  minWidth: "15px",
                  height: "15px",
                  padding: "0 3px",
                  borderRadius: "999px",
                  backgroundColor: "#e11d48",
                  color: "#ffffff",
                  fontSize: "9.5px",
                  fontWeight: "800",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: "1.5px solid #09090b",
                  lineHeight: 1
                }}>
                  {unreadNotificationsCount > 99 ? "99+" : unreadNotificationsCount}
                </span>
              )}
            </button>
            <button onClick={onProfileClick} style={profileBtnStyle}>
              {isLoggedIn ? (
                <img 
                  src={resolveAvatar(user?.avatar_url, user?.display_name || user?.username, user?.id || user?.username)} 
                  alt="P" 
                  crossOrigin="anonymous"
                  referrerPolicy="no-referrer-when-downgrade"
                  style={avatarStyle(false)} 
                  onError={(e) => handleAvatarError(e, user?.display_name || user?.username, user?.id || user?.username)}
                />
              ) : (
                <div style={loginBadgeStyle}>LOGIN</div>
              )}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

// 🎨 Styles (Remain exactly the same!)
const desktopHeaderStyle = { position: "sticky", top: 0, zIndex: 100, height: "70px", background: "rgba(9, 9, 11, 0.85)", backdropFilter: "blur(12px)", borderBottom: "1px solid rgba(255, 255, 255, 0.08)", padding: "0 40px", display: "flex", alignItems: "center", justifyContent: "space-between" };
const logoStyle = { color: "#d4d4d8", fontSize: "24px", fontWeight: "900", letterSpacing: "-1px", margin: 0 };
const searchBarStyle = { display: "flex", alignItems: "center", background: "var(--bg-color, #09090b)", borderRadius: "9999px", padding: "0 16px", width: "400px", height: "42px", border: "1px solid rgba(255, 255, 255, 0.08)", cursor: "text", boxSizing: "border-box", transition: "border-color 0.2s ease, background 0.2s ease" };
const inputStyle = { background: "none", border: "none", color: "#d4d4d8", padding: "10px", width: "100%", outline: "none", fontSize: "14px" };
const profileBtnStyle = { background: "none", border: "none", cursor: "pointer", padding: 0 };
const avatarStyle = (isDesktop) => ({ width: isDesktop ? "36px" : "30px", height: isDesktop ? "36px" : "30px", borderRadius: "50%", border: "2px solid var(--primary-color)", objectFit: "cover" });
const loginBadgeStyle = { background: "var(--primary-color)", color: "#d4d4d8", padding: "6px 12px", borderRadius: "20px", fontSize: "11px", fontWeight: "800" };
const mobileHeaderStyle = { zIndex: 100, padding: "12px 15px", display: "flex", alignItems: "center", justifyContent: "space-between", background: "#09090b", borderBottom: "1px solid rgba(255, 255, 255, 0.08)" };

const searchOverlayStyle = { position: "fixed", inset: 0, height: "100dvh", minHeight: "100%", zIndex: 1000100, background: "var(--bg-color)", display: "flex", flexDirection: "column", overflow: "hidden", overscrollBehavior: "contain", touchAction: "pan-y" };
const overlayHeaderStyle = { display: "flex", alignItems: "center", gap: "8px", padding: "10px 15px", borderBottom: "1px solid #222" };
const searchBackBtnStyle = { background: "none", border: "none", cursor: "pointer", minWidth: "48px", minHeight: "48px", width: "48px", height: "48px", display: "flex", alignItems: "center", justifyContent: "center", padding: 0, margin: "0 0 0 -8px", outline: "none", touchAction: "manipulation", WebkitTapHighlightColor: "transparent" };
const iconBtnStyle = { background: "none", border: "none", padding: 0, cursor: "pointer", display: "flex" };
const activeSearchBarStyle = { display: "flex", alignItems: "center", background: "var(--bg-color, #09090b)", borderRadius: "8px", padding: "0 12px", flex: 1, height: "42px", border: "1px solid rgba(255, 255, 255, 0.12)" };
const searchActionBtnStyle = { background: "none", border: "none", color: "var(--primary-color)", fontWeight: "700", fontSize: "14px", cursor: "pointer" };
const overlayContentStyle = { flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", overscrollBehaviorY: "contain", WebkitOverflowScrolling: "touch", touchAction: "pan-y", padding: "20px" };
const sectionStyle = { marginBottom: "20px" };
const sectionTitleStyle = { display: "flex", alignItems: "center", gap: "8px", color: "#d4d4d8", fontSize: "16px", fontWeight: "800", margin: "0 0 15px 0" };
const keywordGridStyle = { display: "flex", flexWrap: "wrap", gap: "10px" };
const keywordPillStyle = { display: "flex", alignItems: "center", gap: "6px", background: "#1c1c1e", color: "#ddd", border: "none", padding: "10px 16px", borderRadius: "8px", fontSize: "14px", fontWeight: "600", cursor: "pointer", transition: "0.2s" };
const recentSearchItemStyle = { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 0", cursor: "pointer", borderBottom: "1px solid #1c1c1e" };
const showMoreButtonStyle = { display: "block", margin: "30px auto", background: "#1c1c1e", color: "#d4d4d8", padding: "12px 30px", borderRadius: "35px", border: "1px solid #333", fontWeight: "800", cursor: "pointer" };

// Live Suggestion Styles (List view)
const suggestedContentGrid = (isDesktop) => ({ display: isDesktop ? "grid" : "flex", flexDirection: isDesktop ? "row" : "column", gridTemplateColumns: isDesktop ? "repeat(auto-fill, minmax(150px, 1fr))" : "none", gap: isDesktop ? "15px" : "0" });
const suggestedVideoItem = (isDesktop) => ({ display: "flex", flexDirection: isDesktop ? "column" : "row-reverse", gap: isDesktop ? "8px" : "12px", alignItems: "center", cursor: "pointer", width: "100%", borderBottom: isDesktop ? "none" : "1px solid #1c1c1e", padding: isDesktop ? "0" : "12px 0" });
const suggestedThumbWrapper = (isDesktop) => ({ width: isDesktop ? "100%" : "56px", height: isDesktop ? "auto" : "80px", aspectRatio: isDesktop ? "9/16" : "auto", background: "#111", borderRadius: isDesktop ? "8px" : "6px", position: "relative", overflow: "hidden", flexShrink: 0 });
const suggestedVideoInfo = (isDesktop) => ({ display: "flex", flexDirection: "column", justifyContent: "center", flex: 1, minWidth: 0 });
const suggestedThumb = { width: "100%", height: "100%", objectFit: "cover" };
const viewsOverlay = { position: "absolute", bottom: "6px", left: "6px", background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)", padding: "4px 8px", borderRadius: "4px", color: "#d4d4d8", fontSize: "10px", fontWeight: "800", display: "flex", alignItems: "center", gap: "4px" };
const suggestedCaption = { color: "#c4c4c8", fontSize: "14px", fontWeight: "600", margin: "0 0 6px 0", display: "-webkit-box", WebkitLineClamp: "2", WebkitBoxOrient: "vertical", overflow: "hidden", lineHeight: "1.4" };
const suggestedUploader = { color: "#8e8e8e", fontSize: "12px", fontWeight: "500" };

// Submitted Grid Styles
const submittedContentGrid = (isDesktop) => ({ display: "grid", gridTemplateColumns: isDesktop ? "repeat(5, 1fr)" : "repeat(2, 1fr)", gap: isDesktop ? "20px" : "10px", animation: "fadeIn 0.3s ease-out" });
const submittedVideoItem = { display: "flex", flexDirection: "column", gap: "8px", cursor: "pointer", width: "100%" };
const submittedThumbWrapper = { width: "100%", aspectRatio: "9/16", background: "#111", borderRadius: "12px", position: "relative", overflow: "hidden" };
const submittedVideoInfo = { display: "flex", flexDirection: "column" };