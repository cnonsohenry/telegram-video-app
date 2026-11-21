import React, { useState, useEffect, useRef } from "react";
import {
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  Sparkles,
  UserCheck,
  X
} from "lucide-react";
import { APP_CONFIG } from "../config";
import LegalFooter from "./LegalFooter";
import NativeSelectSheet from "./NativeSelectSheet";
import useUsernameAvailability from "../hooks/useUsernameAvailability";
import { UsernameAvailabilityNotice } from "./AccountSecurityModals";
import { normalizeUsernameInput } from "../utils/accountSecurity";

const CREATOR_CATEGORIES = [
  "Model & Glamour",
  "Lifestyle & Vlogs",
  "Baddies & Dance",
  "VIP Exclusive",
  "Fitness & Wellness",
  "Cosplay & Fantasy"
];

/**
 * Instagram / TikTok-inspired dark auth field with smooth floating label & focus glow.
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

  let borderColor = "rgba(255, 255, 255, 0.1)";
  if (statusColor) borderColor = statusColor;
  else if (isFocused) borderColor = "rgba(255, 255, 255, 0.34)";

  return (
    <div style={{ position: "relative", width: "100%" }}>
      <label
        style={{
          position: "absolute",
          left: "14px",
          top: active ? "8px" : "50%",
          transform: active ? "none" : "translateY(-50%)",
          fontSize: active ? "11px" : "14.5px",
          color: active ? (isFocused ? "#f4f4f5" : "#a1a1aa") : "#71717a",
          fontWeight: active ? "600" : "500",
          pointerEvents: "none",
          transition: "all 0.18s cubic-bezier(0.22, 1, 0.36, 1)",
          letterSpacing: active ? "0.01em" : "0"
        }}
      >
        {label}
      </label>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          width: "100%",
          minHeight: "54px",
          backgroundColor: isFocused ? "#222226" : "#18181b",
          border: `1.5px solid ${borderColor}`,
          borderRadius: "13px",
          padding: rightIcon ? "21px 46px 7px 14px" : "21px 14px 7px 14px",
          boxSizing: "border-box",
          transition: "border-color 0.18s ease, background-color 0.18s ease, box-shadow 0.18s ease",
          boxShadow: isFocused && !statusColor ? "0 0 0 3px rgba(225, 29, 72, 0.14)" : "none"
        }}
      >
        {prefix && (
          <span
            style={{
              color: "#71717a",
              fontWeight: "700",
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
            color: "#f4f4f5",
            fontSize: "15.5px",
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
  initialMode = "login",
  initialAccountType = "member"
}) {
  const [mode, setMode] = useState(initialMode === "signup" ? "signup" : "login");
  const [accountType, setAccountType] = useState(
    initialAccountType === "creator" ? "creator" : "member"
  );
  const [step, setStep] = useState(1); // Signup flow: 1 = credentials, 2 = @username & profile

  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 640 : false
  );

  const [formData, setFormData] = useState({
    email: "",
    password: "",
    username: "",
    display_name: "",
    creator_category: "Model & Glamour",
    creator_bio: "",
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

  const isSignupStep2 = mode === "signup" && step === 2;
  const usernameCheck = useUsernameAvailability(formData.username, "", isSignupStep2);

  const shouldShowGoogle =
    mode === "login" || (mode === "signup" && step === 1 && accountType === "member");

  useEffect(() => {
    if (!shouldShowGoogle) return undefined;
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
            ? "340"
            : String(Math.min(340, Math.max(240, window.innerWidth - 56)));
          container.innerHTML = "";
          window.google.accounts.id.renderButton(container, {
            theme: "filled_black",
            size: "large",
            shape: "pill",
            text: mode === "signup" ? "signup_with" : "continue_with",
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
  }, [shouldShowGoogle, mode, isDesktop]);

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
      if (!isSucceeded.current) setError(err.message);
    } finally {
      if (!isSucceeded.current) setIsLoading(false);
    }
  };

  const switchMode = (nextMode, nextAccountType = accountType) => {
    setMode(nextMode);
    setAccountType(nextAccountType);
    setStep(1);
    setError("");
  };

  const handleContinueStep1 = (e) => {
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
    setStep(2);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSucceeded.current) return;

    if (mode === "signup" && step === 1) {
      handleContinueStep1(e);
      return;
    }

    const isSignup = mode === "signup";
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
          creator_bio: isCreatorSignup ? formData.creator_bio.trim() : undefined,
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

  const headline =
    mode === "login"
      ? "Welcome back"
      : step === 2
        ? "Pick your handle"
        : accountType === "creator"
          ? "Become a Creator"
          : `Join ${APP_CONFIG.appNamePrefix || "Naija"}${APP_CONFIG.appNameSuffix || "Homemade"}`;

  const subheadline =
    mode === "login"
      ? "Log in to continue watching & connecting with creators"
      : step === 2
        ? accountType === "creator"
          ? "Claim your creator @username and stage profile"
          : "Choose a unique @username — you can change it anytime"
        : accountType === "creator"
          ? "Publish videos, build your fanbase & earn from VIP subscriptions"
          : "Create a free account in two quick steps";

  const isStep1Valid =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim()) && formData.password.length >= 6;
  const canSubmitFinal =
    mode === "login"
      ? !isLoading && isStep1Valid
      : !isLoading &&
        formData.username.trim().length >= 3 &&
        usernameCheck.status === "available";

  const usernameBorderColor =
    usernameCheck.status === "taken" || usernameCheck.status === "invalid"
      ? "#f43f5e"
      : usernameCheck.status === "available"
        ? "#34d399"
        : null;

  return (
    <div style={backdropContainerStyle} onClick={(e) => e.stopPropagation()}>
      {/* Subtle Ambient Aurora Gradient Wash (Blends directly into dark canvas) */}
      <div style={auroraTopGlowStyle} aria-hidden="true" />
      <div style={auroraBottomGlowStyle} aria-hidden="true" />

      {/* Top Navigation Bar */}
      <div style={topNavBarStyle}>
        <div style={navEdgeSlotStyle}>
          {isSignupStep2 && (
            <button
              type="button"
              onClick={() => {
                setError("");
                setStep(1);
              }}
              className="nhm-tactile"
              style={navIconBtnStyle}
              aria-label="Back to previous step"
            >
              <ArrowLeft size={22} strokeWidth={2.3} color="#f4f4f5" />
            </button>
          )}
        </div>

        {/* TikTok-style Dual Progress Track on Sign up */}
        {mode === "signup" && (
          <div style={progressWrapperStyle} aria-label={`Step ${step} of 2`}>
            <div style={progressTrackRowStyle}>
              <div
                style={{
                  ...progressSegmentStyle,
                  background: "var(--primary-color, #e11d48)"
                }}
              />
              <div
                style={{
                  ...progressSegmentStyle,
                  background:
                    step === 2 ? "var(--primary-color, #e11d48)" : "rgba(255, 255, 255, 0.14)"
                }}
              />
            </div>
            <span style={progressCaptionStyle}>Step {step} of 2</span>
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
            <X size={21} strokeWidth={2.3} color="#e4e4e7" />
          </button>
        </div>
      </div>

      {/* Main Scroll Viewport */}
      <div
        style={{
          ...scrollShellStyle,
          justifyContent: isDesktop ? "center" : "flex-start"
        }}
      >
        <div
          style={{
            ...authCardStyle,
            backgroundColor: isDesktop ? "rgba(24, 24, 27, 0.72)" : "transparent",
            backdropFilter: isDesktop ? "blur(24px)" : "none",
            WebkitBackdropFilter: isDesktop ? "blur(24px)" : "none",
            border: isDesktop ? "1px solid rgba(255, 255, 255, 0.08)" : "none",
            borderRadius: isDesktop ? "24px" : "0",
            padding: isDesktop ? "30px 28px 24px" : "8px 22px 20px",
            margin: isDesktop ? "auto 0" : "4px 0 auto",
            boxShadow: isDesktop ? "0 24px 68px rgba(0, 0, 0, 0.72)" : "none",
            animation: "nhmAuthFadeUp 0.28s cubic-bezier(0.16, 1, 0.3, 1)"
          }}
        >
          {/* Brand Emblem + Dynamic Copy */}
          <div style={brandHeaderStyle}>
            {!logoFailed && (
              <div style={brandIconBadgeStyle}>
                <img
                  src="/logo-192.png"
                  alt=""
                  onError={() => setLogoFailed(true)}
                  style={{ width: "28px", height: "28px", borderRadius: "8px", objectFit: "cover" }}
                />
              </div>
            )}
            <div style={wordmarkStyle}>
              {APP_CONFIG.appNamePrefix}
              <span style={{ color: "var(--primary-color, #e11d48)" }}>
                {APP_CONFIG.appNameSuffix}
              </span>
            </div>
            <h1 style={headlineStyle}>{headline}</h1>
            <p style={subheadlineStyle}>{subheadline}</p>
          </div>

          {/* Primary Segmented Switcher (Log in | Sign up) */}
          {step === 1 && (
            <div style={modeSwitchTrackStyle}>
              <button
                type="button"
                className="nhm-tactile"
                onClick={() => switchMode("login", accountType)}
                style={{
                  ...modeSwitchBtnStyle,
                  backgroundColor: mode === "login" ? "#27272a" : "transparent",
                  color: mode === "login" ? "#f4f4f5" : "#a1a1aa",
                  boxShadow: mode === "login" ? "0 2px 10px rgba(0, 0, 0, 0.35)" : "none"
                }}
              >
                Log in
              </button>
              <button
                type="button"
                className="nhm-tactile"
                onClick={() => switchMode("signup", accountType)}
                style={{
                  ...modeSwitchBtnStyle,
                  backgroundColor: mode === "signup" ? "#27272a" : "transparent",
                  color: mode === "signup" ? "#f4f4f5" : "#a1a1aa",
                  boxShadow: mode === "signup" ? "0 2px 10px rgba(0, 0, 0, 0.35)" : "none"
                }}
              >
                Sign up
              </button>
            </div>
          )}

          {/* Account Type Role Pills during Sign up Step 1 */}
          {mode === "signup" && step === 1 && (
            <div style={rolePillsRowStyle}>
              <button
                type="button"
                className="nhm-tactile"
                onClick={() => {
                  setAccountType("member");
                  setError("");
                }}
                style={{
                  ...rolePillStyle,
                  borderColor:
                    accountType === "member" ? "rgba(255, 255, 255, 0.3)" : "rgba(255, 255, 255, 0.08)",
                  backgroundColor:
                    accountType === "member" ? "rgba(255, 255, 255, 0.08)" : "rgba(255, 255, 255, 0.03)",
                  color: accountType === "member" ? "#f4f4f5" : "#a1a1aa"
                }}
              >
                <UserCheck size={14} strokeWidth={2.2} />
                <span>Fan / Member</span>
              </button>
              <button
                type="button"
                data-tap-accent="crimson"
                className="nhm-tactile"
                onClick={() => {
                  setAccountType("creator");
                  setError("");
                }}
                style={{
                  ...rolePillStyle,
                  borderColor:
                    accountType === "creator" ? "rgba(225, 29, 72, 0.55)" : "rgba(255, 255, 255, 0.08)",
                  backgroundColor:
                    accountType === "creator" ? "rgba(225, 29, 72, 0.14)" : "rgba(255, 255, 255, 0.03)",
                  color: accountType === "creator" ? "#ffe4e6" : "#a1a1aa"
                }}
              >
                <Sparkles
                  size={14}
                  strokeWidth={2.2}
                  color={accountType === "creator" ? "#fb7185" : "#a1a1aa"}
                />
                <span>Creator</span>
              </button>
            </div>
          )}

          {/* Error Feedback */}
          {error && (
            <div style={errorBannerStyle}>
              <AlertCircle size={16} strokeWidth={2.2} style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}

          {/* Google One-Tap / Sign-In Block */}
          {shouldShowGoogle && (
            <>
              <div
                ref={googleSignInRef}
                id="googleSignInDiv"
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
                <span style={dividerLabelStyle}>
                  {mode === "signup" ? "OR SIGN UP WITH EMAIL" : "OR"}
                </span>
                <div style={dividerLineStyle} />
              </div>
            </>
          )}

          {/* Auth Form */}
          <form onSubmit={handleSubmit} style={formStackStyle}>
            {(mode === "login" || step === 1) && (
              <div
                key={`step1-${mode}`}
                style={{
                  ...formStackStyle,
                  animation: "nhmAuthSlideIn 0.22s cubic-bezier(0.16, 1, 0.3, 1)"
                }}
              >
                <AuthField
                  label="Email address"
                  type="email"
                  autoComplete="email"
                  value={formData.email}
                  onChange={(e) => setFormData((p) => ({ ...p, email: e.target.value }))}
                  required
                />

                <AuthField
                  label={mode === "signup" ? "Create password" : "Password"}
                  type={showPassword ? "text" : "password"}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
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

                {mode === "signup" && (
                  <div style={passwordStrengthRowStyle}>
                    <span
                      style={{
                        ...strengthDotStyle,
                        backgroundColor:
                          formData.password.length >= 6 ? "#34d399" : "rgba(255, 255, 255, 0.2)"
                      }}
                    >
                      {formData.password.length >= 6 && <Check size={10} color="#09090b" strokeWidth={3} />}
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
                )}

                {mode === "signup" ? (
                  <button
                    type="button"
                    onClick={handleContinueStep1}
                    disabled={!isStep1Valid}
                    data-tap-accent="crimson"
                    className="nhm-tactile"
                    style={{
                      ...primarySubmitBtnStyle,
                      opacity: isStep1Valid ? 1 : 0.45,
                      cursor: isStep1Valid ? "pointer" : "not-allowed"
                    }}
                  >
                    <span>Continue</span>
                    <ArrowRight size={17} strokeWidth={2.4} />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!canSubmitFinal}
                    data-tap-accent="crimson"
                    className="nhm-tactile"
                    style={{
                      ...primarySubmitBtnStyle,
                      opacity: canSubmitFinal ? 1 : 0.45,
                      cursor: canSubmitFinal ? "pointer" : "not-allowed"
                    }}
                  >
                    {isLoading ? "Signing in..." : "Log in"}
                  </button>
                )}
              </div>
            )}

            {isSignupStep2 && (
              <div
                key="signup-step2"
                style={{
                  ...formStackStyle,
                  animation: "nhmAuthSlideIn 0.24s cubic-bezier(0.16, 1, 0.3, 1)"
                }}
              >
                <div>
                  <AuthField
                    label="Username / Handle"
                    prefix="@"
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
                      label="Creator Niche"
                      title="Select Niche"
                      floatingLabel={true}
                      value={formData.creator_category}
                      onChange={(nextVal) =>
                        setFormData((p) => ({ ...p, creator_category: nextVal }))
                      }
                      options={CREATOR_CATEGORIES}
                      triggerStyle={{
                        width: "100%",
                        background: "#18181b",
                        border: "1.5px solid rgba(255, 255, 255, 0.1)",
                        borderRadius: "13px",
                        padding: "10px 14px",
                        color: "#f4f4f5",
                        fontSize: "15px",
                        boxSizing: "border-box"
                      }}
                    />

                    <AuthField
                      label="Short Bio (optional)"
                      value={formData.creator_bio}
                      onChange={(e) =>
                        setFormData((p) => ({ ...p, creator_bio: e.target.value }))
                      }
                      maxLength={300}
                    />
                  </>
                )}

                <button
                  type="submit"
                  disabled={!canSubmitFinal}
                  data-tap-accent="crimson"
                  className="nhm-tactile"
                  style={{
                    ...primarySubmitBtnStyle,
                    opacity: canSubmitFinal ? 1 : 0.45,
                    cursor: canSubmitFinal ? "pointer" : "not-allowed"
                  }}
                >
                  {isLoading
                    ? "Creating account..."
                    : accountType === "creator"
                      ? "Create Creator Account"
                      : "Complete Sign up"}
                </button>
              </div>
            )}
          </form>

          {/* Instagram-style Bottom Action Dock */}
          <div style={bottomPromptDockStyle}>
            {mode === "login" ? (
              <>
                <span style={{ color: "#a1a1aa", fontSize: "13.5px" }}>
                  Don&apos;t have an account?{" "}
                  <button
                    type="button"
                    className="nhm-tactile"
                    onClick={() => switchMode("signup", "member")}
                    style={inlineTextBtnStyle}
                  >
                    Sign up
                  </button>
                </span>

                <button
                  type="button"
                  data-tap-accent="crimson"
                  className="nhm-tactile"
                  onClick={() => switchMode("signup", "creator")}
                  style={creatorCalloutPillStyle}
                >
                  <Sparkles size={13} color="#fb7185" />
                  <span>Want to earn from content? Sign up as Creator →</span>
                </button>
              </>
            ) : (
              <span style={{ color: "#a1a1aa", fontSize: "13.5px" }}>
                Already have an account?{" "}
                <button
                  type="button"
                  className="nhm-tactile"
                  onClick={() => switchMode("login", "member")}
                  style={inlineTextBtnStyle}
                >
                  Log in
                </button>
              </span>
            )}
          </div>
        </div>

        {/* Legal Footer */}
        <div style={footerWrapStyle}>
          <LegalFooter />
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
  backgroundColor: "#09090b",
  zIndex: 1000050,
  display: "flex",
  flexDirection: "column",
  overflow: "hidden"
};

const auroraTopGlowStyle = {
  position: "fixed",
  inset: 0,
  pointerEvents: "none",
  background:
    "radial-gradient(ellipse 85% 48% at 50% -6%, rgba(225, 29, 72, 0.2) 0%, rgba(225, 29, 72, 0.05) 42%, transparent 72%)",
  zIndex: 0
};

const auroraBottomGlowStyle = {
  position: "fixed",
  inset: 0,
  pointerEvents: "none",
  background:
    "radial-gradient(circle at 88% 92%, rgba(56, 189, 248, 0.06) 0%, transparent 52%)",
  zIndex: 0
};

const topNavBarStyle = {
  position: "relative",
  zIndex: 2,
  width: "100%",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "max(10px, env(safe-area-inset-top)) 10px 4px",
  minHeight: "56px",
  boxSizing: "border-box"
};

const navEdgeSlotStyle = {
  width: "48px",
  height: "48px",
  display: "flex",
  alignItems: "center"
};

const navIconBtnStyle = {
  width: "48px",
  height: "48px",
  borderRadius: "50%",
  border: "none",
  backgroundColor: "rgba(255, 255, 255, 0.06)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer"
};

const progressWrapperStyle = {
  flex: 1,
  maxWidth: "170px",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "5px"
};

const progressTrackRowStyle = {
  width: "100%",
  display: "flex",
  gap: "6px"
};

const progressSegmentStyle = {
  flex: 1,
  height: "3px",
  borderRadius: "999px",
  transition: "background 0.25s ease"
};

const progressCaptionStyle = {
  fontSize: "11px",
  fontWeight: "600",
  color: "#71717a",
  letterSpacing: "0.02em"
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
  padding: "4px 0 max(16px, env(safe-area-inset-bottom))"
};

const authCardStyle = {
  width: "100%",
  maxWidth: "408px",
  display: "flex",
  flexDirection: "column",
  boxSizing: "border-box",
  margin: "auto 0"
};

const brandHeaderStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  textAlign: "center",
  marginBottom: "18px"
};

const brandIconBadgeStyle = {
  width: "44px",
  height: "44px",
  borderRadius: "14px",
  backgroundColor: "rgba(255, 255, 255, 0.06)",
  border: "1px solid rgba(255, 255, 255, 0.1)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  marginBottom: "10px",
  boxShadow: "0 8px 24px rgba(225, 29, 72, 0.18)"
};

const wordmarkStyle = {
  fontSize: "18px",
  fontWeight: "900",
  letterSpacing: "-0.5px",
  color: "#f4f4f5",
  marginBottom: "6px"
};

const headlineStyle = {
  margin: 0,
  fontSize: "23px",
  fontWeight: "800",
  letterSpacing: "-0.02em",
  color: "#ffffff"
};

const subheadlineStyle = {
  margin: "5px 0 0",
  fontSize: "13.5px",
  color: "#a1a1aa",
  lineHeight: "1.45",
  maxWidth: "310px"
};

const modeSwitchTrackStyle = {
  display: "flex",
  padding: "4px",
  borderRadius: "14px",
  backgroundColor: "rgba(255, 255, 255, 0.05)",
  border: "1px solid rgba(255, 255, 255, 0.07)",
  marginBottom: "14px"
};

const modeSwitchBtnStyle = {
  flex: 1,
  padding: "10px 0",
  borderRadius: "10px",
  border: "none",
  fontSize: "14px",
  fontWeight: "700",
  cursor: "pointer",
  transition: "all 0.2s ease"
};

const rolePillsRowStyle = {
  display: "flex",
  gap: "8px",
  marginBottom: "14px"
};

const rolePillStyle = {
  flex: 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "6px",
  padding: "9px 10px",
  borderRadius: "11px",
  border: "1px solid",
  fontSize: "13px",
  fontWeight: "600",
  cursor: "pointer",
  transition: "all 0.18s ease"
};

const errorBannerStyle = {
  display: "flex",
  alignItems: "center",
  gap: "8px",
  padding: "11px 13px",
  borderRadius: "12px",
  backgroundColor: "rgba(244, 63, 94, 0.14)",
  border: "1px solid rgba(244, 63, 94, 0.35)",
  color: "#fda4af",
  fontSize: "13px",
  fontWeight: "600",
  marginBottom: "12px",
  animation: "shake 0.3s ease-in-out"
};

const dividerRowStyle = {
  display: "flex",
  alignItems: "center",
  gap: "12px",
  margin: "14px 0"
};

const dividerLineStyle = {
  flex: 1,
  height: "1px",
  backgroundColor: "rgba(255, 255, 255, 0.09)"
};

const dividerLabelStyle = {
  fontSize: "11px",
  fontWeight: "700",
  color: "#71717a",
  letterSpacing: "0.06em"
};

const formStackStyle = {
  display: "flex",
  flexDirection: "column",
  gap: "11px",
  width: "100%"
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
  gap: "7px",
  paddingLeft: "2px"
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

const primarySubmitBtnStyle = {
  width: "100%",
  height: "48px",
  marginTop: "4px",
  borderRadius: "13px",
  border: "none",
  background: "linear-gradient(135deg, #f43f5e 0%, #e11d48 100%)",
  color: "#ffffff",
  fontSize: "15px",
  fontWeight: "700",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  boxShadow: "0 8px 24px rgba(225, 29, 72, 0.28)"
};

const bottomPromptDockStyle = {
  marginTop: "18px",
  paddingTop: "16px",
  borderTop: "1px solid rgba(255, 255, 255, 0.07)",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "10px",
  textAlign: "center"
};

const inlineTextBtnStyle = {
  background: "none",
  border: "none",
  padding: 0,
  color: "#fb7185",
  fontSize: "13.5px",
  fontWeight: "700",
  cursor: "pointer"
};

const creatorCalloutPillStyle = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "6px",
  padding: "8px 14px",
  borderRadius: "999px",
  backgroundColor: "rgba(255, 255, 255, 0.04)",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  color: "#d4d4d8",
  fontSize: "12.5px",
  fontWeight: "600",
  cursor: "pointer"
};

const footerWrapStyle = {
  width: "100%",
  marginTop: "8px"
};
