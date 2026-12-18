import React, { useState, useEffect } from "react";
import { User, MoreHorizontal } from "lucide-react";
import TwitterVerifiedBadge from "./TwitterVerifiedBadge";
import DirectMessageIcon from "./DirectMessageIcon";
import {
  AtelierWordmark,
  AtelierHomeGlyph,
  AtelierExploreGlyph,
  AtelierFollowingGlyph,
  AtelierCommunityGlyph,
  AtelierCreatorsGlyph,
  AtelierBellGlyph,
  AtelierProfileGlyph
} from "./AtelierIdentity";
import { APP_CONFIG } from "../config";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { promptLogin } from "../utils/toast";
import { formatStars, openStarStoreModal } from "../utils/stars";
import { navigateSpa } from "../utils/viewer";
import { StarMark } from "./StarEmblems";

/**
 * Reusable Desktop Left Sidebar (Twitter/X style navigation rail)
 * Used across Explore, Profile, and Creator Profile views.
 */
export default function DesktopLeftSidebar({
  user = null,
  activeNav = "explore", // "home" | "explore" | "community" | "creators" | "profile"
  activeTab = "for_you", // for_you | community
  onTabSwitch = null,
  communityCount = 0,
  selectedCategory = null,
  onSelectCategory = null,
  onNavigateHome = null,
  onProfileClick = null,
  onOpenDiscover = null,
  onPostClick = null,
  style = {}
}) {
  const categories = [
    { id: "trends", label: "Trends" },
    { id: "knacks", label: "Knacks" },
    { id: "hotties", label: "Hotties" },
    { id: "baddies", label: "Baddies" },
    { id: "amateurs", label: "Amateurs" },
    { id: "college", label: "College" },
    { id: "premium", label: "VIP Club", badge: "VIP" }
  ];

  const isLoggedIn = Boolean(user && (user.id || user.email));
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(() =>
    typeof window !== "undefined" ? Number(window.__unreadMessagesCount || 0) : 0
  );
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(() =>
    typeof window !== "undefined" ? Number(window.__unreadNotificationsCount || 0) : 0
  );

  useEffect(() => {
    const onUnreadChanged = (e) => {
      setUnreadMessagesCount(Number(e?.detail?.unreadCount ?? window.__unreadMessagesCount ?? 0));
    };
    const onNotifUnreadChanged = (e) => {
      setUnreadNotificationsCount(Number(e?.detail?.unreadCount ?? window.__unreadNotificationsCount ?? 0));
    };
    window.addEventListener("unreadMessagesChanged", onUnreadChanged);
    window.addEventListener("notificationsUnreadChanged", onNotifUnreadChanged);
    return () => {
      window.removeEventListener("unreadMessagesChanged", onUnreadChanged);
      window.removeEventListener("notificationsUnreadChanged", onNotifUnreadChanged);
    };
  }, []);

  const handleHome = () => {
    if (onNavigateHome) {
      onNavigateHome();
    } else if (typeof window !== "undefined" && window.__nhmSpaTabHandlerActive) {
      window.dispatchEvent(new CustomEvent("navigateToTab", { detail: "home" }));
    } else {
      window.location.href = "/?tab=home";
    }
  };

  const handleExplore = () => {
    if (onSelectCategory) onSelectCategory(null);
    if (onTabSwitch) onTabSwitch("for_you");
    if (!onTabSwitch && !onSelectCategory) {
      navigateSpa({ tab: "explore", exploreTab: "for_you" }, "/?tab=explore");
    }
  };

  const handleCommunity = () => {
    if (onTabSwitch) {
      onTabSwitch("community");
    } else {
      navigateSpa(
        { tab: "explore", exploreTab: "community" },
        "/?tab=explore&explore_tab=community"
      );
    }
  };

  const handleFollowing = () => {
    if (onTabSwitch) {
      if (onSelectCategory) onSelectCategory(null);
      onTabSwitch("following");
    } else {
      navigateSpa(
        { tab: "explore", exploreTab: "following" },
        "/?tab=explore&explore_tab=following"
      );
    }
  };

  const isExploreActive = activeNav === "explore" && !selectedCategory && activeTab === "for_you";
  const isFollowingActive = activeNav === "explore" && !selectedCategory && activeTab === "following";
  const isCommunityActive = (activeNav === "explore" && activeTab === "community") || activeNav === "community";
  const isProfileActive = activeNav === "profile";
  const isHomeActive = activeNav === "home";
  const isCreatorsActive = activeNav === "creators";

  return (
    <aside style={{ ...desktopLeftRailStyle, ...style }} className="custom-scrollbar">
      {/* Top Section: Logo + Navigation Menus + Categories */}
      <div style={{ display: "flex", flexDirection: "column" }}>
        
        {/* Brand / Wordmark */}
        <div 
          onClick={handleHome}
          style={desktopBrandHeaderStyle}
          title="NaijaHomemade"
        >
          <AtelierWordmark variant="rail" />
        </div>

        {/* Primary Menus */}
        <nav style={{ display: "flex", flexDirection: "column", gap: "3px", marginTop: "14px" }}>
          {/* Home */}
          <button
            type="button"
            onClick={handleHome}
            style={{
              ...desktopNavBtnStyle,
              background: isHomeActive ? "#17191d" : "transparent",
              borderLeft: isHomeActive ? "2px solid #2e323b" : "2px solid transparent"
            }}
            onMouseEnter={(e) => {
              if (!isHomeActive) e.currentTarget.style.background = "#17191d";
            }}
            onMouseLeave={(e) => {
              if (!isHomeActive) e.currentTarget.style.background = "transparent";
            }}
          >
            <div style={desktopNavIconBox}>
              <AtelierHomeGlyph size={21} active={isHomeActive} color={isHomeActive ? "#f3f4f6" : "#9ca3af"} />
            </div>
            <span style={{
              ...desktopNavLabelStyle,
              fontWeight: isHomeActive ? "600" : "500",
              color: isHomeActive ? "#f3f4f6" : "#9ca3af"
            }}>
              Home
            </span>
          </button>

          {/* Explore */}
          <button
            type="button"
            onClick={handleExplore}
            style={{
              ...desktopNavBtnStyle,
              background: isExploreActive ? "#17191d" : "transparent",
              borderLeft: isExploreActive ? "2px solid #2e323b" : "2px solid transparent"
            }}
            onMouseEnter={(e) => {
              if (!isExploreActive) e.currentTarget.style.background = "#17191d";
            }}
            onMouseLeave={(e) => {
              if (!isExploreActive) e.currentTarget.style.background = "transparent";
            }}
          >
            <div style={desktopNavIconBox}>
              <AtelierExploreGlyph size={21} active={isExploreActive} color={isExploreActive ? "#f3f4f6" : "#9ca3af"} />
            </div>
            <span style={{
              ...desktopNavLabelStyle,
              fontWeight: isExploreActive ? "600" : "500",
              color: isExploreActive ? "#f3f4f6" : "#9ca3af"
            }}>
              Explore
            </span>
          </button>

          {/* Following */}
          <button
            type="button"
            onClick={handleFollowing}
            style={{
              ...desktopNavBtnStyle,
              background: isFollowingActive ? "#17191d" : "transparent",
              borderLeft: isFollowingActive ? "2px solid #2e323b" : "2px solid transparent"
            }}
            onMouseEnter={(e) => {
              if (!isFollowingActive) e.currentTarget.style.background = "#17191d";
            }}
            onMouseLeave={(e) => {
              if (!isFollowingActive) e.currentTarget.style.background = "transparent";
            }}
          >
            <div style={desktopNavIconBox}>
              <AtelierFollowingGlyph size={21} active={isFollowingActive} color={isFollowingActive ? "#f3f4f6" : "#9ca3af"} />
            </div>
            <span style={{
              ...desktopNavLabelStyle,
              fontWeight: isFollowingActive ? "600" : "500",
              color: isFollowingActive ? "#f3f4f6" : "#9ca3af"
            }}>
              Following
            </span>
          </button>

          {/* Community */}
          <button
            type="button"
            onClick={handleCommunity}
            style={{
              ...desktopNavBtnStyle,
              background: isCommunityActive ? "#17191d" : "transparent",
              borderLeft: isCommunityActive ? "2px solid #2e323b" : "2px solid transparent"
            }}
            onMouseEnter={(e) => {
              if (!isCommunityActive) e.currentTarget.style.background = "#17191d";
            }}
            onMouseLeave={(e) => {
              if (!isCommunityActive) e.currentTarget.style.background = "transparent";
            }}
          >
            <div style={desktopNavIconBox}>
              <AtelierCommunityGlyph size={21} active={isCommunityActive} color={isCommunityActive ? "#f3f4f6" : "#9ca3af"} />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flex: 1 }}>
              <span style={{
                ...desktopNavLabelStyle,
                fontWeight: isCommunityActive ? "600" : "500",
                color: isCommunityActive ? "#f3f4f6" : "#9ca3af"
              }}>
                Community
              </span>
              {communityCount > 0 && (
                <span className="nhm-tabular" style={communityCountPillStyle}>
                  {communityCount}
                </span>
              )}
            </div>
          </button>

          {/* Creators */}
          <button
            type="button"
            onClick={() => onOpenDiscover && onOpenDiscover()}
            style={{
              ...desktopNavBtnStyle,
              background: isCreatorsActive ? "#17191d" : "transparent",
              borderLeft: isCreatorsActive ? "2px solid #2e323b" : "2px solid transparent"
            }}
            onMouseEnter={(e) => {
              if (!isCreatorsActive) e.currentTarget.style.background = "#17191d";
            }}
            onMouseLeave={(e) => {
              if (!isCreatorsActive) e.currentTarget.style.background = "transparent";
            }}
          >
            <div style={desktopNavIconBox}>
              <AtelierCreatorsGlyph size={21} active={isCreatorsActive} color={isCreatorsActive ? "#f3f4f6" : "#9ca3af"} />
            </div>
            <span style={{
              ...desktopNavLabelStyle,
              fontWeight: isCreatorsActive ? "600" : "500",
              color: isCreatorsActive ? "#f3f4f6" : "#9ca3af"
            }}>
              Creators
            </span>
          </button>

          {/* Messages */}
          <button
            type="button"
            onClick={() => {
              if (!isLoggedIn) {
                promptLogin("message", { intent: { type: "messages", partner: null } });
                return;
              }
              window.dispatchEvent(new CustomEvent("openMessages", { detail: null }));
            }}
            style={{
              ...desktopNavBtnStyle,
              background: "transparent"
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = "#17191d";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = "transparent";
            }}
          >
            <div style={desktopNavIconBox}>
              <DirectMessageIcon size={20} color="#9ca3af" strokeWidth={2.25} />
            </div>
            <span style={{
              ...desktopNavLabelStyle,
              fontWeight: "500",
              color: "#9ca3af"
            }}>
              Messages
            </span>
            {unreadMessagesCount > 0 && (
              <span className="nhm-tabular" style={{
                marginLeft: "auto",
                background: "#be123c",
                color: "#f3f4f6",
                fontSize: "10px",
                fontWeight: "800",
                padding: "2px 6px",
                borderRadius: "6px",
                minWidth: "18px",
                textAlign: "center"
              }}>
                {unreadMessagesCount > 99 ? "99+" : unreadMessagesCount}
              </span>
            )}
          </button>

          {/* Notifications */}
          <button
            type="button"
            onClick={() => {
              if (!isLoggedIn) {
                promptLogin("continue", { intent: { type: "notifications" } });
                return;
              }
              window.dispatchEvent(new CustomEvent("openNotifications"));
            }}
            style={{
              ...desktopNavBtnStyle,
              background: "transparent"
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = "#17191d";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = "transparent";
            }}
          >
            <div style={desktopNavIconBox}>
              <AtelierBellGlyph size={21} color="#9ca3af" strokeWidth={1.6} />
            </div>
            <span style={{
              ...desktopNavLabelStyle,
              fontWeight: "500",
              color: "#9ca3af"
            }}>
              Notifications
            </span>
            {unreadNotificationsCount > 0 && (
              <span className="nhm-tabular" style={{
                marginLeft: "auto",
                background: "#be123c",
                color: "#f3f4f6",
                fontSize: "10px",
                fontWeight: "800",
                padding: "2px 6px",
                borderRadius: "6px",
                minWidth: "18px",
                textAlign: "center"
              }}>
                {unreadNotificationsCount > 99 ? "99+" : unreadNotificationsCount}
              </span>
            )}
          </button>

          {/* Stars Wallet */}
          <button
            type="button"
            onClick={() => {
              if (!isLoggedIn) {
                promptLogin("continue", { intent: { type: "starStore" } });
                return;
              }
              openStarStoreModal();
            }}
            style={{
              ...desktopNavBtnStyle,
              background: "transparent"
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = "#17191d";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = "transparent";
            }}
          >
            <div style={desktopNavIconBox}>
              <StarMark size={20} tone={isLoggedIn && Number(user?.stars_balance || 0) > 0 ? "gold" : "muted"} />
            </div>
            <span style={{
              ...desktopNavLabelStyle,
              fontWeight: "600",
              color: "#e5e7eb"
            }}>
              Stars
            </span>
            {isLoggedIn && (
              <span style={{
                marginLeft: "auto",
                background: "#17191d",
                border: "1px solid #2e323b",
                color: "#f3f4f6",
                fontFamily: "var(--font-mono, monospace)",
                fontSize: "11px",
                fontWeight: "700",
                fontVariantNumeric: "tabular-nums",
                padding: "2px 8px",
                borderRadius: "6px"
              }}>
                {formatStars(user?.stars_balance || 0)}
              </span>
            )}
          </button>

          {/* Profile / Studio */}
          <button
            type="button"
            onClick={() => onProfileClick && onProfileClick()}
            style={{
              ...desktopNavBtnStyle,
              background: isProfileActive ? "#17191d" : "transparent",
              borderLeft: isProfileActive ? "2px solid #2e323b" : "2px solid transparent"
            }}
            onMouseEnter={(e) => {
              if (!isProfileActive) e.currentTarget.style.background = "#17191d";
            }}
            onMouseLeave={(e) => {
              if (!isProfileActive) e.currentTarget.style.background = "transparent";
            }}
          >
            <div style={desktopNavIconBox}>
              <AtelierProfileGlyph size={21} active={isProfileActive} color={isProfileActive ? "#f3f4f6" : "#9ca3af"} />
            </div>
            <span style={{
              ...desktopNavLabelStyle,
              fontWeight: isProfileActive ? "600" : "500",
              color: isProfileActive ? "#f3f4f6" : "#9ca3af"
            }}>
              {user ? (user.is_creator || user.role === "creator" ? "Creator Studio" : "Profile") : "Sign In"}
            </span>
          </button>
        </nav>

        {/* Divider */}
        <div style={desktopNavDividerStyle} />

        {/* Categories Section */}
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={desktopSectionHeaderStyle}>
            <span>COLLECTIONS</span>
            {selectedCategory && onSelectCategory && (
              <button
                type="button"
                onClick={() => onSelectCategory(null)}
                style={desktopClearCategoryBtn}
              >
                Reset
              </button>
            )}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
            {categories.map((cat) => {
              const isSelected = selectedCategory === cat.id;

              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    if (onSelectCategory) {
                      onSelectCategory(cat.id);
                    } else {
                      navigateSpa(
                        { tab: "explore", exploreTab: "for_you", category: cat.id },
                        `/?tab=explore&category=${cat.id}`
                      );
                    }
                  }}
                  style={{
                    ...desktopCategoryBtnStyle,
                    background: isSelected ? "#17191d" : "transparent",
                    color: isSelected ? "#f3f4f6" : "#9ca3af",
                    borderLeft: isSelected ? "2px solid #2e323b" : "2px solid transparent"
                  }}
                  onMouseEnter={(e) => {
                    if (!isSelected) e.currentTarget.style.background = "#17191d";
                  }}
                  onMouseLeave={(e) => {
                    if (!isSelected) e.currentTarget.style.background = "transparent";
                  }}
                >
                  <span style={{ fontSize: "13.5px", fontWeight: isSelected ? "600" : "500" }}>
                    {cat.label}
                  </span>

                  {cat.badge && (
                    <span style={{
                      fontFamily: "var(--font-mono, monospace)",
                      fontSize: "9.5px",
                      fontWeight: "700",
                      letterSpacing: "0.08em",
                      padding: "2px 6px",
                      borderRadius: "5px",
                      background: "#12141a",
                      border: "1px solid #22252c",
                      color: "#d1d5db"
                    }}>
                      {cat.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Twitter-style Large "Post" Button */}
        <button
          type="button"
          onClick={() => onPostClick && onPostClick()}
          style={desktopPostBtnStyle}
          title="Post a new video"
        >
          <span>Post</span>
        </button>
      </div>

      {/* Bottom User Profile Section */}
      <div style={{ marginTop: "24px" }}>
        {isLoggedIn ? (
          <div 
            onClick={() => onProfileClick && onProfileClick()}
            style={desktopUserPillStyle}
            title={`Logged in as ${user.display_name || user.username || "Creator"}`}
          >
            <img 
              src={resolveAvatar(user?.avatar_url, user?.display_name || user?.username, user?.id || user?.username)} 
              alt="User Avatar"
              loading="lazy"
              decoding="async"
              crossOrigin="anonymous"
              referrerPolicy="no-referrer-when-downgrade"
              onError={(e) => handleAvatarError(e, user?.display_name || user?.username, user?.id || user?.username)}
              style={desktopUserPillAvatar}
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                <span style={desktopUserPillName}>
                  {user.display_name || user.username || "Member"}
                </span>
                {(user.is_creator || user.role === "creator") && (
                  <TwitterVerifiedBadge size={14} style={{ flexShrink: 0 }} />
                )}
              </div>
              <span style={desktopUserPillHandle}>
                @{user.username || "user"}
              </span>
            </div>
            <MoreHorizontal size={18} color="#71767b" />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onProfileClick && onProfileClick()}
            style={desktopLoginPillBtn}
          >
            <User size={16} />
            <span>Log In / Sign Up</span>
          </button>
        )}
      </div>
    </aside>
  );
}

// 🟢 STYLES
const desktopLeftRailStyle = {
  width: "260px",
  height: "100vh",
  overflowY: "auto",
  position: "sticky",
  top: 0,
  flexShrink: 0,
  background: "#0a0b0d",
  borderRight: "none",
  padding: "16px 14px 20px 14px",
  display: "flex",
  flexDirection: "column",
  justifyContent: "space-between",
  boxSizing: "border-box"
};

const desktopBrandHeaderStyle = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  padding: "6px 10px",
  cursor: "pointer",
  borderRadius: "8px",
  transition: "background 0.2s ease",
  userSelect: "none"
};

const desktopNavBtnStyle = {
  display: "flex",
  alignItems: "center",
  gap: "12px",
  padding: "10px 12px",
  width: "100%",
  border: "none",
  background: "transparent",
  borderRadius: "9999px",
  cursor: "pointer",
  transition: "background 0.18s ease, color 0.18s ease",
  textAlign: "left",
  boxSizing: "border-box"
};

const desktopNavIconBox = {
  width: "24px",
  height: "24px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0
};

const desktopNavLabelStyle = {
  fontSize: "14px",
  fontWeight: "500",
  color: "#9ca3af",
  letterSpacing: "0.005em"
};

const desktopNavDividerStyle = {
  height: "1px",
  background: "#22252c",
  margin: "12px 6px"
};

const desktopSectionHeaderStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "4px 12px 6px 12px",
  fontFamily: "var(--font-mono, 'JetBrains Mono', monospace)",
  fontSize: "10px",
  fontWeight: "600",
  color: "#6b7280",
  letterSpacing: "0.08em"
};

const desktopClearCategoryBtn = {
  background: "none",
  border: "none",
  color: "#9ca3af",
  fontSize: "10.5px",
  fontWeight: "600",
  cursor: "pointer",
  padding: 0
};

const desktopCategoryBtnStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "7.5px 12px",
  width: "100%",
  border: "none",
  background: "transparent",
  borderRadius: "9999px",
  cursor: "pointer",
  transition: "background 0.18s ease, color 0.18s ease, border-color 0.18s ease",
  textAlign: "left",
  boxSizing: "border-box"
};

const desktopPostBtnStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  width: "100%",
  height: "40px",
  borderRadius: "9999px",
  background: "#f3f4f6",
  color: "#0a0b0d",
  border: "none",
  fontSize: "13.5px",
  fontWeight: "700",
  letterSpacing: "0.01em",
  cursor: "pointer",
  marginTop: "16px",
  boxShadow: "0 4px 16px rgba(0, 0, 0, 0.45)",
  transition: "opacity 0.2s ease, transform 0.15s ease",
  boxSizing: "border-box"
};

const desktopUserPillStyle = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  padding: "9px 10px",
  borderRadius: "9999px",
  cursor: "pointer",
  transition: "background 0.2s ease, border-color 0.2s ease",
  width: "100%",
  boxSizing: "border-box",
  background: "#17191d",
  border: "none"
};

const desktopUserPillAvatar = {
  width: "36px",
  height: "36px",
  borderRadius: "50%",
  objectFit: "cover",
  flexShrink: 0,
  border: "none"
};

const desktopUserPillName = {
  fontSize: "13.5px",
  fontWeight: "700",
  color: "#f3f4f6",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis"
};

const desktopUserPillHandle = {
  fontSize: "11.5px",
  color: "#9ca3af",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  display: "block"
};

const desktopLoginPillBtn = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  width: "100%",
  padding: "10px 14px",
  borderRadius: "9999px",
  background: "#17191d",
  border: "none",
  color: "#f3f4f6",
  fontSize: "13.5px",
  fontWeight: "700",
  cursor: "pointer",
  transition: "background 0.2s ease"
};

const communityCountPillStyle = {
  background: "#16181e",
  border: "none",
  color: "#d1d5db",
  fontFamily: "var(--font-mono, monospace)",
  fontSize: "10.5px",
  fontWeight: "700",
  padding: "2px 7px",
  borderRadius: "9999px",
  lineHeight: "1.3"
};
