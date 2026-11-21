import React, { useState, useEffect, useRef, useCallback } from "react";
import { ArrowLeft } from "lucide-react";

// 🟢 Import legal content sections
import Terms from "./legal/Terms";
import Compliance2257 from "./legal/Compliance2257";
import AboutUs from "./legal/AboutUs";
import DMCA from "./legal/DMCA";
import Privacy from "./legal/Privacy";
import Cookies from "./legal/Cookies";

const LEGAL_TABS = [
  { id: "about", label: "About Us", shortLabel: "About" },
  { id: "terms", label: "Terms of Service", shortLabel: "Terms" },
  { id: "privacy", label: "Privacy Policy", shortLabel: "Privacy" },
  { id: "cookies", label: "Cookie Policy", shortLabel: "Cookies" },
  { id: "dmca", label: "DMCA Policy", shortLabel: "DMCA" },
  { id: "2257", label: "2257 Compliance", shortLabel: "2257" }
];

export default function LegalPages({ onBack, initialPage = "terms" }) {
  const [activePage, setActivePage] = useState(initialPage);
  const [isDesktop, setIsDesktop] = useState(typeof window !== "undefined" ? window.innerWidth > 768 : true);

  const containerRef = useRef(null);
  const tabsNavRef = useRef(null);
  const tabRefs = useRef({});
  const [indicatorStyleState, setIndicatorStyleState] = useState({ left: 0, width: 36 });

  // Sync with initialPage prop
  useEffect(() => {
    if (initialPage && initialPage !== activePage) {
      setActivePage(initialPage);
    }
  }, [initialPage]);

  // Window resize handler
  useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth > 768);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Center active tab and update sliding indicator (identical to Home.jsx)
  useEffect(() => {
    const updateIndicatorAndScroll = (smooth = true) => {
      const activeEl = tabRefs.current[activePage];
      if (activeEl && tabsNavRef.current) {
        const nav = tabsNavRef.current;
        setIndicatorStyleState({
          left: activeEl.offsetLeft,
          width: activeEl.offsetWidth
        });
        const targetScroll = activeEl.offsetLeft - (nav.clientWidth / 2) + (activeEl.clientWidth / 2);
        nav.scrollTo({
          left: Math.max(0, targetScroll),
          behavior: smooth ? "smooth" : "auto"
        });
      }
    };

    updateIndicatorAndScroll(true);
    const rafId = requestAnimationFrame(() => updateIndicatorAndScroll(false));

    window.addEventListener("resize", updateIndicatorAndScroll);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", updateIndicatorAndScroll);
    };
  }, [activePage, isDesktop]);

  // Scroll page container to top when changing document
  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [activePage]);

  const handleTabSelect = (tabId) => {
    setActivePage(tabId);
    window.history.replaceState(
      { ...(window.history.state || {}), legal: tabId }, 
      document.title, 
      `/?legal=${encodeURIComponent(tabId)}`
    );
  };

  const activeTabIndex = LEGAL_TABS.findIndex(t => t.id === activePage);
  const activeTabDetails = LEGAL_TABS[activeTabIndex] || LEGAL_TABS[0];
  const prevTab = activeTabIndex > 0 ? LEGAL_TABS[activeTabIndex - 1] : null;
  const nextTab = activeTabIndex < LEGAL_TABS.length - 1 ? LEGAL_TABS[activeTabIndex + 1] : null;

  const renderContent = () => {
    switch (activePage) {
      case "terms": return <Terms />;
      case "2257": return <Compliance2257 />;
      case "about": return <AboutUs />;
      case "dmca": return <DMCA />;
      case "privacy": return <Privacy />;
      case "cookies": return <Cookies />;
      default: return null;
    }
  };

  return (
    <div ref={containerRef} className="legal-shell hide-scrollbar" style={containerStyle}>
      {/* 🟢 TOP HEADER BAR */}
      <header style={headerStyle}>
        <div style={headerInnerStyle}>
          <button onClick={onBack} aria-label="Back" style={backBtnStyle}>
            <ArrowLeft size={isDesktop ? 18 : 22} strokeWidth={2.4} color="#f4f4f5" />
            {isDesktop && (
              <span style={{ fontSize: "14px", fontWeight: "600", color: "#f4f4f5" }}>
                Back to Website
              </span>
            )}
          </button>
          <span style={headerTitleStyle}>Legal Center</span>
          <div style={{ width: isDesktop ? "120px" : "36px" }} />
        </div>
      </header>

      {/* 🟢 SIMPLIFIED SLIDABLE NAVIGATION TABS (Look & Feel of Home.jsx) */}
      <div style={navWrapperStyle}>
        <div style={navInnerStyle}>
          <nav 
            ref={tabsNavRef}
            className="slidable-legal-tabs hide-scrollbar"
            style={navStyle}
          >
            {LEGAL_TABS.map((tab) => {
              const isActive = activePage === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => (tabRefs.current[tab.id] = el)}
                  onClick={() => handleTabSelect(tab.id)}
                  style={tabButtonStyle}
                  aria-selected={isActive}
                >
                  <span
                    style={{
                      color: isActive ? "#f4f4f5" : "#a1a1aa",
                      fontWeight: isActive ? "700" : "500",
                      fontSize: "13.5px",
                      letterSpacing: "0.15px",
                      transition: "color 0.25s ease, font-weight 0.2s ease",
                      display: "inline-block"
                    }}
                  >
                    {isDesktop ? tab.label : tab.shortLabel}
                  </span>
                </button>
              );
            })}

            {/* Sliding Rose Pill Indicator (Home.jsx signature style) */}
            <div 
              style={{ 
                ...indicatorStyle, 
                transform: `translateX(${indicatorStyleState.left}px)`, 
                width: `${indicatorStyleState.width}px` 
              }}
            >
              <div style={indicatorPillStyle} />
            </div>
          </nav>
        </div>
      </div>

      {/* 🟢 MAIN DOCUMENT VIEW (Unboxed, centered, free reading flow) */}
      <div style={contentContainerStyle}>
        <main style={{
          padding: isDesktop ? "36px 20px 60px" : "18px 16px 48px",
          width: "100%",
          boxSizing: "border-box"
        }}>
          {/* Crisp Document Title & Date */}
          <h1 style={{
            fontSize: isDesktop ? "28px" : "22px",
            fontWeight: "800",
            color: "#f4f4f5",
            margin: "0 0 6px 0",
            letterSpacing: "-0.02em",
            lineHeight: "1.25"
          }}>
            {activeTabDetails.label}
          </h1>
          <div style={{ fontSize: "13px", color: "#71717a", marginBottom: "24px" }}>
            Last updated: February 2026
          </div>

          {/* Clean Article Content */}
          <div className="legal-article-content selectable-text">
            {renderContent()}
          </div>

          {/* Minimal Text Navigator (Next / Prev) */}
          <div style={bottomNavRowStyle}>
            {prevTab ? (
              <button onClick={() => handleTabSelect(prevTab.id)} style={textNavBtnStyle}>
                ← {prevTab.label}
              </button>
            ) : <span />}

            {nextTab && (
              <button onClick={() => handleTabSelect(nextTab.id)} style={textNavBtnStyle}>
                {nextTab.label} →
              </button>
            )}
          </div>

          {/* Unboxed Support Note */}
          <p style={{ marginTop: "32px", fontSize: "12.5px", color: "#71717a", lineHeight: "1.6" }}>
            Questions regarding our policies? Contact our compliance team at{" "}
            <a href="mailto:legal@naijahomemade.com" style={{ color: "#f43f5e", textDecoration: "none" }}>
              legal@naijahomemade.com
            </a>
          </p>
        </main>
      </div>

      <style>{`
        .hide-scrollbar::-webkit-scrollbar { display: none; }
        .hide-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }

        .legal-shell {
          scroll-behavior: smooth;
        }

        .selectable-text {
          user-select: text !important;
          -webkit-user-select: text !important;
        }

        .legal-article-content {
          animation: legalFadeIn 0.2s ease-out;
        }

        @keyframes legalFadeIn {
          from { opacity: 0; transform: translateY(4px); }
          to { opacity: 1; transform: translateY(0); }
        }

        /* Scoped normalization for clean reading */
        .legal-article-content > div {
          padding: 0 !important;
          margin: 0 !important;
          max-width: 100% !important;
          background: transparent !important;
        }

        .legal-article-content h1:first-child {
          display: none !important;
        }

        .legal-article-content footer {
          display: none !important;
        }

        .legal-article-content h2 {
          color: #f4f4f5 !important;
          font-size: 19px !important;
          font-weight: 700 !important;
          letter-spacing: -0.01em !important;
          margin-top: 32px !important;
          margin-bottom: 12px !important;
          padding-bottom: 0 !important;
          border-bottom: none !important;
        }

        .legal-article-content h3 {
          color: #f4f4f5 !important;
          font-size: 16px !important;
          font-weight: 600 !important;
          margin-top: 22px !important;
          margin-bottom: 8px !important;
        }

        .legal-article-content p {
          color: #d4d4d8 !important;
          line-height: 1.75 !important;
          font-size: 15px !important;
          margin-bottom: 16px !important;
        }

        .legal-article-content strong {
          color: #f4f4f5 !important;
          font-weight: 600 !important;
        }

        .legal-article-content ul, .legal-article-content ol {
          color: #d4d4d8 !important;
          padding-left: 20px !important;
          margin-bottom: 18px !important;
          line-height: 1.75 !important;
          font-size: 15px !important;
        }

        .legal-article-content li {
          margin-bottom: 8px !important;
        }

        .legal-article-content hr {
          display: none !important;
        }

        /* Free callouts from boxed backgrounds */
        .legal-article-content div[style*="background: rgb(26, 26, 26)"],
        .legal-article-content div[style*="background: #1a1a1a"] {
          background: transparent !important;
          border: none !important;
          border-left: 2px solid rgba(255, 255, 255, 0.22) !important;
          border-radius: 0 !important;
          padding: 6px 0 6px 14px !important;
          margin: 18px 0 !important;
          box-shadow: none !important;
        }

        /* Clean borderless tables */
        .legal-article-content table {
          width: 100% !important;
          border-collapse: collapse !important;
          border: none !important;
          margin: 16px 0 24px 0 !important;
          font-size: 13.5px !important;
        }

        .legal-article-content th {
          background: transparent !important;
          color: #f4f4f5 !important;
          font-weight: 600 !important;
          padding: 8px 12px 10px 0 !important;
          border-bottom: 1px solid rgba(255, 255, 255, 0.12) !important;
          text-align: left !important;
        }

        .legal-article-content td {
          padding: 10px 12px 10px 0 !important;
          border-bottom: 1px solid rgba(255, 255, 255, 0.05) !important;
          color: #d4d4d8 !important;
        }

        .legal-article-content tr:last-child td {
          border-bottom: none !important;
        }
      `}</style>
    </div>
  );
}

// 🖌 Centralized Clean Styles
const containerStyle = { 
  minHeight: "100vh", 
  background: "var(--bg-color, #09090b)", 
  color: "#d4d4d8", 
  position: "fixed", 
  inset: 0, 
  zIndex: 1000500, 
  overflowY: "auto",
  overscrollBehaviorY: "contain"
};

const headerStyle = { 
  display: "flex", 
  alignItems: "center", 
  justifyContent: "center",
  height: "48px",
  padding: "0 14px", 
  boxSizing: "border-box",
  borderBottom: "1px solid rgba(255, 255, 255, 0.06)", 
  position: "sticky", 
  top: 0, 
  background: "rgba(9, 9, 11, 0.95)", 
  backdropFilter: "blur(16px)", 
  WebkitBackdropFilter: "blur(16px)",
  zIndex: 40,
  width: "100%"
};

const headerInnerStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  width: "100%",
  maxWidth: "840px",
  margin: "0 auto"
};

const backBtnStyle = { 
  background: "transparent", 
  border: "none", 
  color: "#f4f4f5", 
  cursor: "pointer", 
  display: "inline-flex", 
  alignItems: "center", 
  gap: "8px",
  height: "36px", 
  padding: "0 4px",
  WebkitTapHighlightColor: "transparent"
};

const headerTitleStyle = {
  fontSize: "15px",
  fontWeight: "700",
  color: "#f4f4f5",
  letterSpacing: "-0.01em"
};

const navWrapperStyle = {
  position: "sticky",
  top: "48px",
  zIndex: 35,
  width: "100%",
  background: "rgba(9, 9, 11, 0.95)",
  backdropFilter: "blur(16px)",
  WebkitBackdropFilter: "blur(16px)",
  borderBottom: "1px solid var(--border-color, rgba(255, 255, 255, 0.08))"
};

const navInnerStyle = {
  maxWidth: "840px",
  margin: "0 auto",
  width: "100%",
  boxSizing: "border-box"
};

const navStyle = { 
  display: "flex", 
  alignItems: "center",
  overflowX: "auto", 
  overflowY: "hidden",
  whiteSpace: "nowrap",
  scrollbarWidth: "none",
  msOverflowStyle: "none",
  WebkitOverflowScrolling: "touch",
  scrollBehavior: "smooth",
  position: "relative",
  padding: "0 8px",
  boxSizing: "border-box"
};

const tabButtonStyle = { 
  flexShrink: 0, 
  padding: "12px 14px 11px 14px", 
  background: "none", 
  border: "none", 
  display: "inline-flex", 
  alignItems: "center", 
  justifyContent: "center", 
  position: "relative", 
  cursor: "pointer", 
  WebkitTapHighlightColor: "transparent", 
  outline: "none" 
};

const indicatorStyle = { 
  position: "absolute", 
  bottom: 0, 
  left: 0, 
  display: "flex", 
  justifyContent: "center", 
  transition: "transform 0.3s cubic-bezier(0.25, 1, 0.5, 1), width 0.3s cubic-bezier(0.25, 1, 0.5, 1)", 
  pointerEvents: "none", 
  zIndex: 2 
};

const indicatorPillStyle = { 
  width: "22px", 
  height: "3px", 
  borderRadius: "3px", 
  background: "var(--primary-color, #e11d48)" 
};

const contentContainerStyle = { 
  width: "100%",
  maxWidth: "840px",
  margin: "0 auto",
  boxSizing: "border-box"
};

const bottomNavRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "16px",
  marginTop: "48px",
  paddingTop: "20px",
  borderTop: "1px solid rgba(255, 255, 255, 0.06)"
};

const textNavBtnStyle = {
  background: "transparent",
  border: "none",
  color: "#f4f4f5",
  fontSize: "14px",
  fontWeight: "600",
  cursor: "pointer",
  padding: "8px 0",
  transition: "opacity 0.15s ease"
};
