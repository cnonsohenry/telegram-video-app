import React, { useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Camera,
  Loader2,
  Lock,
  ShieldCheck,
  Link2,
  Image as ImageIcon,
  ChevronRight
} from "lucide-react";
import { APP_CONFIG } from "../config";
import useModalHistory from "../hooks/useModalHistory";
import useUsernameAvailability from "../hooks/useUsernameAvailability";
import { resolveAvatar, handleAvatarError } from "../utils/avatar";
import { showToast } from "../utils/toast";
import MediaPickerSheet from "./MediaPickerSheet";
import { UsernameAvailabilityNotice } from "./AccountSecurityModals";
import {
  normalizeUsernameInput,
  syncAfterUsernameChange,
  updateAccountUsername,
  validateUsernameFormat
} from "../utils/accountSecurity";

const BANNER_PRESETS = [
  { label: "Luxury Noir", url: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=80" },
  { label: "Neon Glow", url: "https://images.unsplash.com/photo-1550684848-fac1c5b4e853?w=1200&q=80" },
  { label: "Sunset Gold", url: "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1200&q=80" },
  { label: "Cyber Velvet", url: "https://images.unsplash.com/photo-1518770660439-4636190af475?w=1200&q=80" }
];

export default function EditProfileModal({
  user,
  onClose,
  onUpdateSuccess,
  onOpenCreatorSetup,
  targetUserId = null,
  adminManageMode = false,
  zIndex = null
}) {
  const handleSafeClose = useModalHistory(true, onClose, "editProfile");
  const [subView, setSubView] = useState(null); // null | "links" | "cover"
  const handleCloseSubView = useModalHistory(
    Boolean(subView),
    () => setSubView(null),
    "editProfileSub"
  );

  const [displayName, setDisplayName] = useState(user?.display_name || user?.username || "");
  const [username, setUsername] = useState(user?.username || "");
  const [bio, setBio] = useState(user?.creator_bio || "");
  const [category, setCategory] = useState(
    user?.creator_category || (user?.is_creator ? "Model & Creator" : "Community Member")
  );
  const [subscriptionPrice, setSubscriptionPrice] = useState(
    user?.subscription_price ? String(user.subscription_price) : "0"
  );
  const [avatarUrl, setAvatarUrl] = useState(user?.avatar_url || "");
  const [bannerUrl, setBannerUrl] = useState(user?.banner_url || BANNER_PRESETS[0].url);
  const [customBanner, setCustomBanner] = useState("");
  const [location, setLocation] = useState(user?.location || "");
  const [website, setWebsite] = useState(user?.website || "");
  const [twitter, setTwitter] = useState(user?.social_links?.twitter || "");
  const [instagram, setInstagram] = useState(user?.social_links?.instagram || "");
  const [telegram, setTelegram] = useState(user?.social_links?.telegram || "");
  const [hideFollowList, setHideFollowList] = useState(
    Boolean(user?.settings?.hide_follow_list || user?.settings?.private_profile)
  );

  const [uploadingField, setUploadingField] = useState(null);
  const [mediaPickerTarget, setMediaPickerTarget] = useState(null); // "avatar" | "banner" | null
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const isAdminTargetMode = Boolean(adminManageMode || targetUserId);
  const isVerifiedCreator = Boolean(
    user?.role === "admin" ||
    (isAdminTargetMode && (user?.is_creator || user?.is_managed)) ||
    (user?.is_creator && (user?.is_managed || (user?.kyc_status === "verified" && user?.is_verified)))
  );

  const activeBanner = customBanner.trim() || bannerUrl;
  const activeLinksCount = [website, instagram, twitter, telegram].filter(
    (x) => x && x.trim().length > 0
  ).length;
  const cleanUsername = normalizeUsernameInput(username);
  const originalUsername = normalizeUsernameInput(user?.username || "");
  const isUsernameChanged = cleanUsername !== originalUsername;
  const usernameCheck = useUsernameAvailability(username, user?.username || "", !subView, targetUserId);

  const handleImageUpload = async (file, folder, field) => {
    if (!file) return;
    setError("");
    setUploadingField(field);
    try {
      const token = localStorage.getItem("token");
      const formData = new FormData();
      formData.append("image", file);
      formData.append("folder", folder);
      if (targetUserId) {
        formData.append("target_user_id", String(targetUserId));
      }

      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/upload-image`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to upload image");

      if (field === "avatar") {
        setAvatarUrl(data.url);
        if (data.user && onUpdateSuccess) {
          onUpdateSuccess(data.user, false);
        }
        window.dispatchEvent(
          new CustomEvent("userAvatarUpdated", {
            detail: {
              userId: data.user?.id || user?.id,
              username: data.user?.username || user?.username,
              avatarUrl: data.url
            }
          })
        );
        showToast("Profile photo updated!", "success");
      } else if (field === "banner") {
        setBannerUrl(data.url);
        setCustomBanner(data.url);
        showToast("Cover image uploaded", "success");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setUploadingField(null);
    }
  };

  const handleSubmit = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!displayName.trim()) {
      setError("Display name cannot be empty");
      return;
    }
    if (isUsernameChanged) {
      const formatCheck = validateUsernameFormat(cleanUsername);
      if (!formatCheck.valid) {
        setError(formatCheck.error);
        return;
      }
      if (usernameCheck.status === "checking") {
        setError("Checking username availability. Please wait a moment.");
        return;
      }
      if (usernameCheck.status === "taken") {
        setError(usernameCheck.error || "Username is already taken.");
        return;
      }
    }
    setIsLoading(true);
    setError("");

    try {
      const token = localStorage.getItem("token");
      if (!token) throw new Error("Authentication required");

      let updatedUsernameUser = null;
      if (isUsernameChanged) {
        const unameData = await updateAccountUsername(cleanUsername, { targetUserId });
        if (unameData?.user) {
          updatedUsernameUser = unameData.user;
          syncAfterUsernameChange(updatedUsernameUser, {
            skipSelfRefresh: isAdminTargetMode,
            oldUsername: isAdminTargetMode ? user?.username : null
          });
          onUpdateSuccess?.({ ...(user || {}), ...updatedUsernameUser }, false);
        }
      }

      const finalBanner = customBanner.trim() ? customBanner.trim() : bannerUrl;

      const payload = {
        ...(targetUserId ? { target_user_id: targetUserId } : {}),
        display_name: displayName.trim(),
        creator_bio: bio.trim(),
        creator_category: category.trim(),
        subscription_price: isVerifiedCreator ? Number(subscriptionPrice) || 0 : 0,
        avatar_url: avatarUrl.trim() || undefined,
        banner_url: finalBanner,
        location: location.trim(),
        website: website.trim(),
        social_links: {
          twitter: twitter.trim(),
          instagram: instagram.trim(),
          telegram: telegram.trim()
        }
      };

      const res = await fetch(`${APP_CONFIG.apiUrl}/api/creator/profile`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update profile");

      let updatedSettings = data.user?.settings || user?.settings || {};
      try {
        const sRes = await fetch(`${APP_CONFIG.apiUrl}/api/auth/settings`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            ...(targetUserId ? { target_user_id: targetUserId } : {}),
            settings: { hide_follow_list: hideFollowList }
          })
        });
        if (sRes.ok) {
          const sData = await sRes.json();
          if (sData.settings) updatedSettings = sData.settings;
        }
      } catch (_) {}

      const mergedUser = {
        ...(user || {}),
        ...(updatedUsernameUser || {}),
        ...data.user,
        ...(updatedUsernameUser?.username ? { username: updatedUsernameUser.username } : {}),
        settings: updatedSettings
      };

      if (updatedUsernameUser) {
        syncAfterUsernameChange(mergedUser, {
          skipSelfRefresh: isAdminTargetMode,
          oldUsername: isAdminTargetMode ? user?.username : null
        });
      }

      if (onUpdateSuccess) {
        onUpdateSuccess(mergedUser);
      }
      window.dispatchEvent(
        new CustomEvent("userAvatarUpdated", {
          detail: {
            userId: mergedUser?.id || user?.id,
            username: mergedUser?.username || user?.username,
            avatarUrl: mergedUser?.avatar_url || avatarUrl
          }
        })
      );
      showToast("Profile updated", "success");
      if (window.history.state?.editProfileSub) {
        window.history.go(-2);
        onClose();
      } else {
        handleSafeClose();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleBackNavigation = () => {
    if (subView) {
      handleCloseSubView();
    } else {
      handleSafeClose();
    }
  };

  const subTitles = {
    links: "Links",
    cover: "Profile cover"
  };

  return createPortal(
    <div style={{ ...fullscreenContainerStyle, ...(zIndex ? { zIndex } : {}) }}>
      {/* TOP NAVIGATION BAR */}
      <div style={topNavStyle}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
          <button
            type="button"
            onClick={handleBackNavigation}
            style={navBackBtnStyle}
            aria-label="Back"
          >
            <ArrowLeft size={26} strokeWidth={2.5} color="#f4f4f5" />
          </button>
          <h2 style={topNavTitleStyle}>
            {subView ? subTitles[subView] : (isAdminTargetMode ? `Edit @${user?.username || "profile"}` : "Edit profile")}
          </h2>
        </div>

        {subView ? (
          <button
            type="button"
            onClick={handleCloseSubView}
            style={topNavActionPillStyle}
          >
            Done
          </button>
        ) : (
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isLoading || Boolean(uploadingField)}
            style={{
              ...topNavActionPillStyle,
              opacity: isLoading || uploadingField ? 0.6 : 1
            }}
          >
            {isLoading ? <Loader2 size={16} className="animate-spin" /> : "Save"}
          </button>
        )}
      </div>

      {/* SCROLLABLE BODY */}
      <div className="custom-scrollbar" style={scrollAreaStyle}>
        <div style={innerContentStyle}>
          {error && (
            <div style={{ padding: "8px 18px 0 18px" }}>
              <div style={errorBannerStyle}>{error}</div>
            </div>
          )}

          {!subView ? (
            /* ==================== MAIN INSTAGRAM EDIT PROFILE VIEW ==================== */
            <div key="edit-main" style={{ animation: "editFadeIn 0.16s ease-out" }}>
              {/* Centered Profile Picture (Open Canvas, Zero Box) */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  padding: "14px 16px 18px 16px"
                }}
              >
                <button
                  type="button"
                  onClick={() => setMediaPickerTarget("avatar")}
                  style={{ cursor: "pointer", position: "relative", display: "block", background: "none", border: "none", padding: 0 }}
                >
                  <img
                    src={resolveAvatar(
                      avatarUrl || user?.avatar_url,
                      displayName || user?.username,
                      user?.id || user?.username
                    )}
                    alt="Avatar preview"
                    crossOrigin="anonymous"
                    referrerPolicy="no-referrer-when-downgrade"
                    style={{
                      display: "block",
                      width: "92px",
                      height: "92px",
                      borderRadius: "50%",
                      objectFit: "cover",
                      backgroundColor: "#27272a"
                    }}
                    onError={(e) => {
                      handleAvatarError(
                        e,
                        displayName || user?.username,
                        user?.id || user?.username
                      );
                    }}
                  />
                  {uploadingField === "avatar" && (
                    <div
                      style={{
                        position: "absolute",
                        inset: 0,
                        borderRadius: "50%",
                        backgroundColor: "rgba(9, 9, 11, 0.65)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center"
                      }}
                    >
                      <Loader2 size={22} className="animate-spin" color="#f4f4f5" />
                    </div>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setMediaPickerTarget("avatar")}
                  style={{ ...editPictureLinkStyle, background: "none", border: "none", padding: 0 }}
                >
                  <span>{uploadingField === "avatar" ? "Uploading..." : "Edit picture"}</span>
                </button>
              </div>

              {/* Clean Underlined Field Rows (No Outer Card, No Heavy Input Boxes) */}
              <div style={{ padding: "0 18px", display: "flex", flexDirection: "column", gap: "14px" }}>
                <OpenField label="Name">
                  <input
                    type="text"
                    required
                    maxLength={60}
                    placeholder="Display name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    style={openInputStyle}
                  />
                </OpenField>

                <OpenField label="Username">
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <span style={{ color: "#71717a", fontWeight: "700", fontSize: "15.5px" }}>@</span>
                    <input
                      type="text"
                      required
                      maxLength={30}
                      placeholder="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={username}
                      onChange={(e) => setUsername(e.target.value.replace(/\s+/g, ""))}
                      style={openInputStyle}
                    />
                  </div>
                  {isUsernameChanged && (
                    <UsernameAvailabilityNotice
                      status={usernameCheck.status}
                      error={usernameCheck.error}
                    />
                  )}
                </OpenField>

                <OpenField
                  label="Bio"
                  rightMeta={`${bio.length}/400`}
                >
                  <textarea
                    rows={3}
                    maxLength={400}
                    placeholder="Write a bio..."
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    style={{ ...openInputStyle, resize: "none", lineHeight: "1.45" }}
                  />
                </OpenField>

                <OpenField label="Category">
                  <input
                    type="text"
                    maxLength={50}
                    placeholder="Model, Creator, Lifestyle..."
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    style={openInputStyle}
                  />
                </OpenField>

                <OpenField label="Location">
                  <input
                    type="text"
                    maxLength={60}
                    placeholder="City or country"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    style={openInputStyle}
                  />
                </OpenField>

                {isVerifiedCreator && (
                  <OpenField label="Monthly VIP price (Stars · 100 Stars = $1)">
                    <input
                      type="number"
                      min={0}
                      step={100}
                      placeholder="0 for free (e.g. 1500)"
                      value={subscriptionPrice}
                      onChange={(e) => setSubscriptionPrice(e.target.value)}
                      style={openInputStyle}
                    />
                  </OpenField>
                )}
              </div>

              <div style={sectionSpacerStyle} />

              {/* Instagram-style Navigation Rows for Links, Cover, Monetization & Privacy */}
              <div style={{ paddingTop: "4px" }}>
                <div
                  style={navRowStyle}
                  onClick={() => setSubView("links")}
                  role="button"
                  tabIndex={0}
                >
                  <Link2 size={22} strokeWidth={1.75} color="var(--atelier-ivory, #f2efe9)" />
                  <span style={navRowLabelStyle}>Links</span>
                  <span style={navRowValueStyle}>
                    {activeLinksCount > 0 ? `${activeLinksCount} added` : "Add links"}
                  </span>
                  <ChevronRight size={20} strokeWidth={1.75} color="var(--atelier-muted, #8a877f)" />
                </div>

                <div
                  style={navRowStyle}
                  onClick={() => setSubView("cover")}
                  role="button"
                  tabIndex={0}
                >
                  <ImageIcon size={22} strokeWidth={1.75} color="var(--atelier-ivory, #f2efe9)" />
                  <span style={navRowLabelStyle}>Profile cover</span>
                  <div
                    style={{
                      width: "34px",
                      height: "22px",
                      borderRadius: "6px",
                      backgroundImage: `url(${activeBanner})`,
                      backgroundSize: "cover",
                      backgroundPosition: "center",
                      backgroundColor: "#16161a",
                      border: "1px solid var(--atelier-hairline, rgba(255, 255, 255, 0.068))",
                      marginRight: "8px",
                      flexShrink: 0
                    }}
                  />
                  <ChevronRight size={20} strokeWidth={1.75} color="var(--atelier-muted, #8a877f)" />
                </div>

                {!isAdminTargetMode && !isVerifiedCreator && onOpenCreatorSetup && (
                  <div
                    style={navRowStyle}
                    onClick={() => onOpenCreatorSetup()}
                    role="button"
                    tabIndex={0}
                  >
                    <ShieldCheck size={22} strokeWidth={1.75} color="#f3f4f6" />
                    <span style={navRowLabelStyle}>Switch to creator account</span>
                    <span style={{ fontSize: "13px", fontWeight: "600", color: "#d1d5db", marginRight: "8px" }}>
                      Verify
                    </span>
                    <ChevronRight size={20} strokeWidth={1.75} color="#8e929c" />
                  </div>
                )}

                <div
                  style={navRowStyle}
                  onClick={() => setHideFollowList((prev) => !prev)}
                  role="button"
                  tabIndex={0}
                >
                  <Lock size={22} strokeWidth={1.75} color="#f4f4f5" />
                  <div style={{ flex: 1, marginLeft: "16px", marginRight: "12px" }}>
                    <div style={{ fontSize: "15px", fontWeight: "600", color: "#f4f4f5" }}>
                      Private follow lists
                    </div>
                    <div style={{ fontSize: "12.5px", color: "#9ca3af", marginTop: "2px" }}>
                      Only you can view your followers & following
                    </div>
                  </div>
                  <div
                    style={{
                      width: "46px",
                      height: "26px",
                      borderRadius: "9999px",
                      backgroundColor: hideFollowList ? "#f3f4f6" : "#1b1e26",
                      border: "none",
                      position: "relative",
                      transition: "background-color 0.2s ease",
                      flexShrink: 0,
                      boxSizing: "border-box"
                    }}
                  >
                    <span
                      style={{
                        position: "absolute",
                        top: "2px",
                        left: hideFollowList ? "22px" : "2px",
                        width: "20px",
                        height: "20px",
                        borderRadius: "50%",
                        backgroundColor: hideFollowList ? "#09090b" : "#8a877f",
                        transition: "left 0.2s cubic-bezier(0.2, 0.8, 0.2, 1)"
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          ) : subView === "links" ? (
            /* ==================== SUB-VIEW: LINKS ==================== */
            <div
              key="edit-links"
              style={{
                padding: "12px 18px",
                display: "flex",
                flexDirection: "column",
                gap: "16px",
                animation: "editPushIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)"
              }}
            >
              <div style={{ fontSize: "13px", color: "#a1a1aa", lineHeight: "1.45" }}>
                Add external links and social usernames to display on your public profile.
              </div>

              <OpenField label="Website URL">
                <input
                  type="url"
                  placeholder="https://yoursite.com"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  style={openInputStyle}
                />
              </OpenField>

              <OpenField label="Instagram username">
                <input
                  type="text"
                  placeholder="username"
                  value={instagram}
                  onChange={(e) => setInstagram(e.target.value)}
                  style={openInputStyle}
                />
              </OpenField>

              <OpenField label="X / Twitter username">
                <input
                  type="text"
                  placeholder="username"
                  value={twitter}
                  onChange={(e) => setTwitter(e.target.value)}
                  style={openInputStyle}
                />
              </OpenField>

              <OpenField label="Telegram username">
                <input
                  type="text"
                  placeholder="username"
                  value={telegram}
                  onChange={(e) => setTelegram(e.target.value)}
                  style={openInputStyle}
                />
              </OpenField>
            </div>
          ) : (
            /* ==================== SUB-VIEW: PROFILE COVER ==================== */
            <div
              key="edit-cover"
              style={{
                padding: "12px 18px",
                display: "flex",
                flexDirection: "column",
                gap: "18px",
                animation: "editPushIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)"
              }}
            >
              <div
                style={{
                  width: "100%",
                  height: "150px",
                  borderRadius: "16px",
                  backgroundImage: `url(${activeBanner})`,
                  backgroundSize: "cover",
                  backgroundPosition: "center",
                  backgroundColor: "#18181b",
                  position: "relative",
                  overflow: "hidden"
                }}
              >
                <button
                  type="button"
                  onClick={() => setMediaPickerTarget("banner")}
                  style={{ ...bannerUploadBtnStyle, border: "none" }}
                >
                  {uploadingField === "banner" ? (
                    <Loader2 size={17} className="animate-spin" />
                  ) : (
                    <Camera size={17} strokeWidth={2.2} />
                  )}
                  <span>{uploadingField === "banner" ? "Uploading..." : "Upload photo"}</span>
                </button>
              </div>

              <div>
                <div style={{ fontSize: "13.5px", fontWeight: "700", color: "#a1a1aa", marginBottom: "10px" }}>
                  Presets
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  {BANNER_PRESETS.map((preset) => {
                    const isSelected = bannerUrl === preset.url && !customBanner;
                    return (
                      <button
                        type="button"
                        key={preset.label}
                        onClick={() => {
                          setBannerUrl(preset.url);
                          setCustomBanner("");
                        }}
                        style={{
                          height: "68px",
                          borderRadius: "16px",
                          backgroundImage: `linear-gradient(to top, rgba(10,11,13,0.78), rgba(10,11,13,0.12)), url(${preset.url})`,
                          backgroundSize: "cover",
                          backgroundPosition: "center",
                          border: "none",
                          boxShadow: isSelected ? "inset 0 0 0 2px #f3f4f6" : "none",
                          color: "#f4f4f5",
                          fontSize: "13px",
                          fontWeight: "700",
                          display: "flex",
                          alignItems: "flex-end",
                          padding: "10px",
                          cursor: "pointer"
                        }}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <style>{`
        @keyframes editFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes editPushIn {
          from { opacity: 0; transform: translateX(18px); }
          to { opacity: 1; transform: translateX(0); }
        }
      `}</style>
      <MediaPickerSheet
        isOpen={Boolean(mediaPickerTarget)}
        onClose={() => setMediaPickerTarget(null)}
        mediaType="image"
        captureMode={mediaPickerTarget === "avatar" ? "user" : "environment"}
        title={mediaPickerTarget === "avatar" ? "Edit profile picture" : "Upload profile cover"}
        subtitle="Choose a photo source from your device"
        onSelectFile={(file) => {
          const target = mediaPickerTarget;
          if (target === "avatar") {
            handleImageUpload(file, "avatars", "avatar");
          } else if (target === "banner") {
            handleImageUpload(file, "banners", "banner");
          }
        }}
      />
    </div>,
    document.body
  );
}

const OpenField = ({ label, rightMeta = null, children }) => (
  <div
    style={{
      borderBottom: "none",
      backgroundColor: "#111215",
      borderRadius: "16px",
      padding: "10px 14px 4px 14px"
    }}
  >
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "2px" }}>
      <label style={{ fontSize: "11px", fontWeight: "600", color: "#8e929c", textTransform: "uppercase", letterSpacing: "0.08em" }}>{label}</label>
      {rightMeta && <span className="nhm-tabular" style={{ fontSize: "11.5px", color: "#8e929c", fontWeight: "600" }}>{rightMeta}</span>}
    </div>
    {children}
  </div>
);

// STYLES
const fullscreenContainerStyle = {
  position: "fixed",
  inset: 0,
  zIndex: 1000100,
  backgroundColor: "#0a0b0d",
  color: "#f4f4f5",
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
  animation: "editFadeIn 0.16s ease-out"
};

const topNavStyle = {
  height: "52px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "0 16px",
  backgroundColor: "rgba(10, 11, 13, 0.92)",
  backdropFilter: "blur(16px)",
  WebkitBackdropFilter: "blur(16px)",
  borderBottom: "none",
  flexShrink: 0
};

const navBackBtnStyle = {
  background: "none",
  border: "none",
  color: "#f4f4f5",
  cursor: "pointer",
  minWidth: "48px",
  minHeight: "48px",
  width: "48px",
  height: "48px",
  borderRadius: "50%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 0,
  marginLeft: "-10px",
  outline: "none",
  touchAction: "manipulation",
  WebkitTapHighlightColor: "transparent"
};

const topNavTitleStyle = {
  margin: 0,
  fontFamily: "inherit",
  fontSize: "18px",
  fontWeight: "700",
  color: "#f4f4f5",
  letterSpacing: "-0.02em"
};

const topNavActionPillStyle = {
  backgroundColor: "#f3f4f6",
  color: "#0a0b0d",
  border: "none",
  borderRadius: "9999px",
  padding: "8px 18px",
  fontSize: "13px",
  fontWeight: "700",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center"
};

const scrollAreaStyle = {
  flex: 1,
  overflowY: "auto",
  WebkitOverflowScrolling: "touch",
  overscrollBehaviorY: "contain",
  display: "flex",
  flexDirection: "column"
};

const innerContentStyle = {
  width: "100%",
  maxWidth: "600px",
  margin: "0 auto",
  paddingBottom: "56px",
  boxSizing: "border-box"
};

const editPictureLinkStyle = {
  marginTop: "10px",
  fontSize: "13.5px",
  fontWeight: "600",
  color: "#e5e7eb",
  cursor: "pointer"
};

const openInputStyle = {
  width: "100%",
  background: "transparent",
  border: "none",
  padding: "6px 0 8px 0",
  color: "#f4f4f5",
  fontSize: "15px",
  fontWeight: "500",
  outline: "none",
  boxSizing: "border-box",
  fontFamily: "inherit"
};

const sectionSpacerStyle = {
  height: "0px",
  backgroundColor: "transparent",
  margin: "12px 18px 4px 18px"
};

const navRowStyle = {
  display: "flex",
  alignItems: "center",
  padding: "15px 18px",
  cursor: "pointer"
};

const navRowLabelStyle = {
  flex: 1,
  marginLeft: "16px",
  fontSize: "15px",
  fontWeight: "500",
  color: "#f4f4f5"
};

const navRowValueStyle = {
  fontSize: "13px",
  fontWeight: "500",
  color: "var(--atelier-muted, #8a877f)",
  marginRight: "8px"
};

const bannerUploadBtnStyle = {
  position: "absolute",
  bottom: "12px",
  right: "12px",
  backgroundColor: "rgba(9, 9, 11, 0.78)",
  backdropFilter: "blur(8px)",
  WebkitBackdropFilter: "blur(8px)",
  padding: "8px 14px",
  borderRadius: "18px",
  fontSize: "12.5px",
  color: "#f4f4f5",
  fontWeight: "700",
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  cursor: "pointer"
};

const errorBannerStyle = {
  padding: "12px 14px",
  backgroundColor: "rgba(225, 29, 72, 0.14)",
  borderRadius: "12px",
  color: "#f43f5e",
  fontSize: "13.5px",
  fontWeight: "600"
};
