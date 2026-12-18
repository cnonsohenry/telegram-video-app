import React, { useState, useEffect, useRef } from "react";
import {
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  Check,
  Compass,
  Eye,
  EyeOff,
  Lock,
  MessageCircle,
  Play,
  Sparkles,
  UserCheck,
  X
} from "lucide-react";
import { APP_CONFIG } from "../config";
import { AtelierCrest, AtelierWordmark } from "./AtelierIdentity";
import NativeSelectSheet from "./NativeSelectSheet";
import useUsernameAvailability from "../hooks/useUsernameAvailability";
import { UsernameAvailabilityNotice } from "./AccountSecurityModals";
import { normalizeUsernameInput } from "../utils/accountSecurity";
import { trackEvent } from "../utils/behaviorTracker";
import { captureAuthReturnState } from "../utils/authReturnState";

const CREATOR_CATEGORIES = [
  "Model & Glamour",
  "Lifestyle & Vlogs",
  "Baddies & Dance",
  "VIP Exclusive",
  "Fitness & Wellness",
  "Cosplay & Fantasy"
];

/**
 * Calm dark field with generous touch target, neutral focus ring, and minimal clutter.
 */
const AuthField = ({
  label,
  type = "text",
  value,
  onChange,
  rightIcon,
  prefix,
  statusColor,
  ...props
}) => {
  const [isFocused, setIsFocused] = useState(false);
  const active = isFocused || Boolean(prefix) || (value !== undefined && String(value).length > 0);

  let borderColor = "rgba(255, 255, 255, 0.085)";
  if (statusColor) borderColor = statusColor;
  else if (isFocused) borderColor = "rgba(243, 244, 246, 0.25)";

  return (
    <div style={{ position: "relative", width: "100%" }}>
      <label
        style={{
          position: "absolute",
          left: "16px",
          top: active ? "9px" : "50%",
          transform: active ? "none" : "translateY(-50%)",
          fontSize: active ? "11px" : "14.5px",
          letterSpacing: active ? "0.02em" : "0",
          color: active ? (isFocused ? "#e5e7eb" : "#8e929c") : "#6b7280",
          fontWeight: active ? "600" : "500",
          pointerEvents: "none",
          transition: "all 0.18s cubic-bezier(0.22, 1, 0.36, 1)"
        }}
      >
        {label}
      </label>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          width: "100%",
          minHeight: "56px",
          backgroundColor: isFocused ? "#1b1e26" : "#14161b",
          border: statusColor ? `1px solid ${statusColor}` : "none",
          borderRadius: "18px",
          padding: rightIcon ? "22px 48px 8px 16px" : "22px 16px 8px 16px",
          boxSizing: "border-box",
          transition: "background-color 0.2s ease, box-shadow 0.2s ease",
          boxShadow: "none"
        }}
      >
        {prefix && (
          <span
            style={{
              color: "#8a877f",
              fontWeight: "600",
              fontSize: "15.5px",
              marginRight: "4px",
              lineHeight: 1.2
            }}
          >
            {prefix}
          </span>
        )}
        <input
          type={type}
          value={value}
          onChange={onChange}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          style={{
            flex: 1,
            minWidth: 0,
            background: "transparent",
            border: "none",
            outline: "none",
            color: "var(--atelier-ivory, #f2efe9)",
            fontSize: "15px",
            fontWeight: "500",
            padding: 0,
            lineHeight: 1.3
          }}
          {...props}
        />
      </div>

      {rightIcon && (
        <div
          style={{
            position: "absolute",
            right: "12px",
            top: "50%",
            transform: "translateY(-50%)",
            display: "flex",
            alignItems: "center",
            zIndex: 2
          }}
        >
          {rightIcon}
        </div>
      )}
    </div>
  );
};

export default function AuthForm({
  onLoginSuccess,
  onClose,
  initialMode = "welcome",
  initialAccountType = "member"
}) {
  // Views: "welcome" | "role" | "credentials" | "identity" | "login"
  const [view, setView] = useState(() => {
    if (initialMode === "login") return "login";
    if (initialMode === "signup") {
      return initialAccountType === "creator" ? "credentials" : "role";
    }
    return "welcome";
  });

  const [accountType, setAccountType] = useState(
    initialAccountType === "creator" ? "creator" : "member"
  );
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 640 : false
  );

  const [formData, setFormData] = useState({
    email: "",
    password: "",
    username: "",
    display_name: "",
    creator_category: "Model & Glamour",
    subscription_price: 0
  });

  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [logoFailed, setLogoFailed] = useState(false);

  const isSucceeded = useRef(false);
  const hasPromptedGoogle = useRef(false);
  const googleSignInRef = useRef(null);

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 640);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const isIdentityStep = view === "identity";
  const usernameCheck = useUsernameAvailability(formData.username, "", isIdentityStep);

  const showGoogleButton = view === "welcome" || view === "login";

  const syncReturnStateBeforeAuth = () => {
    if (typeof window === "undefined") return;
    if (typeof window.__nhmCaptureAuthReturnState === "function") {
      window.__nhmCaptureAuthReturnState();
    } else {
      captureAuthReturnState();
    }
  };

  useEffect(() => {
    syncReturnStateBeforeAuth();
  }, [showGoogleButton]);

  useEffect(() => {
    if (!showGoogleButton) return undefined;
    let isMounted = true;
    let timer = null;

    const initGoogle = () => {
      if (!isMounted || isSucceeded.current) return;
      if (!window.google?.accounts?.id) {
        timer = setTimeout(initGoogle, 200);
        return;
      }

      try {
        window.google.accounts.id.initialize({
          client_id: import.meta.env.VITE_GOOGLE_CLIENT_ID,
          ux_mode: "redirect",
          login_uri: `${APP_CONFIG.apiUrl}/api/auth/google/callback`,
          callback: handleGoogleResponse,
          use_fedcm_for_prompt: true
        });

        const container = googleSignInRef.current || document.getElementById("googleSignInDiv");
        if (container) {
          const btnWidth = isDesktop
            ? "360"
            : String(Math.min(360, Math.max(240, window.innerWidth - 56)));
          container.innerHTML = "";
          window.google.accounts.id.renderButton(container, {
            theme: "filled_black",
            size: "large",
            shape: "pill",
            text: view === "welcome" ? "continue_with" : "signin_with",
            width: btnWidth
          });
        }

        if (!hasPromptedGoogle.current) {
          hasPromptedGoogle.current = true;
          try {
            window.google.accounts.id.prompt();
          } catch (_) {}
        }
      } catch (err) {
        console.warn("Google Sign-In initialization warning:", err);
      }
    };

    timer = setTimeout(initGoogle, 80);
    return () => {
      isMounted = false;
      if (timer) clearTimeout(timer);
    };
  }, [showGoogleButton, view, isDesktop]);

  const handleGoogleResponse = async (response) => {
    if (isSucceeded.current) return;
    setIsLoading(true);
    setError("");

    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/auth/google`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: response.credential })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Google login failed");

      isSucceeded.current = true;
      onLoginSuccess(data.user, data.token);
    } catch (err) {
      if (!isSucceeded.current) {
        trackEvent("login_failed", {
          event_category: "auth",
          target_type: "auth",
          target_id: "google",
          metadata: { message: err.message },
        });
        setError(err.message);
      }
    } finally {
      if (!isSucceeded.current) setIsLoading(false);
    }
  };

  const latestViewRef = useRef(view);
  const latestAccountTypeRef = useRef(accountType);
  latestViewRef.current = view;
  latestAccountTypeRef.current = accountType;

  useEffect(() => {
    if (view && view !== "welcome") {
      trackEvent("auth_step_view", {
        event_category: "auth",
        target_type: "auth_step",
        target_id: view,
        metadata: { account_type: accountType },
        dedupMs: 500,
      });
    }
  }, [view, accountType]);

  useEffect(() => {
    return () => {
      if (!isSucceeded.current) {
        trackEvent("auth_modal_abandon", {
          event_category: "auth",
          target_type: "auth_step",
          target_id: latestViewRef.current || "welcome",
          metadata: { account_type: latestAccountTypeRef.current },
        });
      }
    };
  }, []);

  const navigateView = (nextView) => {
    setError("");
    if (nextView === "role") {
      trackEvent("signup_start", {
        event_category: "auth",
        target_type: "auth",
        target_id: "role_select",
        dedupMs: 2000,
      });
    }
    setView(nextView);
  };

  const handleBackStep = () => {
    setError("");
    if (view === "identity") setView("credentials");
    else if (view === "credentials") setView("role");
    else if (view === "role" || view === "login") setView("welcome");
  };

  const handleContinueCredentials = (e) => {
    e.preventDefault();
    setError("");

    const emailClean = formData.email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailClean)) {
      setError("Please enter a valid email address.");
      return;
    }
    if (!formData.password || formData.password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    if (!formData.username.trim()) {
      const suggested = emailClean
        .split("@")[0]
        .replace(/[^a-zA-Z0-9_-]/g, "")
        .toLowerCase()
        .slice(0, 24);
      if (suggested.length >= 3) {
        setFormData((prev) => ({ ...prev, username: suggested }));
      }
    }
    setView("identity");
  };

  const handleSubmitAuth = async (e) => {
    e.preventDefault();
    if (isSucceeded.current) return;

    if (view === "credentials") {
      handleContinueCredentials(e);
      return;
    }

    const isSignup = view === "identity";
    const cleanUsername = normalizeUsernameInput(formData.username).toLowerCase();

    if (isSignup) {
      if (cleanUsername.length < 3) {
        setError("Username must be at least 3 characters.");
        return;
      }
      if (usernameCheck.status === "checking") {
        setError("Checking username availability...");
        return;
      }
      if (usernameCheck.status === "taken" || usernameCheck.status === "invalid") {
        setError(usernameCheck.error || "Please choose an available username.");
        return;
      }
    }

    setIsLoading(true);
    setError("");

    const endpoint = isSignup ? "/api/auth/register" : "/api/auth/login";
    const isCreatorSignup = isSignup && accountType === "creator";

    const payload = isSignup
      ? {
          email: formData.email.trim(),
          password: formData.password,
          username: cleanUsername,
          is_creator: isCreatorSignup,
          display_name: isCreatorSignup
            ? formData.display_name.trim() || cleanUsername
            : undefined,
          creator_category: isCreatorSignup ? formData.creator_category : undefined,
          subscription_price: isCreatorSignup ? Number(formData.subscription_price) || 0 : undefined
        }
      : {
          email: formData.email.trim(),
          password: formData.password
        };

    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Authentication failed");

      isSucceeded.current = true;
      onLoginSuccess(data.user, data.token);
    } catch (err) {
      if (!isSucceeded.current) setError(err.message);
    } finally {
      if (!isSucceeded.current) setIsLoading(false);
    }
  };

  const openLegal = (e, pageId) => {
    e.preventDefault();
    window.dispatchEvent(new CustomEvent("openLegalPage", { detail: pageId }));
  };

  const onboardingStepIndex =
    view === "role" ? 1 : view === "credentials" ? 2 : view === "identity" ? 3 : 0;

  const isEmailPasswordValid =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim()) && formData.password.length >= 6;

  const canFinishSignup =
    !isLoading &&
    formData.username.trim().length >= 3 &&
    usernameCheck.status === "available";

  const usernameBorderColor =
    usernameCheck.status === "taken" || usernameCheck.status === "invalid"
      ? "#f87171"
      : usernameCheck.status === "available"
        ? "#34d399"
        : null;

  const brandName = `${APP_CONFIG.appNamePrefix || "Naija"}${APP_CONFIG.appNameSuffix || "Homemade"}`;

  return (
    <div style={backdropContainerStyle} onClick={(e) => e.stopPropagation()}>
      {/* Subtle monochrome top radial sheen (Zero harsh red wash) */}
      <div style={ambientSheenStyle} aria-hidden="true" />

      {/* Spacious Top Navigation Bar */}
      <div style={topNavBarStyle}>
        <div style={navEdgeSlotStyle}>
          {view !== "welcome" && (
            <button
              type="button"
              onClick={handleBackStep}
              className="nhm-tactile"
              style={navIconBtnStyle}
              aria-label="Back"
            >
              <ArrowLeft size={19} strokeWidth={1.6} color="var(--atelier-ivory, #f2efe9)" />
            </button>
          )}
        </div>

        {/* Calm Minimalist 3-Step Onboarding Progress Track */}
        {onboardingStepIndex > 0 && (
          <div style={progressWrapperStyle} aria-label={`Step ${onboardingStepIndex} of 3`}>
            <div style={progressTrackRowStyle}>
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  style={{
                    ...progressSegmentStyle,
                    backgroundColor:
                      idx <= onboardingStepIndex
                        ? "#f3f4f6"
                        : "rgba(255, 255, 255, 0.12)"
                  }}
                />
              ))}
            </div>
            <span className="nhm-tabular" style={progressCaptionStyle}>STEP 0{onboardingStepIndex} / 03</span>
          </div>
        )}

        <div style={{ ...navEdgeSlotStyle, justifyContent: "flex-end" }}>
          <button
            type="button"
            onClick={onClose}
            className="nhm-tactile"
            style={navIconBtnStyle}
            aria-label="Close"
          >
            <X size={18} strokeWidth={1.75} color="#f4f4f5" />
          </button>
        </div>
      </div>

      {/* Main Content Area with Generous Negative Space */}
      <div
        style={{
          ...scrollShellStyle,
          justifyContent: isDesktop ? "center" : "flex-start"
        }}
      >
        <div
          style={{
            ...authCardStyle,
            backgroundColor: isDesktop ? "rgba(14, 15, 19, 0.94)" : "transparent",
            backdropFilter: isDesktop ? "blur(12px)" : "none",
            WebkitBackdropFilter: isDesktop ? "blur(12px)" : "none",
            border: isDesktop ? "1px solid rgba(255, 255, 255, 0.08)" : "none",
            borderRadius: isDesktop ? "24px" : "0",
            padding: isDesktop ? "38px 34px 32px" : "12px 24px 32px",
            margin: isDesktop ? "auto 0" : "8px 0 auto",
            boxShadow: isDesktop ? "0 12px 36px rgba(0, 0, 0, 0.36)" : "none"
          }}
        >
          {/* VIEW 0: AIRY WELCOME ONBOARDING SCREEN */}
          {view === "welcome" && (
            <div
              key="view-welcome"
              style={{ ...viewStackStyle, animation: "nhmAuthFadeUp 0.28s cubic-bezier(0.16, 1, 0.3, 1)" }}
            >
              <div style={welcomeHeroStyle}>
                <div style={brandIconBadgeStyle}>
                  <AtelierCrest size={26} />
                </div>
                <AtelierWordmark variant="desktop" showCrest={false} style={{ justifyContent: "center" }} />
                <p style={heroSubtitleStyle}>
                  Discover intimate drops, follow creators, and enter private VIP collections.
                </p>

                {/* Minimalist Value Highlights */}
                <div style={highlightPillsRowStyle}>
                  <span style={highlightChipStyle}>
                    <Play size={12} strokeWidth={1.75} color="#e5e7eb" />
                    <span>Short feeds</span>
                  </span>
                  <span style={highlightChipStyle}>
                    <MessageCircle size={12} strokeWidth={1.75} color="#e5e7eb" />
                    <span>Creator DMs</span>
                  </span>
                  <span style={highlightChipStyle}>
                    <Lock size={12} strokeWidth={1.75} color="#e5e7eb" />
                    <span>VIP drops</span>
                  </span>
                </div>
              </div>

              {error && (
                <div style={errorBannerStyle}>
                  <AlertCircle size={16} strokeWidth={2.2} style={{ flexShrink: 0 }} />
                  <span>{error}</span>
                </div>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: "12px", width: "100%" }}>
                <button
                  type="button"
                  className="nhm-tactile"
                  onClick={() => navigateView("role")}
                  style={primaryCtaBtnStyle}
                >
                  <span>Create an account</span>
                  <ArrowRight size={17} strokeWidth={2.4} />
                </button>

                <div
                  ref={googleSignInRef}
                  id="googleSignInDiv"
                  onPointerDownCapture={syncReturnStateBeforeAuth}
                  onClickCapture={syncReturnStateBeforeAuth}
                  style={{
                    width: "100%",
                    display: "flex",
                    justifyContent: "center",
                    alignItems: "center",
                    minHeight: "44px"
                  }}
                />

                <button
                  type="button"
                  className="nhm-tactile"
                  onClick={() => navigateView("login")}
                  style={secondaryCtaBtnStyle}
                >
                  I already have an account · Log in
                </button>
              </div>
            </div>
          )}

          {/* VIEW 1: ONBOARDING STEP 1 — CHOOSE ACCOUNT PATH */}
          {view === "role" && (
            <div
              key="view-role"
              style={{ ...viewStackStyle, animation: "nhmAuthSlideIn 0.24s cubic-bezier(0.16, 1, 0.3, 1)" }}
            >
              <div style={stepHeaderStyle}>
                <h1 style={stepTitleStyle}>How do you want to join?</h1>
                <p style={stepSubtitleStyle}>
                  Pick your experience to personalize setup. You can always adjust this later.
                </p>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "12px", width: "100%" }}>
                <button
                  type="button"
                  className="nhm-tactile"
                  onClick={() => setAccountType("member")}
                  style={{
                    ...choiceCardStyle,
                    backgroundColor: accountType === "member" ? "#1b1f29" : "#111215",
                    borderColor: "transparent"
                  }}
                >
                  <div style={choiceIconCircleStyle}>
                    <Compass size={19} strokeWidth={1.7} color={accountType === "member" ? "#ffffff" : "#9ca3af"} />
                  </div>
                  <div style={{ flex: 1, textAlign: "left" }}>
                    <div style={choiceTitleStyle}>Explore &amp; Watch</div>
                    <div style={choiceDescStyle}>
                      Follow creators, comment, save clips, and subscribe to VIP passes.
                    </div>
                  </div>
                  <div
                    style={{
                      ...choiceRadioStyle,
                      backgroundColor: accountType === "member" ? "#f3f4f6" : "transparent",
                      borderColor:
                        accountType === "member" ? "#f3f4f6" : "rgba(255, 255, 255, 0.22)"
                    }}
                  >
                    {accountType === "member" && (
                      <Check size={12} strokeWidth={2.8} color="#0a0b0d" />
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  className="nhm-tactile"
                  onClick={() => setAccountType("creator")}
                  style={{
                    ...choiceCardStyle,
                    backgroundColor: accountType === "creator" ? "#1b1f29" : "#111215",
                    borderColor: "transparent"
                  }}
                >
                  <div style={choiceIconCircleStyle}>
                    <Sparkles size={19} strokeWidth={1.7} color={accountType === "creator" ? "#ffffff" : "#9ca3af"} />
                  </div>
                  <div style={{ flex: 1, textAlign: "left" }}>
                    <div style={choiceTitleStyle}>Publish as a Creator</div>
                    <div style={choiceDescStyle}>
                      Post your own videos, grow subscribers, and earn directly from fans.
                    </div>
                  </div>
                  <div
                    style={{
                      ...choiceRadioStyle,
                      backgroundColor: accountType === "creator" ? "#f3f4f6" : "transparent",
                      borderColor:
                        accountType === "creator" ? "#f3f4f6" : "rgba(255, 255, 255, 0.22)"
                    }}
                  >
                    {accountType === "creator" && (
                      <Check size={12} strokeWidth={2.8} color="#0a0b0d" />
                    )}
                  </div>
                </button>
              </div>

              <button
                type="button"
                className="nhm-tactile"
                onClick={() => navigateView("credentials")}
                style={primaryCtaBtnStyle}
              >
                <span>Continue</span>
                <ArrowRight size={17} strokeWidth={2.4} />
              </button>
            </div>
          )}

          {/* VIEW 2: ONBOARDING STEP 2 — EMAIL & PASSWORD */}
          {view === "credentials" && (
            <form
              key="view-credentials"
              onSubmit={handleSubmitAuth}
              style={{ ...viewStackStyle, animation: "nhmAuthSlideIn 0.24s cubic-bezier(0.16, 1, 0.3, 1)" }}
            >
              <div style={stepHeaderStyle}>
                <div style={roleBadgeTagStyle}>
                  {accountType === "creator" ? (
                    <>
                      <Sparkles size={13} color="#d4d4d8" />
                      <span>Creator setup</span>
                    </>
                  ) : (
                    <>
                      <UserCheck size={13} color="#d4d4d8" />
                      <span>Member account</span>
                    </>
                  )}
                </div>
                <h1 style={stepTitleStyle}>Set up your login</h1>
                <p style={stepSubtitleStyle}>
                  Enter an email address you can access and create a password.
                </p>
              </div>

              {error && (
                <div style={errorBannerStyle}>
                  <AlertCircle size={16} strokeWidth={2.2} style={{ flexShrink: 0 }} />
                  <span>{error}</span>
                </div>
              )}

              <div style={fieldsStackStyle}>
                <AuthField
                  label="Email address"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  value={formData.email}
                  onChange={(e) => setFormData((p) => ({ ...p, email: e.target.value }))}
                  required
                />

                <AuthField
                  label="Create password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={formData.password}
                  onChange={(e) => setFormData((p) => ({ ...p, password: e.target.value }))}
                  required
                  rightIcon={
                    <button
                      type="button"
                      className="nhm-tactile"
                      onClick={() => setShowPassword((v) => !v)}
                      style={eyeToggleStyle}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  }
                />

                <div style={passwordStrengthRowStyle}>
                  <span
                    style={{
                      ...strengthDotStyle,
                      backgroundColor:
                        formData.password.length >= 6 ? "#34d399" : "rgba(255, 255, 255, 0.16)"
                    }}
                  >
                    {formData.password.length >= 6 && (
                      <Check size={10} color="#09090b" strokeWidth={3} />
                    )}
                  </span>
                  <span
                    style={{
                      fontSize: "12.5px",
                      fontWeight: "500",
                      color: formData.password.length >= 6 ? "#6ee7b7" : "#71717a"
                    }}
                  >
                    At least 6 characters
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={!isEmailPasswordValid}
                className="nhm-tactile"
                style={{
                  ...primaryCtaBtnStyle,
                  opacity: isEmailPasswordValid ? 1 : 0.42,
                  cursor: isEmailPasswordValid ? "pointer" : "not-allowed"
                }}
              >
                <span>Next</span>
                <ArrowRight size={17} strokeWidth={2.4} />
              </button>
            </form>
          )}

          {/* VIEW 3: ONBOARDING STEP 3 — HANDLE & CREATOR BASICS */}
          {view === "identity" && (
            <form
              key="view-identity"
              onSubmit={handleSubmitAuth}
              style={{ ...viewStackStyle, animation: "nhmAuthSlideIn 0.24s cubic-bezier(0.16, 1, 0.3, 1)" }}
            >
              <div style={stepHeaderStyle}>
                <h1 style={stepTitleStyle}>Pick your @username</h1>
                <p style={stepSubtitleStyle}>
                  {accountType === "creator"
                    ? "Your public handle and stage name appear across your videos and profile."
                    : "How friends and creators mention and find you. You can change it anytime."}
                </p>
              </div>

              {error && (
                <div style={errorBannerStyle}>
                  <AlertCircle size={16} strokeWidth={2.2} style={{ flexShrink: 0 }} />
                  <span>{error}</span>
                </div>
              )}

              <div style={fieldsStackStyle}>
                <div>
                  <AuthField
                    label="Username / Handle"
                    prefix="@"
                    autoFocus
                    value={formData.username}
                    onChange={(e) => {
                      const clean = normalizeUsernameInput(e.target.value)
                        .replace(/[^a-zA-Z0-9_-]/g, "")
                        .toLowerCase();
                      setFormData((p) => ({ ...p, username: clean }));
                    }}
                    minLength={3}
                    maxLength={30}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    statusColor={usernameBorderColor}
                  />
                  <UsernameAvailabilityNotice
                    status={usernameCheck.status}
                    error={usernameCheck.error}
                  />
                </div>

                {accountType === "creator" && (
                  <>
                    <AuthField
                      label="Display / Stage Name"
                      value={formData.display_name}
                      onChange={(e) =>
                        setFormData((p) => ({ ...p, display_name: e.target.value }))
                      }
                      maxLength={60}
                      required
                    />

                    <NativeSelectSheet
                      label="Primary Niche"
                      title="Select Niche"
                      floatingLabel={true}
                      value={formData.creator_category}
                      onChange={(nextVal) =>
                        setFormData((p) => ({ ...p, creator_category: nextVal }))
                      }
                      options={CREATOR_CATEGORIES}
                      triggerStyle={{
                        width: "100%",
                        background: "#111114",
                        border: "1px solid rgba(255, 255, 255, 0.085)",
                        borderRadius: "14px",
                        padding: "11px 16px",
                        color: "var(--atelier-ivory, #f2efe9)",
                        fontSize: "15px",
                        boxSizing: "border-box"
                      }}
                    />
                  </>
                )}
              </div>

              <button
                type="submit"
                disabled={!canFinishSignup}
                className="nhm-tactile"
                style={{
                  ...primaryCtaBtnStyle,
                  opacity: canFinishSignup ? 1 : 0.42,
                  cursor: canFinishSignup ? "pointer" : "not-allowed"
                }}
              >
                {isLoading ? (
                  "Creating your profile..."
                ) : (
                  <>
                    <span>
                      {accountType === "creator" ? "Finish & Launch Profile" : "Finish Sign up"}
                    </span>
                    <ArrowRight size={17} strokeWidth={2.4} />
                  </>
                )}
              </button>
            </form>
          )}

          {/* VIEW: LOG IN */}
          {view === "login" && (
            <div
              key="view-login"
              style={{ ...viewStackStyle, animation: "nhmAuthSlideIn 0.24s cubic-bezier(0.16, 1, 0.3, 1)" }}
            >
              <div style={stepHeaderStyle}>
                <h1 style={stepTitleStyle}>Welcome back</h1>
                <p style={stepSubtitleStyle}>
                  Sign in with your account details or Google.
                </p>
              </div>

              {error && (
                <div style={errorBannerStyle}>
                  <AlertCircle size={16} strokeWidth={2.2} style={{ flexShrink: 0 }} />
                  <span>{error}</span>
                </div>
              )}

              <div
                ref={googleSignInRef}
                id="googleSignInDiv"
                onPointerDownCapture={syncReturnStateBeforeAuth}
                onClickCapture={syncReturnStateBeforeAuth}
                style={{
                  width: "100%",
                  display: "flex",
                  justifyContent: "center",
                  alignItems: "center",
                  minHeight: "44px"
                }}
              />

              <div style={dividerRowStyle}>
                <div style={dividerLineStyle} />
                <span style={dividerLabelStyle}>OR</span>
                <div style={dividerLineStyle} />
              </div>

              <form onSubmit={handleSubmitAuth} style={fieldsStackStyle}>
                <AuthField
                  label="Email address"
                  type="email"
                  autoComplete="email"
                  value={formData.email}
                  onChange={(e) => setFormData((p) => ({ ...p, email: e.target.value }))}
                  required
                />

                <AuthField
                  label="Password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={formData.password}
                  onChange={(e) => setFormData((p) => ({ ...p, password: e.target.value }))}
                  required
                  rightIcon={
                    <button
                      type="button"
                      className="nhm-tactile"
                      onClick={() => setShowPassword((v) => !v)}
                      style={eyeToggleStyle}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  }
                />

                <button
                  type="submit"
                  disabled={isLoading || !isEmailPasswordValid}
                  className="nhm-tactile"
                  style={{
                    ...primaryCtaBtnStyle,
                    marginTop: "6px",
                    opacity: !isLoading && isEmailPasswordValid ? 1 : 0.42,
                    cursor: !isLoading && isEmailPasswordValid ? "pointer" : "not-allowed"
                  }}
                >
                  {isLoading ? "Signing in..." : "Log in"}
                </button>
              </form>

              <div style={loginBottomPromptStyle}>
                <span style={{ color: "#a1a1aa", fontSize: "13.5px" }}>
                  New here?{" "}
                  <button
                    type="button"
                    className="nhm-tactile"
                    onClick={() => navigateView("role")}
                    style={inlineLightLinkStyle}
                  >
                    Create an account
                  </button>
                </span>
              </div>
            </div>
          )}

          {/* Compact Subtle Legal Caption (No cramped boxy social icon footer) */}
          <div style={compactLegalRowStyle}>
            <span>By continuing, you agree to our </span>
            <a href="/terms" onClick={(e) => openLegal(e, "terms")} style={legalAnchorStyle}>
              Terms
            </a>
            <span>, </span>
            <a href="/privacy" onClick={(e) => openLegal(e, "privacy")} style={legalAnchorStyle}>
              Privacy
            </a>
            <span> &amp; </span>
            <a href="/2257" onClick={(e) => openLegal(e, "2257")} style={legalAnchorStyle}>
              18+ Compliance
            </a>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          25% { transform: translateX(-4px); }
          75% { transform: translateX(4px); }
        }
      `}</style>
    </div>
  );
}

const backdropContainerStyle = {
  position: "fixed",
  inset: 0,
  width: "100%",
  height: "100dvh",
  backgroundColor: "#0a0b0d",
  zIndex: 1000050,
  display: "flex",
  flexDirection: "column",
  overflow: "hidden"
};

const ambientSheenStyle = {
  position: "fixed",
  inset: 0,
  pointerEvents: "none",
  background:
    "radial-gradient(ellipse 75% 42% at 50% -10%, rgba(255, 255, 255, 0.04) 0%, transparent 68%)",
  zIndex: 0
};

const topNavBarStyle = {
  position: "relative",
  zIndex: 2,
  width: "100%",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "max(12px, env(safe-area-inset-top)) 14px 6px",
  minHeight: "60px",
  boxSizing: "border-box"
};

const navEdgeSlotStyle = {
  width: "48px",
  height: "48px",
  display: "flex",
  alignItems: "center"
};

const navIconBtnStyle = {
  width: "44px",
  height: "44px",
  borderRadius: "50%",
  border: "none",
  backgroundColor: "#16181e",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer"
};

const progressWrapperStyle = {
  flex: 1,
  maxWidth: "180px",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "6px"
};

const progressTrackRowStyle = {
  width: "100%",
  display: "flex",
  gap: "6px"
};

const progressSegmentStyle = {
  flex: 1,
  height: "2px",
  borderRadius: "999px",
  transition: "background-color 0.25s ease"
};

const progressCaptionStyle = {
  fontFamily: "var(--font-mono, monospace)",
  fontSize: "10px",
  fontWeight: "600",
  color: "var(--atelier-muted, #8a877f)",
  letterSpacing: "0.1em"
};

const scrollShellStyle = {
  position: "relative",
  zIndex: 1,
  flex: 1,
  width: "100%",
  overflowY: "auto",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  padding: "8px 0 max(24px, env(safe-area-inset-bottom))"
};

const authCardStyle = {
  width: "100%",
  maxWidth: "436px",
  display: "flex",
  flexDirection: "column",
  boxSizing: "border-box"
};

const viewStackStyle = {
  display: "flex",
  flexDirection: "column",
  gap: "24px",
  width: "100%"
};

const welcomeHeroStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  textAlign: "center",
  paddingTop: "10px"
};

const brandIconBadgeStyle = {
  width: "54px",
  height: "54px",
  borderRadius: "16px",
  backgroundColor: "#111114",
  border: "1px solid rgba(230, 213, 184, 0.24)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  marginBottom: "18px",
  boxShadow: "0 12px 32px rgba(0, 0, 0, 0.55)"
};

const heroTitleStyle = {
  margin: 0,
  fontFamily: "inherit",
  fontSize: "24px",
  fontWeight: "700",
  letterSpacing: "-0.025em",
  color: "#f4f4f5"
};

const heroSubtitleStyle = {
  margin: "10px 0 0",
  fontSize: "14px",
  color: "#9ca3af",
  lineHeight: "1.55",
  maxWidth: "310px"
};

const highlightPillsRowStyle = {
  display: "flex",
  flexWrap: "wrap",
  justifyContent: "center",
  gap: "8px",
  marginTop: "22px"
};

const highlightChipStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "7px 13px",
  borderRadius: "9999px",
  backgroundColor: "#16181e",
  border: "none",
  color: "#e5e7eb",
  fontSize: "12px",
  fontWeight: "500"
};

const stepHeaderStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  textAlign: "left"
};

const roleBadgeTagStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "5px 12px",
  borderRadius: "9999px",
  backgroundColor: "#16181e",
  border: "none",
  color: "#e5e7eb",
  fontSize: "11.5px",
  fontWeight: "600",
  letterSpacing: "0.02em",
  marginBottom: "12px"
};

const stepTitleStyle = {
  margin: 0,
  fontFamily: "inherit",
  fontSize: "24px",
  fontWeight: "700",
  letterSpacing: "-0.025em",
  color: "#f4f4f5"
};

const stepSubtitleStyle = {
  margin: "8px 0 0",
  fontSize: "13.5px",
  color: "#9ca3af",
  lineHeight: "1.55"
};

const choiceCardStyle = {
  width: "100%",
  display: "flex",
  alignItems: "center",
  gap: "14px",
  padding: "17px 16px",
  borderRadius: "20px",
  border: "none",
  cursor: "pointer",
  transition: "all 0.2s ease"
};

const choiceIconCircleStyle = {
  width: "40px",
  height: "40px",
  borderRadius: "12px",
  backgroundColor: "rgba(255, 255, 255, 0.035)",
  border: "1px solid rgba(255, 255, 255, 0.07)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0
};

const choiceTitleStyle = {
  fontSize: "15.5px",
  fontWeight: "700",
  color: "#f4f4f5",
  marginBottom: "3px"
};

const choiceDescStyle = {
  fontSize: "12.5px",
  color: "#a1a1aa",
  lineHeight: "1.4"
};

const choiceRadioStyle = {
  width: "22px",
  height: "22px",
  borderRadius: "50%",
  border: "1.5px solid",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  transition: "all 0.15s ease"
};

const fieldsStackStyle = {
  display: "flex",
  flexDirection: "column",
  gap: "15px",
  width: "100%"
};

const errorBannerStyle = {
  display: "flex",
  alignItems: "center",
  gap: "9px",
  padding: "12px 14px",
  borderRadius: "12px",
  backgroundColor: "rgba(248, 113, 113, 0.12)",
  border: "1px solid rgba(248, 113, 113, 0.28)",
  color: "#fecaca",
  fontSize: "13px",
  fontWeight: "600",
  animation: "shake 0.3s ease-in-out"
};

const dividerRowStyle = {
  display: "flex",
  alignItems: "center",
  gap: "14px",
  margin: "-6px 0"
};

const dividerLineStyle = {
  flex: 1,
  height: "1px",
  backgroundColor: "rgba(255, 255, 255, 0.08)"
};

const dividerLabelStyle = {
  fontSize: "11px",
  fontWeight: "700",
  color: "#71717a",
  letterSpacing: "0.08em"
};

const eyeToggleStyle = {
  background: "none",
  border: "none",
  color: "#a1a1aa",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  padding: "6px"
};

const passwordStrengthRowStyle = {
  display: "flex",
  alignItems: "center",
  gap: "8px",
  paddingLeft: "2px",
  marginTop: "-2px"
};

const strengthDotStyle = {
  width: "16px",
  height: "16px",
  borderRadius: "50%",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  transition: "background-color 0.2s ease"
};

const primaryCtaBtnStyle = {
  width: "100%",
  height: "50px",
  borderRadius: "9999px",
  border: "none",
  backgroundColor: "#f3f4f6",
  color: "#0a0b0d",
  fontSize: "14.5px",
  fontWeight: "700",
  letterSpacing: "-0.01em",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  cursor: "pointer"
};

const secondaryCtaBtnStyle = {
  width: "100%",
  height: "48px",
  borderRadius: "9999px",
  border: "none",
  backgroundColor: "#16181e",
  color: "#e5e7eb",
  fontSize: "13.5px",
  fontWeight: "600",
  cursor: "pointer"
};

const loginBottomPromptStyle = {
  display: "flex",
  justifyContent: "center",
  paddingTop: "4px"
};

const inlineLightLinkStyle = {
  background: "none",
  border: "none",
  padding: 0,
  color: "#f4f4f5",
  fontSize: "13.5px",
  fontWeight: "600",
  textDecoration: "underline",
  textUnderlineOffset: "3px",
  cursor: "pointer"
};

const compactLegalRowStyle = {
  marginTop: "26px",
  textAlign: "center",
  fontSize: "12px",
  color: "#71717a",
  lineHeight: "1.6"
};

const legalAnchorStyle = {
  color: "#a1a1aa",
  textDecoration: "underline",
  textUnderlineOffset: "2px",
  fontWeight: "600"
};
