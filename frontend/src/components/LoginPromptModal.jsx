import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { 
  X, Heart, MessageCircle, Bookmark, UserPlus, Crown, Lock, ArrowRight, Sparkles, Download, Flag, Repeat2, Volume2 
} from "lucide-react";
import useModalHistory from "../hooks/useModalHistory";
import { useMotionPresence, MOTION_DURATIONS } from "../hooks/useMotionPresence";
import { AtelierCrest } from "./AtelierIdentity";
import { trackEvent } from "../utils/behaviorTracker";
import { clearAuthReturnState } from "../utils/authReturnState";

export default function LoginPromptModal({ isOpen, action = "continue", onClose, onLogin }) {
  const handleSafeClose = useModalHistory(isOpen, onClose, "loginPrompt");
  const presence = useMotionPresence(Boolean(isOpen), MOTION_DURATIONS.sheet);
  const [isDesktop, setIsDesktop] = useState(typeof window !== "undefined" ? window.innerWidth >= 640 : false);

  useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth >= 640);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  if (!presence.mounted) return null;

  const getActionConfig = (act) => {
    switch (act) {
      case "like":
        return {
          title: "Sign in to Like Videos",
          subtitle: "Create a free account to like videos, support creators, and personalize your feed.",
          icon: Heart,
          iconColor: "#f43f5e",
          iconBg: "rgba(244, 63, 94, 0.07)",
          iconBorder: "rgba(244, 63, 94, 0.2)"
        };
      case "comment":
        return {
          title: "Join the Conversation",
          subtitle: "Sign in to share your thoughts, drop reactions, and interact directly with creators.",
          icon: MessageCircle,
          iconColor: "#e5e7eb",
          iconBg: "#16181e",
          iconBorder: "transparent"
        };
      case "message":
        return {
          title: "Sign in to Send Messages",
          subtitle: "Sign in to message creators you're subscribed to and connect directly with community members.",
          icon: MessageCircle,
          iconColor: "#e5e7eb",
          iconBg: "#16181e",
          iconBorder: "transparent"
        };
      case "save":
        return {
          title: "Save to Your Archive",
          subtitle: "Sign in to bookmark videos and access your private saved collection anytime.",
          icon: Bookmark,
          iconColor: "#e5e7eb",
          iconBg: "#16181e",
          iconBorder: "transparent"
        };
      case "follow":
        return {
          title: "Follow This Creator",
          subtitle: "Sign in to follow creators, get notified of fresh uploads, and see their latest drops.",
          icon: UserPlus,
          iconColor: "#f3f4f6",
          iconBg: "#16181e",
          iconBorder: "transparent"
        };
      case "subscribe":
        return {
          title: "Unlock VIP Access",
          subtitle: "Sign in to subscribe to VIP exclusive series, uncut episodes, and premium creator perks.",
          icon: Crown,
          iconColor: "#fda4af",
          iconBg: "rgba(225, 29, 72, 0.12)",
          iconBorder: "transparent"
        };
      case "upload":
        return {
          title: "Publish on NaijaHomemade",
          subtitle: "Sign in or set up your creator profile to upload videos directly to the Community feed.",
          icon: Lock,
          iconColor: "#e5e7eb",
          iconBg: "#16181e",
          iconBorder: "transparent"
        };
      case "download":
        return {
          title: "Sign in to Download",
          subtitle: "Create a free account and verify your email to save clips offline anytime.",
          icon: Download,
          iconColor: "#f3f4f6",
          iconBg: "#16181e",
          iconBorder: "transparent"
        };
      case "report":
        return {
          title: "Sign in to Report",
          subtitle: "Create a free account and verify your email to report inappropriate content and keep the community safe.",
          icon: Flag,
          iconColor: "#fb7185",
          iconBg: "rgba(251, 113, 133, 0.1)",
          iconBorder: "transparent"
        };
      case "repost":
        return {
          title: "Sign in to Repost",
          subtitle: "Create a free account to repost clips you love and share them with your followers.",
          icon: Repeat2,
          iconColor: "#34d399",
          iconBg: "rgba(52, 211, 153, 0.1)",
          iconBorder: "transparent"
        };
      case "unmute":
        return {
          title: "Sign in to Unmute Sound",
          subtitle: "Create a free account to watch Explore feed videos with full audio and personalize your experience.",
          icon: Volume2,
          iconColor: "#e5e7eb",
          iconBg: "#16181e",
          iconBorder: "transparent"
        };
      default:
        return {
          title: "Account Required",
          subtitle: "Sign in or create a free account to unlock interactive features and access your dashboard.",
          icon: Lock,
          iconColor: "#e5e7eb",
          iconBg: "#16181e",
          iconBorder: "transparent"
        };
    }
  };

  const config = getActionConfig(action);
  const Icon = config.icon;
  const handleDismissPrompt = () => {
    clearAuthReturnState();
    handleSafeClose();
  };

  const content = (
    <div 
      style={{
        ...overlayStyle,
        alignItems: isDesktop ? "center" : "flex-end",
        pointerEvents: presence.isExiting ? "none" : "auto",
        animation: presence.isExiting
          ? "nhmBackdropOut 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
          : "nhmBackdropIn 180ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
      }} 
      onClick={handleDismissPrompt}
    >
      <div 
        style={{
          ...cardStyle,
          borderRadius: isDesktop ? "24px" : "24px 24px 0 0",
          border: "none",
          animation: presence.isExiting
            ? (isDesktop
                ? "nhmCardOut 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
                : "nhmSheetDown 185ms cubic-bezier(0.32, 0.72, 0, 1) forwards")
            : (isDesktop
                ? "nhmCardIn 210ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
                : "nhmSheetUp 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards")
        }} 
        onClick={(e) => e.stopPropagation()}
      >
        {/* Subtle calm neutral top sheen */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: "inherit",
            pointerEvents: "none",
            background: "radial-gradient(ellipse 80% 45% at 50% 0%, rgba(255, 255, 255, 0.045), transparent 70%)"
          }}
          aria-hidden="true"
        />

        {/* Mobile Top Drag Handle Indicator */}
        {!isDesktop && (
          <div style={dragHandleWrapper}>
            <div style={dragHandlePill} />
          </div>
        )}

        <button 
          type="button"
          className="nhm-tactile"
          onClick={() => {
            trackEvent("login_prompt_dismiss", {
              event_category: "auth",
              target_type: "auth",
              target_id: action,
              dedupMs: 1000,
            });
            handleDismissPrompt();
          }}
          style={closeBtnStyle}
          aria-label="Close"
          onMouseEnter={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.12)"}
          onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.06)"}
        >
          <X size={18} color="#a1a1aa" />
        </button>

        <div style={{
          ...iconContainerStyle,
          backgroundColor: config.iconBg,
          borderColor: config.iconBorder
        }}>
          <Icon size={22} color={config.iconColor} />
        </div>

        <div style={titleStyle}>
          {config.title}
        </div>

        <div style={subtitleStyle}>
          {config.subtitle}
        </div>

        <div style={perksRowStyle}>
          <div style={perkPillStyle}>
            <AtelierCrest size={12} />
            <span>Free Membership</span>
          </div>
          <div style={perkPillStyle}>
            <span>Takes 10 seconds</span>
          </div>
        </div>

        <div style={actionsContainerStyle}>
          <button 
            type="button" 
            className="nhm-tactile"
            onClick={() => {
              trackEvent("login_prompt_cta", {
                event_category: "auth",
                target_type: "auth",
                target_id: "signup",
                metadata: { action },
              });
              if (typeof handleSafeClose?.transition === "function") {
                handleSafeClose.transition("authModal");
              }
              if (onClose) onClose();
              if (onLogin) onLogin("signup");
            }}
            style={primaryBtnStyle}
          >
            <span>Create Free Account</span>
            <ArrowRight size={15} strokeWidth={1.8} />
          </button>

          <button
            type="button"
            className="nhm-tactile"
            onClick={() => {
              trackEvent("login_prompt_cta", {
                event_category: "auth",
                target_type: "auth",
                target_id: "login",
                metadata: { action },
              });
              if (typeof handleSafeClose?.transition === "function") {
                handleSafeClose.transition("authModal");
              }
              if (onClose) onClose();
              if (onLogin) onLogin("login");
            }}
            style={{
              width: "100%",
              backgroundColor: "#16181e",
              color: "#e5e7eb",
              border: "none",
              borderRadius: "9999px",
              padding: "13px 18px",
              fontSize: "13.5px",
              fontWeight: "600",
              cursor: "pointer"
            }}
          >
            I already have an account · Log in
          </button>

          <button 
            type="button" 
            className="nhm-tactile"
            onClick={handleDismissPrompt}
            style={secondaryBtnStyle}
            onMouseEnter={(e) => e.currentTarget.style.color = "#f4f4f5"}
            onMouseLeave={(e) => e.currentTarget.style.color = "#71717a"}
          >
            Maybe Later
          </button>
        </div>
      </div>

      <style>{`
        @keyframes promptSlideUp {
          from { transform: translateY(100%); opacity: 0.9; }
          to { transform: translateY(0); opacity: 1; }
        }
        @keyframes promptFadeScale {
          from { transform: scale(0.96); opacity: 0; }
          to { transform: scale(1); opacity: 1; }
        }
      `}</style>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(content, document.body)
    : content;
}

const overlayStyle = {
  position: "fixed",
  inset: 0,
  zIndex: 2000100,
  backgroundColor: "rgba(0, 0, 0, 0.34)",
  backdropFilter: "none",
  WebkitBackdropFilter: "none",
  display: "flex",
  justifyContent: "center",
  padding: "0"
};

const cardStyle = {
  width: "100%",
  maxWidth: "420px",
  backgroundColor: "#0e0f13",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  padding: "16px 20px max(24px, env(safe-area-inset-bottom, 24px))",
  boxSizing: "border-box",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  textAlign: "center",
  position: "relative",
  boxShadow: "0 10px 30px rgba(0, 0, 0, 0.32)"
};

const dragHandleWrapper = {
  width: "100%",
  display: "flex",
  justifyContent: "center",
  paddingBottom: "14px",
  cursor: "grab"
};

const dragHandlePill = {
  width: "36px",
  height: "3.5px",
  borderRadius: "9999px",
  backgroundColor: "rgba(255, 255, 255, 0.18)"
};

const closeBtnStyle = {
  position: "absolute",
  top: "12px",
  right: "12px",
  background: "#16181e",
  border: "none",
  borderRadius: "50%",
  width: "40px",
  height: "40px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  transition: "all 0.15s ease"
};

const iconContainerStyle = {
  width: "48px",
  height: "48px",
  borderRadius: "50%",
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  marginBottom: "12px",
  marginTop: "2px"
};

const titleStyle = {
  fontFamily: "inherit",
  fontSize: "19px",
  fontWeight: "700",
  color: "#f4f4f5",
  letterSpacing: "-0.02em",
  marginBottom: "6px"
};

const subtitleStyle = {
  fontSize: "13px",
  color: "#9ca3af",
  lineHeight: "1.5",
  marginBottom: "16px",
  maxWidth: "340px"
};

const perksRowStyle = {
  display: "flex",
  gap: "8px",
  marginBottom: "20px"
};

const perkPillStyle = {
  background: "#16181e",
  border: "none",
  borderRadius: "9999px",
  padding: "5px 12px",
  fontSize: "11px",
  color: "#d1d5db",
  display: "flex",
  alignItems: "center",
  gap: "6px",
  fontWeight: "500"
};

const actionsContainerStyle = {
  width: "100%",
  display: "flex",
  flexDirection: "column",
  gap: "8px"
};

const primaryBtnStyle = {
  width: "100%",
  padding: "14px",
  borderRadius: "9999px",
  border: "none",
  backgroundColor: "#f3f4f6",
  color: "#0a0b0d",
  fontSize: "14px",
  fontWeight: "700",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  transition: "all 0.15s ease"
};

const secondaryBtnStyle = {
  width: "100%",
  padding: "11px",
  borderRadius: "9999px",
  border: "none",
  background: "transparent",
  color: "#71717a",
  fontSize: "13px",
  fontWeight: "500",
  cursor: "pointer",
  transition: "all 0.15s ease"
};
