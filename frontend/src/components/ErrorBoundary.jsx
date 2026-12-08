import React from "react";
import { APP_CONFIG } from "../config";
import { reportClientIssue, getRecentBreadcrumbs } from "../utils/behaviorTracker";
import { getAuthAndViewerHeaders, getViewerId } from "../utils/viewer";

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      showInlineReport: false,
      reportText: "",
      reportSending: false,
      reportSent: false,
      reportError: ""
    };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("[APP RUNTIME RECOVERY]", error, errorInfo);

    // If chunk loading or dynamic module import failed due to a new deployment, auto-reload once
    const msg = String(error?.message || "");
    const isChunkFailure = /dynamically imported module|Loading chunk|Loading CSS chunk|Failed to fetch dynamically|Importing a module script failed/i.test(msg);
    if (isChunkFailure) {
      let lastReload = 0;
      try {
        lastReload = parseInt(sessionStorage.getItem("last_chunk_reload") || "0", 10) || 0;
      } catch {
        lastReload = 0;
      }
      if (Date.now() - lastReload > 10000) {
        try {
          sessionStorage.setItem("last_chunk_reload", Date.now().toString());
        } catch {
          // Ignore storage error
        }
        try {
          const url = new URL(window.location.href);
          url.searchParams.set("_r", String(Date.now()));
          window.location.replace(url.toString());
        } catch {
          window.location.reload();
        }
        return;
      }
    }

    try {
      reportClientIssue("react_crash", {
        component: "ErrorBoundary",
        message: String(error?.message || "React render crash"),
        stack: `${error?.stack || ""}\n${errorInfo?.componentStack || ""}`.trim().slice(0, 1400),
        immediate: true,
        dedupMs: 5000
      });
    } catch {
      // Never block recovery UI
    }
  }

  handleReload = () => {
    try {
      sessionStorage.removeItem("last_chunk_reload");
    } catch {
      // Ignore storage error
    }
    window.location.reload();
  };

  handleSubmitCrashReport = async (e) => {
    e.preventDefault();
    if (this.state.reportSending) return;
    const note = this.state.reportText.trim() || `App crashed: ${this.state.error?.message || "Unknown crash"}`;
    this.setState({ reportSending: true, reportError: "" });
    try {
      const res = await fetch(`${APP_CONFIG.apiUrl}/api/support/feedback`, {
        method: "POST",
        headers: getAuthAndViewerHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          viewer_id: getViewerId(),
          category: "other",
          summary: `Crash screen: ${String(this.state.error?.message || "Runtime crash").slice(0, 120)}`,
          message: note,
          page_path: `${window.location.pathname || "/"}${window.location.search || ""}`.slice(0, 220),
          breadcrumbs: getRecentBreadcrumbs(),
          client_context: {
            source: "ErrorBoundary",
            error_message: String(this.state.error?.message || "").slice(0, 200),
            viewport: `${window.innerWidth}x${window.innerHeight}`
          }
        })
      });
      if (!res.ok) {
        throw new Error("Could not send report");
      }
      this.setState({ reportSending: false, reportSent: true });
    } catch (err) {
      this.setState({
        reportSending: false,
        reportError: err?.message || "Could not send report. Tap Reload Page below."
      });
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "#0a0b0d",
            color: "#f3f4f6",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: "24px",
            textAlign: "center",
            fontFamily: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
            zIndex: 9999999
          }}
        >
          <div
            style={{
              width: "56px",
              height: "56px",
              borderRadius: "16px",
              backgroundColor: "#111215",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              marginBottom: "18px"
            }}
          >
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#e5e7eb" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
            </svg>
          </div>
          <h2 style={{ fontSize: "20px", fontWeight: "700", marginBottom: "8px", color: "#f3f4f6", letterSpacing: "-0.02em" }}>
            Session Interrupted
          </h2>
          <p style={{ fontSize: "14px", color: "#9ca3af", maxWidth: "340px", lineHeight: "1.5", marginBottom: "22px" }}>
            Something unexpected paused this view. Reload to jump right back into your feed.
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            style={{
              backgroundColor: "#f3f4f6",
              color: "#0a0b0d",
              border: "none",
              borderRadius: "9999px",
              padding: "12px 28px",
              fontSize: "14px",
              fontWeight: "700",
              cursor: "pointer"
            }}
          >
            Reload Page
          </button>

          {!this.state.showInlineReport && !this.state.reportSent && (
            <button
              type="button"
              onClick={() => this.setState({ showInlineReport: true })}
              style={{
                marginTop: "14px",
                background: "transparent",
                border: "none",
                color: "#9ca3af",
                fontSize: "13px",
                fontWeight: "600",
                cursor: "pointer",
                padding: "8px 12px"
              }}
            >
              Keep seeing this? Tell us what happened
            </button>
          )}

          {this.state.showInlineReport && !this.state.reportSent && (
            <form
              onSubmit={this.handleSubmitCrashReport}
              style={{
                width: "100%",
                maxWidth: "360px",
                marginTop: "16px",
                backgroundColor: "#111215",
                borderRadius: "18px",
                padding: "14px",
                textAlign: "left",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                boxSizing: "border-box"
              }}
            >
              <div style={{ fontSize: "12.5px", color: "#9ca3af", fontWeight: "600" }}>
                What were you tapping when this happened? (Diagnostics attach automatically)
              </div>
              <textarea
                rows={3}
                value={this.state.reportText}
                onChange={(e) => this.setState({ reportText: e.target.value.slice(0, 600) })}
                placeholder="Optional quick note..."
                style={{
                  width: "100%",
                  backgroundColor: "#16181e",
                  border: "none",
                  borderRadius: "12px",
                  padding: "10px 12px",
                  color: "#f3f4f6",
                  fontSize: "13px",
                  resize: "none",
                  outline: "none",
                  boxSizing: "border-box"
                }}
              />
              {this.state.reportError && (
                <div style={{ fontSize: "12px", color: "#fca5a5" }}>{this.state.reportError}</div>
              )}
              <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end" }}>
                <button
                  type="button"
                  onClick={() => this.setState({ showInlineReport: false })}
                  style={{
                    backgroundColor: "#16181e",
                    color: "#9ca3af",
                    border: "none",
                    borderRadius: "9999px",
                    padding: "8px 14px",
                    fontSize: "12.5px",
                    fontWeight: "600",
                    cursor: "pointer"
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={this.state.reportSending}
                  style={{
                    backgroundColor: "#f3f4f6",
                    color: "#0a0b0d",
                    border: "none",
                    borderRadius: "9999px",
                    padding: "8px 16px",
                    fontSize: "12.5px",
                    fontWeight: "700",
                    cursor: "pointer"
                  }}
                >
                  {this.state.reportSending ? "Sending..." : "Send Report"}
                </button>
              </div>
            </form>
          )}

          {this.state.reportSent && (
            <div
              style={{
                marginTop: "16px",
                backgroundColor: "rgba(16, 185, 129, 0.12)",
                color: "#a7f3d0",
                borderRadius: "9999px",
                padding: "8px 16px",
                fontSize: "12.5px",
                fontWeight: "600"
              }}
            >
              Crash report received — thank you! Tap Reload Page above.
            </div>
          )}
        </div>
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;
