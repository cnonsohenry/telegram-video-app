import React, { useState, useEffect, useCallback } from "react";
import { X, Play, Loader2, RefreshCw } from "lucide-react";
import StoryAvatar from "./StoryAvatar";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import { AtelierSearchGlyph, AtelierStarUnlockTag } from "./AtelierIdentity";
import { APP_CONFIG } from "../config";
import { getPremiumVideoUnlockStars } from "../utils/stars";
import { promptLogin, showToast } from "../utils/toast";
import { isUserSubscribedToCreator } from "../utils/subscription";
import { formatTwitterDate, getPostDisplayName } from "../utils/date";
import { getCreatorDisplayNameStyle } from "../utils/creatorTypography";
import { getAuthAndViewerHeaders, navigateSpa } from "../utils/viewer";

/**
 * Reusable Desktop Right Sidebar (Twitter/X style: Search, Top Creator, Highlights, Trends, Legal)
 * Self-contained with automated fallback fetching for highlights and featured creators.
 */
export default function DesktopRightSidebar({
  searchQuery: externalSearchQuery,
  setSearchQuery: externalSetSearchQuery,
  onSearchSubmit = null,
  onClear = null,
  onSelectTopic = null,
  highlights: externalHighlights = null,
  highlightsLoading: externalHighlightsLoading = false,
  onRefreshHighlights = null,
  featuredCreators: externalFeaturedCreators = null,
  onCreatorClick = null,
  onVideoClick = null,
  onOpenDiscover = null,
  user = null,
  showSearch = true,
  style = {}
}) {
  // 1. Search state (internal fallback if not controlled)
  const [internalSearchQuery, setInternalSearchQuery] = useState("");
  const isSearchControlled = externalSearchQuery !== undefined && externalSetSearchQuery !== undefined;
  const searchQuery = isSearchControlled ? externalSearchQuery : internalSearchQuery;
  const setSearchQuery = isSearchControlled ? externalSetSearchQuery : setInternalSearchQuery;

  // 2. Featured Creators fallback
  const [internalFeaturedCreators, setInternalFeaturedCreators] = useState(() => {
    try {
      const saved = sessionStorage.getItem("cached_featured_creators");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return [];
  });

  const featuredCreators = externalFeaturedCreators !== null && externalFeaturedCreators !== undefined
    ? externalFeaturedCreators
    : internalFeaturedCreators;

  const fetchFeaturedFallback = useCallback(async () => {
    if (externalFeaturedCreators !== null && externalFeaturedCreators !== undefined) return;
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/featured/list`, {
        headers: getAuthAndViewerHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.creators) {
          const tgOnly = data.creators.filter(c => {
            const email = String(c.email || "").toLowerCase();
            return !email.includes("@gmail.com") && !email.includes("@yahoo.com") && !email.includes("@hotmail.com");
          });
          setInternalFeaturedCreators(tgOnly);
          try {
            sessionStorage.setItem("cached_featured_creators", JSON.stringify(tgOnly));
          } catch (e) {}
        }
      }
    } catch (e) {}
  }, [externalFeaturedCreators]);

  useEffect(() => {
    if (featuredCreators.length === 0) {
      fetchFeaturedFallback();
    }
  }, [featuredCreators.length, fetchFeaturedFallback]);

  // 3. Highlights fallback
  const [internalHighlights, setInternalHighlights] = useState([]);
  const [internalHighlightsLoading, setInternalHighlightsLoading] = useState(false);

  const isHighlightsControlled = externalHighlights !== null && externalHighlights !== undefined;
  const highlights = isHighlightsControlled ? externalHighlights : internalHighlights;
  const highlightsLoading = isHighlightsControlled ? externalHighlightsLoading : internalHighlightsLoading;

  const fetchInternalHighlights = useCallback(async () => {
    try {
      setInternalHighlightsLoading(true);
      const randomSeed = Math.floor(Math.random() * 9999999);
      const res = await fetch(
        `${APP_CONFIG.apiUrl}/api/videos?category=all&sort=for_you&limit=6&seed=${randomSeed}`,
        { headers: getAuthAndViewerHeaders() }
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.videos && data.videos.length > 0) {
          const seen = new Set();
          const cleanVideos = data.videos.filter(v => {
            if (!v || !v.thumbnail_url) return false;
            const id = v.message_id || v.id;
            if (seen.has(id)) return false;
            seen.add(id);
            return true;
          });
          setInternalHighlights(cleanVideos.slice(0, 4));
        }
      }
    } catch (e) {
    } finally {
      setInternalHighlightsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isHighlightsControlled && internalHighlights.length === 0) {
      fetchInternalHighlights();
    }
  }, [isHighlightsControlled, internalHighlights.length, fetchInternalHighlights]);

  // 4. Follow toggling state
  const [followingMap, setFollowingMap] = useState({});
  const [loadingMap, setLoadingMap] = useState({});

  const handleSideFollowToggle = async (e, creator) => {
    e.stopPropagation();
    const uname = creator.username;
    const token = localStorage.getItem("token");
    if (!token) return promptLogin("follow");

    const isCurrentlyFollowing = followingMap[uname] !== undefined 
      ? followingMap[uname] 
      : Boolean(creator.is_following);
    const nextFollowing = !isCurrentlyFollowing;

    setFollowingMap(prev => ({ ...prev, [uname]: nextFollowing }));
    setLoadingMap(prev => ({ ...prev, [uname]: true }));

    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/${encodeURIComponent(uname)}/follow`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to update follow");
      setFollowingMap(prev => ({ ...prev, [uname]: Boolean(data.following) }));
      window.dispatchEvent(new CustomEvent("refreshUser"));
    } catch (err) {
      setFollowingMap(prev => ({ ...prev, [uname]: isCurrentlyFollowing }));
      showToast(err.message || "Failed to update follow", "error");
    } finally {
      setLoadingMap(prev => ({ ...prev, [uname]: false }));
    }
  };

  const handleSearchKey = (e) => {
    if (e.key === "Enter") {
      if (onSearchSubmit) {
        onSearchSubmit(searchQuery);
      } else if (searchQuery.trim()) {
        const cleanQ = searchQuery.trim();
        navigateSpa(
          { tab: "explore", searchQuery: cleanQ },
          `/?tab=explore&q=${encodeURIComponent(cleanQ)}`
        );
      }
    }
  };

  const handleTopicClick = (catId, queryTopic = null) => {
    if (catId && onSelectTopic) {
      onSelectTopic(catId);
    } else if (!catId && queryTopic && onSearchSubmit) {
      onSearchSubmit(queryTopic.replace(/^#/, ""));
    } else if (catId) {
      navigateSpa(
        { tab: "explore", exploreTab: "for_you", category: catId },
        `/?tab=explore&category=${catId}`
      );
    } else if (queryTopic) {
      const cleanTopic = queryTopic.replace(/^#/, "");
      navigateSpa(
        { tab: "explore", searchQuery: cleanTopic },
        `/?tab=explore&q=${encodeURIComponent(cleanTopic)}`
      );
    }
  };

  const handleCreatorClickInternal = (uname) => {
    if (onCreatorClick) {
      onCreatorClick(uname);
    } else {
      window.location.href = `/@${uname}`;
    }
  };

  const handleVideoClickInternal = (v) => {
    if (onVideoClick) {
      onVideoClick(v);
    } else {
      const isPrem = v.category === "premium" || v.is_premium;
      const isUnl = !isPrem || isUserSubscribedToCreator(user, v);
      if (!isUnl && !localStorage.getItem("token")) {
        promptLogin("subscribe");
        return;
      }
      window.location.href = `/?video=${v.message_id || v.id}`;
    }
  };

  const [liveTrends, setLiveTrends] = useState([
    { category: "Entertainment · Trending", topic: "#NaijaKnacks", posts: "Trending now", catId: "knacks" },
    { category: "Trending in Nigeria", topic: "#LagosBaddies", posts: "Popular this week", catId: "baddies" },
    { category: "VIP Club · Trending", topic: "#VIPExclusives", posts: "Most unlocked", catId: "premium" },
    { category: "Campus & College", topic: "#CollegeBabes", posts: "Rising fast", catId: "college" },
    { category: "Models · Trending", topic: "#Hotties", posts: "Hot picks", catId: "hotties" }
  ]);

  useEffect(() => {
    let active = true;
    fetch(`${APP_CONFIG.apiUrl}/api/trends/live`, { headers: getAuthAndViewerHeaders() })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.trends) && data.trends.length > 0) {
          setLiveTrends(data.trends);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [user?.id]);

  const trendingTopics = liveTrends;

  return (
    <aside style={{ ...desktopRightRailStyle, ...style }} className="custom-scrollbar">
      {/* 1. Atelier Search Bar */}
      {showSearch && (
        <div style={desktopSearchBoxWrapper}>
          <AtelierSearchGlyph size={16} color="var(--atelier-muted, #8a877f)" strokeWidth={1.45} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={handleSearchKey}
            placeholder="Search Explore & Creators..."
            style={desktopSearchInput}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                if (onClear) onClear();
                else setSearchQuery("");
              }}
              style={desktopSearchInputClearBtn}
              title="Clear search"
            >
              <X size={13} color="#09090b" />
            </button>
          )}
        </div>
      )}

      {/* 2. Top Creator Card */}
      <div style={desktopCardStyle}>
        <div style={desktopCardHeaderStyle}>
          <h3 style={desktopCardTitleStyle}>Top Creator</h3>
          <button
            type="button"
            onClick={() => onOpenDiscover && onOpenDiscover()}
            style={{
              background: "none",
              border: "none",
              color: "#9ca3af",
              fontSize: "12px",
              fontWeight: "600",
              letterSpacing: "0.02em",
              cursor: "pointer",
              padding: "2px 4px"
            }}
          >
            See all
          </button>
        </div>

        {featuredCreators.length === 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px", padding: "8px 16px 16px 16px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <div style={{ width: "52px", height: "52px", borderRadius: "50%", background: "#222", flexShrink: 0 }} />
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "6px" }}>
                <div style={{ width: "60%", height: "14px", background: "#222", borderRadius: "4px" }} />
                <div style={{ width: "40%", height: "11px", background: "#222", borderRadius: "4px" }} />
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "4px" }}>
              {[...Array(4)].map((_, i) => (
                <div key={i} style={{ aspectRatio: "3/4", background: "#222", borderRadius: "6px" }} />
              ))}
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {featuredCreators.slice(0, 1).map((creator) => {
              const uname = creator.username;
              const isFollowing = followingMap[uname] !== undefined 
                ? followingMap[uname] 
                : Boolean(creator.is_following);
              const isLoading = Boolean(loadingMap[uname]);
              const sampleVideos = Array.isArray(creator.sample_videos) ? creator.sample_videos : [];
              const creatorPrice = creator.subscription_price !== undefined ? Number(creator.subscription_price) : 0;
              const hasFee = creatorPrice > 0;
              const isSubscribed = Boolean(creator.is_subscribed || (user && isUserSubscribedToCreator(user, { uploader_handle: uname })));

              return (
                <div
                  key={`side-c-${uname}`}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "12px",
                    padding: "4px 16px 14px 16px",
                    cursor: "pointer",
                    boxSizing: "border-box",
                    width: "100%"
                  }}
                  onClick={() => handleCreatorClickInternal(uname)}
                >
                  {/* Top Row: Avatar + Info */}
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", width: "100%", minWidth: 0 }}>
                    <div style={{ flexShrink: 0 }}>
                      <StoryAvatar
                        username={uname}
                        avatarUrl={creator.avatar_url}
                        displayName={creator.display_name || uname}
                        size={52}
                        borderWidth={2.2}
                        onClick={() => handleCreatorClickInternal(uname)}
                      />
                    </div>

                    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "2px" }}>
                      {/* Name + Verified */}
                      <div style={{ display: "inline-flex", alignItems: "center", gap: "4px", minWidth: 0 }}>
                        <span style={getCreatorDisplayNameStyle(uname, creator.display_name || uname, {
                          fontSize: "15.5px",
                          fontWeight: "700",
                          color: "#f3f4f6",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          lineHeight: "1.25"
                        })}>
                          {creator.display_name || uname}
                        </span>
                        {creator.is_verified && (
                          <TwitterVerifiedBadge size={15} style={{ flexShrink: 0 }} />
                        )}
                      </div>

                      {/* Bio line */}
                      {creator.creator_bio && (
                        <span style={{
                          fontSize: "12px",
                          color: "#9ca3af",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          lineHeight: "1.3",
                          marginTop: "1px",
                          marginBottom: "1px"
                        }} title={creator.creator_bio}>
                          {creator.creator_bio}
                        </span>
                      )}

                      {/* Handle & Followers */}
                      <div style={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "11.5px", color: "#9ca3af", lineHeight: "1.2" }}>
                        <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          @{uname}
                        </span>
                        {creator.followers_count > 0 && (
                          <span className="nhm-tabular" style={{ flexShrink: 0, color: "#6b7280" }}>
                            &middot; {Number(creator.followers_count).toLocaleString()} {creator.followers_count === 1 ? "follower" : "followers"}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Middle Row: 4 Thumbnails */}
                  {sampleVideos.length > 0 && (
                    <div style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(4, 1fr)",
                      gap: "4px",
                      width: "100%",
                      borderRadius: "8px",
                      overflow: "hidden",
                      marginTop: "4px",
                      marginBottom: "2px",
                      boxSizing: "border-box"
                    }}>
                      {sampleVideos.slice(0, 4).map((video, vIdx) => {
                        const totalThumbs = Math.min(sampleVideos.length, 4);
                        const isFirst = vIdx === 0;
                        const isLast = vIdx === totalThumbs - 1;

                        let thumbRadius = "0px";
                        if (totalThumbs === 1) thumbRadius = "8px";
                        else if (isFirst) thumbRadius = "8px 0 0 8px";
                        else if (isLast) thumbRadius = "0 8px 8px 0";

                        return (
                          <div
                            key={video.id || vIdx}
                            style={{
                              position: "relative",
                              aspectRatio: "3/4",
                              overflow: "hidden",
                              backgroundColor: "#1c1c1f",
                              borderRadius: thumbRadius,
                              cursor: "pointer"
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleVideoClickInternal(video);
                            }}
                          >
                            <img
                              src={video.thumbnail_url}
                              alt=""
                              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                              loading="lazy"
                            />
                            <div style={{
                              position: "absolute",
                              inset: 0,
                              background: "linear-gradient(to top, rgba(0, 0, 0, 0.75) 0%, rgba(0, 0, 0, 0) 55%)",
                              pointerEvents: "none"
                            }} />
                            {!(video.is_premium || video.category === "premium") && (
                              <div style={{
                                position: "absolute",
                                bottom: "5px",
                                left: "5px",
                                display: "flex",
                                alignItems: "center",
                                color: "#d4d4d8",
                                fontSize: "9.5px",
                                fontWeight: "600",
                                pointerEvents: "none"
                              }}>
                                <Play size={9} fill="#d4d4d8" strokeWidth={0} style={{ marginRight: "2px" }} />
                                {Number(video.views || 0).toLocaleString()}
                              </div>
                            )}
                            {(video.is_premium || video.category === "premium") && (
                              <AtelierStarUnlockTag
                                stars={getPremiumVideoUnlockStars(video)}
                                unlocked={isUserSubscribedToCreator(user, video)}
                                starsOnly
                                compact
                                style={{ position: "absolute", top: "4px", left: "4px", zIndex: 2 }}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Action Row: Follow & VIP Buttons */}
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", width: "100%", marginTop: "2px" }}>
                    <button
                      type="button"
                      style={{
                        flex: 1,
                        height: "34px",
                        borderRadius: "9999px",
                        fontSize: "12.5px",
                        fontWeight: "600",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        transition: "all 0.18s ease",
                        border: "none",
                        backgroundColor: isFollowing ? "#181a20" : "var(--atelier-ivory, #f3f4f6)",
                        color: isFollowing ? "var(--atelier-muted, #9ca3af)" : "#0a0b0d"
                      }}
                      onClick={(e) => handleSideFollowToggle(e, creator)}
                      disabled={isLoading}
                    >
                      {isLoading ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : isFollowing ? (
                        "Following"
                      ) : (
                        "Follow"
                      )}
                    </button>

                    {hasFee && (
                      <button
                        type="button"
                        style={{
                          flex: 1,
                          height: "34px",
                          borderRadius: "9999px",
                          fontSize: "12px",
                          fontWeight: "600",
                          letterSpacing: "0.02em",
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          transition: "all 0.18s ease",
                          border: "none",
                          backgroundColor: isSubscribed ? "#232732" : "#16181e",
                          color: "#e5e7eb"
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCreatorClickInternal(uname);
                        }}
                      >
                        <span>{isSubscribed ? "Subscribed" : "Subscribe"}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. Trending Highlights (Mini Video Cards) */}
      <div style={desktopCardStyle}>
        <div style={desktopCardHeaderStyle}>
          <h3 style={desktopCardTitleStyle}>Highlights</h3>
          <button
            type="button"
            onClick={() => {
              if (onRefreshHighlights) onRefreshHighlights();
              else fetchInternalHighlights();
            }}
            style={{
              background: "none",
              border: "none",
              color: "#71767b",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "4px",
              borderRadius: "50%",
              transition: "color 0.2s ease"
            }}
            onMouseEnter={(e) => e.currentTarget.style.color = "#d4d4d8"}
            onMouseLeave={(e) => e.currentTarget.style.color = "#71767b"}
            title="Refresh highlights"
          >
            <RefreshCw size={14} className={highlightsLoading ? "animate-spin" : ""} />
          </button>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
          {highlightsLoading && highlights.length === 0 ? (
            [...Array(3)].map((_, i) => (
              <div key={i} style={desktopHighlightSkeleton}>
                <div style={{ width: "68px", height: "86px", borderRadius: "8px", background: "#222" }} />
                <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "8px" }}>
                  <div style={{ width: "80%", height: "14px", background: "#222", borderRadius: "4px" }} />
                  <div style={{ width: "50%", height: "12px", background: "#222", borderRadius: "4px" }} />
                </div>
              </div>
            ))
          ) : highlights.length > 0 ? (
            highlights.slice(0, 3).map((v, i) => (
              <div
                key={`hl-${v.message_id || v.id}-${i}`}
                onClick={() => handleVideoClickInternal(v)}
                style={desktopHighlightCardStyle}
                onMouseEnter={(e) => e.currentTarget.style.background = "rgba(255, 255, 255, 0.03)"}
                onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
              >
                <div style={desktopHighlightThumbBox}>
                  <img src={v.thumbnail_url} alt="" style={desktopHighlightThumbImg} />
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      borderRadius: "inherit",
                      background: "radial-gradient(ellipse at center, transparent 56%, rgba(9, 9, 11, 0.26) 100%)",
                      border: "1px solid rgba(255, 255, 255, 0.055)",
                      boxShadow: "inset 0 0 12px rgba(9, 9, 11, 0.22)",
                      pointerEvents: "none"
                    }}
                  />
                  <div style={desktopHighlightPlayOverlay}>
                    <Play size={12} fill="#d4d4d8" strokeWidth={0} />
                  </div>
                  {(v.category === "premium" || v.is_premium) && (
                    <AtelierStarUnlockTag
                      stars={getPremiumVideoUnlockStars(v)}
                      unlocked={isUserSubscribedToCreator(user, v)}
                      starsOnly
                      compact
                      style={{ position: "absolute", top: 4, left: 4, zIndex: 2 }}
                    />
                  )}
                </div>

                <div style={desktopHighlightInfo}>
                  <p style={desktopHighlightCaption}>
                    {v.caption || APP_CONFIG.defaultCaption}
                  </p>
                  <div style={desktopHighlightMeta}>
                    <span style={{ color: "#f3f4f6", fontWeight: "700", fontSize: "12.5px" }}>
                      {getPostDisplayName(v)}
                    </span>
                    {v.created_at && (
                      <>
                        <span>&middot;</span>
                        <span>{formatTwitterDate(v.created_at)}</span>
                      </>
                    )}
                    {!(v.category === "premium" || v.is_premium) && (
                      <>
                        <span>&middot;</span>
                        <span>{Number(v.views || 0).toLocaleString()} views</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))
          ) : (
            <p style={{ color: "#71767b", fontSize: "13px", padding: "14px 16px", margin: 0 }}>
              No highlights right now.
            </p>
          )}
        </div>
      </div>

      {/* 4. Trends For You Card */}
      <div style={desktopCardStyle}>
        <div style={desktopCardHeaderStyle}>
          <h3 style={desktopCardTitleStyle}>Trends for you</h3>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
          {trendingTopics.map((item) => (
            <div
              key={item.topic}
              onClick={() => handleTopicClick(item.catId, item.query || item.topic)}
              style={desktopTrendItemStyle}
              onMouseEnter={(e) => e.currentTarget.style.background = "rgba(255, 255, 255, 0.03)"}
              onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
            >
              <span style={desktopTrendSublabel}>{item.category}</span>
              <span style={desktopTrendTitle}>{item.topic}</span>
              <span style={desktopTrendPosts}>{item.posts}</span>
            </div>
          ))}
        </div>
      </div>

      {/* 5. Mini Legal Footer */}
      <footer style={desktopFooterStyle}>
        <div style={desktopFooterLinks}>
          <a href="/terms" style={desktopFooterLink}>Terms of Service</a>
          <a href="/privacy" style={desktopFooterLink}>Privacy Policy</a>
          <a href="/dmca" style={desktopFooterLink}>DMCA</a>
          <a href="/2257" style={desktopFooterLink}>18 U.S.C. 2257</a>
        </div>
        <div style={desktopFooterCopy}>
          &copy; 2026 NaijaHomemade, Inc.
        </div>
      </footer>
    </aside>
  );
}

// 🟢 STYLES
const desktopRightRailStyle = {
  flex: "1 1 380px",
  minWidth: "350px",
  maxWidth: "440px",
  height: "100vh",
  overflowY: "auto",
  position: "sticky",
  top: 0,
  padding: "16px 18px 120px 18px",
  display: "flex",
  flexDirection: "column",
  gap: "16px",
  boxSizing: "border-box",
  background: "#0a0b0d"
};

const desktopSearchBoxWrapper = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  padding: "9px 16px",
  borderRadius: "9999px",
  background: "#17191d",
  border: "none",
  boxSizing: "border-box",
  transition: "border-color 0.2s ease, background 0.2s ease",
  width: "100%",
  flexShrink: 0
};

const desktopSearchInput = {
  flex: 1,
  background: "transparent",
  border: "none",
  color: "#f3f4f6",
  fontSize: "13px",
  fontWeight: "500",
  outline: "none"
};

const desktopSearchInputClearBtn = {
  width: "20px",
  height: "20px",
  borderRadius: "6px",
  background: "#2e323b",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  padding: 0
};

const desktopCardStyle = {
  background: "#111215",
  borderRadius: "12px",
  border: "none",
  overflow: "hidden",
  display: "flex",
  flexDirection: "column",
  width: "100%",
  boxSizing: "border-box",
  flexShrink: 0,
  minHeight: "fit-content"
};

const desktopCardHeaderStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "13px 16px 8px 16px",
  background: "transparent",
  borderBottom: "none"
};

const desktopCardTitleStyle = {
  fontFamily: "var(--font-display, 'Space Grotesk', 'Inter', sans-serif)",
  fontSize: "13px",
  fontWeight: "700",
  color: "#f3f4f6",
  margin: 0,
  textTransform: "uppercase",
  letterSpacing: "0.06em"
};

const desktopTrendItemStyle = {
  display: "flex",
  flexDirection: "column",
  padding: "10px 16px",
  cursor: "pointer",
  borderBottom: "none",
  transition: "background 0.15s ease"
};

const desktopTrendSublabel = {
  fontFamily: "var(--font-mono, monospace)",
  fontSize: "10.5px",
  color: "#6b7280",
  textTransform: "uppercase",
  letterSpacing: "0.05em",
  marginBottom: "3px"
};

const desktopTrendTitle = {
  fontSize: "14.5px",
  fontWeight: "700",
  color: "#f3f4f6",
  marginBottom: "3px",
  letterSpacing: "-0.01em"
};

const desktopTrendPosts = {
  fontFamily: "var(--font-mono, monospace)",
  fontSize: "11.5px",
  color: "#9ca3af"
};

const desktopHighlightCardStyle = {
  display: "flex",
  gap: "12px",
  padding: "10px 16px",
  cursor: "pointer",
  transition: "background 0.15s ease",
  alignItems: "center"
};

const desktopHighlightThumbBox = {
  width: "68px",
  height: "86px",
  borderRadius: "8px",
  overflow: "hidden",
  background: "#14161b",
  flexShrink: 0,
  position: "relative"
};

const desktopHighlightThumbImg = {
  width: "100%",
  height: "100%",
  objectFit: "cover",
  display: "block",
  filter: "brightness(0.96) contrast(1.01) saturate(1.06)"
};

const desktopHighlightPlayOverlay = {
  position: "absolute",
  top: "50%",
  left: "50%",
  transform: "translate(-50%, -50%)",
  width: "24px",
  height: "24px",
  borderRadius: "50%",
  background: "rgba(0,0,0,0.65)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
};

const desktopHighlightVipTag = {
  position: "absolute",
  top: 4,
  left: 4,
  background: "rgba(255, 215, 0, 0.9)",
  color: "#000",
  fontSize: "9px",
  fontWeight: "800",
  padding: "1px 5px",
  borderRadius: "4px"
};

const desktopHighlightInfo = {
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  gap: "4px"
};

const desktopHighlightCaption = {
  color: "#c4c4c8",
  fontSize: "13.5px",
  fontWeight: "600",
  margin: "0 0 5px 0",
  lineHeight: "1.4",
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
  overflow: "hidden"
};

const desktopHighlightMeta = {
  color: "#71767b",
  fontSize: "12px",
  display: "flex",
  alignItems: "center",
  gap: "6px"
};

const desktopHighlightSkeleton = {
  display: "flex",
  gap: "12px",
  padding: "10px 16px",
  alignItems: "center"
};

const desktopFooterStyle = {
  padding: "4px 8px",
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  flexShrink: 0
};

const desktopFooterLinks = {
  display: "flex",
  flexWrap: "wrap",
  gap: "8px 12px"
};

const desktopFooterLink = {
  color: "#71767b",
  fontSize: "12px",
  textDecoration: "none"
};

const desktopFooterCopy = {
  color: "#71767b",
  fontSize: "12px",
  marginTop: "4px"
};
