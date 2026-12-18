import React, { useState, useEffect, useRef } from "react";
import { ArrowLeft } from "lucide-react";
import { AtelierCrest } from "../components/AtelierIdentity";
import { useSwipeBack, useSwipeTabs } from "../hooks/useSwipeGestures";

// 🟢 Import legal content sections
import Terms from "./legal/Terms";
import Compliance2257 from "./legal/Compliance2257";
import AboutUs from "./legal/AboutUs";
import DMCA from "./legal/DMCA";
import Privacy from "./legal/Privacy";
import Cookies from "./legal/Cookies";

const LEGAL_TABS = [
  { id: "about", label: "About Us", shortLabel: "About", charter: "Section 01 · Platform Overview" },
  { id: "terms", label: "Terms of Service", shortLabel: "Terms", charter: "Section 02 · Terms & Charter" },
  { id: "privacy", label: "Privacy Policy", shortLabel: "Privacy", charter: "Section 03 · Privacy & Data Protection" },
  { id: "cookies", label: "Cookie Policy", shortLabel: "Cookies", charter: "Section 04 · Cookies & Storage" },
  { id: "dmca", label: "DMCA Policy", shortLabel: "DMCA", charter: "Section 05 · Intellectual Property" },
  { id: "2257", label: "2257 Compliance", shortLabel: "2257", charter: "Section 06 · 18 U.S.C. § 2257" }
];

export default function LegalPages({ onBack, initialPage = "terms", isExiting = false }) {
  const [activePage, setActivePage] = useState(initialPage);
  const [tabDirection, setTabDirection] = useState("initial");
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
    const prevIdx = LEGAL_TABS.findIndex((t) => t.id === activePage);
    const nextIdx = LEGAL_TABS.findIndex((t) => t.id === tabId);
    if (prevIdx !== -1 && nextIdx !== -1 && prevIdx !== nextIdx) {
      setTabDirection(nextIdx > prevIdx ? "forward" : "backward");
    }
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
  const contentShiftRef = useRef(null);
  const legalIndicatorRef = useRef(null);
  const activeLegalIdxRef = useRef(Math.max(0, activeTabIndex));
  activeLegalIdxRef.current = Math.max(0, activeTabIndex);

  const handleLegalSwipeProgress = ({ progress, phase }) => {
    const ind = legalIndicatorRef.current;
    if (!ind) return;
    const curIdx = activeLegalIdxRef.current;
    const curTab = LEGAL_TABS[curIdx];
    const curEl = curTab && tabRefs.current[curTab.id];
    if (!curEl) return;

    if (phase === "drag") {
      const targetTab = LEGAL_TABS[progress < 0 ? curIdx + 1 : curIdx - 1];
      const nextEl = targetTab && tabRefs.current[targetTab.id];
      const frac = Math.min(1, Math.abs(progress));
      const nextLeft = nextEl
        ? curEl.offsetLeft + (nextEl.offsetLeft - curEl.offsetLeft) * frac
        : curEl.offsetLeft - progress * 20;
      const nextWidth = nextEl
        ? curEl.offsetWidth + (nextEl.offsetWidth - curEl.offsetWidth) * frac
        : curEl.offsetWidth;
      ind.style.transition = "none";
      ind.style.transform = `translate3d(${nextLeft.toFixed(1)}px, 0, 0)`;
      ind.style.width = `${nextWidth.toFixed(1)}px`;
    } else if (phase === "cancel") {
      ind.style.transition = "transform 260ms cubic-bezier(0.22, 1, 0.36, 1), width 260ms cubic-bezier(0.22, 1, 0.36, 1)";
      ind.style.transform = `translate3d(${curEl.offsetLeft}px, 0, 0)`;
      ind.style.width = `${curEl.offsetWidth}px`;
    } else if (phase === "commit") {
      const targetTab = LEGAL_TABS[progress < 0 ? curIdx + 1 : curIdx - 1];
      const nextEl = targetTab && tabRefs.current[targetTab.id];
      ind.style.transition = "transform 280ms cubic-bezier(0.22, 1, 0.36, 1), width 280ms cubic-bezier(0.22, 1, 0.36, 1)";
      if (nextEl) {
        ind.style.transform = `translate3d(${nextEl.offsetLeft}px, 0, 0)`;
        ind.style.width = `${nextEl.offsetWidth}px`;
      }
    }
  };

  useSwipeTabs({
    ref: containerRef,
    visualShiftRef: contentShiftRef,
    activeIndex: Math.max(0, activeTabIndex),
    count: LEGAL_TABS.length,
    enabled: !isDesktop && !isExiting,
    ignoreRightAtFirst: true,
    leftEdgeExcludePx: activeTabIndex > 0 ? 44 : 24,
    onDragProgress: handleLegalSwipeProgress,
    onChange: (nextIdx) => {
      const next = LEGAL_TABS[nextIdx];
      if (next) handleTabSelect(next.id);
    }
  });

  useSwipeBack({
    ref: containerRef,
    enabled: !isDesktop && !isExiting,
    edgeOnly: activeTabIndex > 0,
    edgeWidth: 44,
    keepOffscreenOnCommit: true,
    onBack
  });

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
    <div
      ref={containerRef}
      className="legal-shell hide-scrollbar"
      style={{
        ...containerStyle,
        pointerEvents: isExiting ? "none" : "auto",
        boxShadow: "-12px 0 32px rgba(0, 0, 0, 0.48)",
        animation: isExiting
          ? "nhmNavPopOut 190ms cubic-bezier(0.32, 0.72, 0, 1) forwards"
          : "nhmNavPushIn 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards"
      }}
    >
      {/* 🟢 ATELIER TOP HEADER BAR */}
      <header style={headerStyle}>
        <div style={headerInnerStyle}>
          <button onClick={onBack} aria-label="Back" style={backBtnStyle}>
            <ArrowLeft size={isDesktop ? 18 : 22} strokeWidth={2.4} color="var(--atelier-ivory, #f2efe9)" />
            {isDesktop && (
              <span style={{ fontSize: "13.5px", fontWeight: "600", color: "var(--atelier-ivory, #f2efe9)" }}>
                Back to Gallery
              </span>
            )}
          </button>

          <div style={headerBrandStyle}>
            <AtelierCrest size={16} />
            <span style={headerTitleStyle}>Legal Center</span>
          </div>

          <div style={{ width: isDesktop ? "128px" : "48px" }} />
        </div>
      </header>

      {/* 🟢 SLIDABLE ATELIER NAVIGATION TABS */}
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
                      fontFamily: "var(--font-sans, 'Plus Jakarta Sans', sans-serif)",
                      color: isActive ? "var(--atelier-ivory, #f2efe9)" : "var(--atelier-muted, #8a877f)",
                      fontWeight: isActive ? "700" : "500",
                      fontSize: "13.5px",
                      letterSpacing: "0.01em",
                      transition: "color 0.25s ease, font-weight 0.2s ease",
                      display: "inline-block"
                    }}
                  >
                    {isDesktop ? tab.label : tab.shortLabel}
                  </span>
                </button>
              );
            })}

            {/* Sliding Champagne Indicator Pill */}
            <div 
              ref={legalIndicatorRef}
              style={{ 
                ...indicatorStyle, 
                transform: `translate3d(${indicatorStyleState.left}px, 0, 0)`, 
                width: `${indicatorStyleState.width}px` 
              }}
            >
              <div style={indicatorPillStyle} />
            </div>
          </nav>
        </div>
      </div>

      {/* 🟢 MAIN DOCUMENT VIEW (Atelier Editorial Layout) */}
      <div style={{ ...contentContainerStyle, overflowX: "clip" }}>
        <main
          ref={contentShiftRef}
          key={`legal-${activePage}`}
          className={
            tabDirection === "forward"
              ? "nhm-sub-forward-in"
              : tabDirection === "backward"
                ? "nhm-sub-backward-in"
                : ""
          }
          style={{
            padding: isDesktop ? "40px 24px 72px" : "24px 18px 56px",
            width: "100%",
            boxSizing: "border-box"
          }}
        >
          {/* Hero Header */}
          <div style={heroHeaderStyle}>
            <div style={charterSealStyle}>
              <svg width="7" height="7" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path d="M6 0.8L7.45 4.55L11.2 6L7.45 7.45L6 11.2L4.55 7.45L0.8 6L4.55 4.55L6 0.8Z" fill="#d1d5db" />
              </svg>
              <span>{activeTabDetails.charter}</span>
            </div>

            <h1 style={{
              fontFamily: "inherit",
              fontSize: isDesktop ? "32px" : "25px",
              fontWeight: "700",
              color: "#f4f4f5",
              margin: "0 0 10px 0",
              letterSpacing: "-0.025em",
              lineHeight: "1.16"
            }}>
              {activeTabDetails.label}
            </h1>

            <div style={heroMetaStyle}>
              <span>Last updated · February 2026</span>
              <span style={{ color: "rgba(156, 163, 175, 0.55)" }}>&bull;</span>
              <span>NaijaHomemade Charter</span>
            </div>

            <div style={heroRuleStyle} />
          </div>

          {/* Editorial Article Content */}
          <div className="legal-article-content selectable-text">
            {renderContent()}
          </div>

          {/* Architectural Prev / Next Document Navigator */}
          <div style={bottomNavRowStyle}>
            {prevTab ? (
              <button onClick={() => handleTabSelect(prevTab.id)} className="legal-doc-nav-btn" style={docNavBtnStyle}>
                <span style={docNavEyebrowStyle}>&larr; Previous Document</span>
                <span style={docNavTitleStyle}>{prevTab.label}</span>
              </button>
            ) : <span />}

            {nextTab && (
              <button onClick={() => handleTabSelect(nextTab.id)} className="legal-doc-nav-btn" style={{ ...docNavBtnStyle, alignItems: "flex-end", textAlign: "right" }}>
                <span style={docNavEyebrowStyle}>Next Document &rarr;</span>
                <span style={docNavTitleStyle}>{nextTab.label}</span>
              </button>
            )}
          </div>

          {/* Compliance Support Note */}
          <div style={supportBannerStyle}>
            <span>
              Questions regarding our policies? Contact our compliance atelier at{" "}
              <a href="mailto:legal@naijahomemade.com" style={supportLinkStyle}>
                legal@naijahomemade.com
              </a>
            </span>
          </div>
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
          font-family: var(--font-sans, 'Plus Jakarta Sans', sans-serif);
        }

        @keyframes legalFadeIn {
          from { opacity: 0; transform: translateY(5px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .legal-doc-nav-btn:hover {
          border-color: rgba(230, 213, 184, 0.32) !important;
          background: #17171b !important;
        }

        /* Scoped normalization for Atelier Editorial reading */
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
          font-family: inherit !important;
          color: #f4f4f5 !important;
          font-size: 21px !important;
          font-weight: 700 !important;
          letter-spacing: -0.02em !important;
          margin-top: 36px !important;
          margin-bottom: 14px !important;
          padding-bottom: 6px !important;
          border-bottom: none !important;
        }

        .legal-article-content h3 {
          font-family: inherit !important;
          color: #f4f4f5 !important;
          font-size: 15.5px !important;
          font-weight: 600 !important;
          letter-spacing: -0.01em !important;
          margin-top: 24px !important;
          margin-bottom: 8px !important;
        }

        .legal-article-content p {
          font-family: inherit !important;
          color: #d1d5db !important;
          line-height: 1.8 !important;
          font-size: 15px !important;
          margin-bottom: 16px !important;
        }

        .legal-article-content strong {
          color: #f4f4f5 !important;
          font-weight: 600 !important;
        }

        .legal-article-content a {
          color: #f3f4f6 !important;
          text-decoration: underline !important;
          text-decoration-color: rgba(243, 244, 246, 0.35) !important;
          text-underline-offset: 3px !important;
        }

        .legal-article-content code {
          font-family: var(--font-mono, ui-monospace, monospace) !important;
          font-size: 13px !important;
          color: #e5e7eb !important;
          background: #16181e !important;
          padding: 3px 8px !important;
          border-radius: 9999px !important;
          border: none !important;
        }

        .legal-article-content ul, .legal-article-content ol {
          color: var(--atelier-ink, #d6d3cc) !important;
          padding-left: 20px !important;
          margin-bottom: 18px !important;
          line-height: 1.8 !important;
          font-size: 15px !important;
        }

        .legal-article-content li {
          margin-bottom: 8px !important;
        }

        .legal-article-content li::marker {
          color: rgba(230, 213, 184, 0.72) !important;
        }

        .legal-article-content hr {
          display: none !important;
        }

        /* Seamless obsidian callout cards */
        .legal-article-content .atelier-legal-callout,
        .legal-article-content div[style*="background: rgb(26, 26, 26)"],
        .legal-article-content div[style*="background: #1a1a1a"],
        .legal-article-content div[style*="border-left: 2px solid"] {
          background: #111215 !important;
          border: none !important;
          border-radius: 18px !important;
          padding: 18px 20px !important;
          margin: 22px 0 !important;
        }

        .legal-article-content .atelier-legal-callout--alert {
          background: linear-gradient(180deg, rgba(225, 29, 72, 0.08) 0%, #111215 100%) !important;
        }

        /* Gallery tables */
        .legal-article-content table {
          width: 100% !important;
          border-collapse: collapse !important;
          background: #111215 !important;
          border: none !important;
          border-radius: 18px !important;
          overflow: hidden !important;
          margin: 16px 0 26px 0 !important;
          font-size: 13.5px !important;
        }

        .legal-article-content th {
          background: #16181e !important;
          color: #f4f4f5 !important;
          font-weight: 600 !important;
          font-size: 12px !important;
          letter-spacing: 0.04em !important;
          text-transform: uppercase !important;
          padding: 12px 14px !important;
          border-bottom: none !important;
          text-align: left !important;
        }

        .legal-article-content td {
          padding: 12px 14px !important;
          border-bottom: none !important;
          color: #d1d5db !important;
        }

        .legal-article-content td:first-child {
          font-family: var(--font-mono, ui-monospace, monospace) !important;
          font-size: 12.5px !important;
          color: #f4f4f5 !important;
        }

        .legal-article-content tr:last-child td {
          border-bottom: none !important;
        }
      `}</style>
    </div>
  );
}

// 🖌 Centralized Atelier Styles
const containerStyle = { 
  minHeight: "100vh", 
  background: "var(--atelier-canvas, #09090b)", 
  color: "var(--atelier-ink, #d6d3cc)", 
  position: "fixed", 
  inset: 0, 
  zIndex: 2000350, 
  overflowY: "auto",
  overscrollBehaviorY: "contain"
};

const headerStyle = { 
  display: "flex", 
  alignItems: "center", 
  justifyContent: "center",
  height: "52px",
  padding: "0 14px", 
  boxSizing: "border-box",
  borderBottom: "none", 
  position: "sticky", 
  top: 0, 
  background: "rgba(10, 11, 13, 0.92)", 
  backdropFilter: "blur(18px)", 
  WebkitBackdropFilter: "blur(18px)",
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
  minWidth: "48px",
  minHeight: "48px",
  padding: "0 4px",
  WebkitTapHighlightColor: "transparent"
};

const headerBrandStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "8px"
};

const headerTitleStyle = {
  fontFamily: "inherit",
  fontSize: "18px",
  fontWeight: "700",
  color: "#f4f4f5",
  letterSpacing: "-0.02em"
};

const navWrapperStyle = {
  position: "sticky",
  top: "52px",
  zIndex: 35,
  width: "100%",
  background: "rgba(10, 11, 13, 0.92)",
  backdropFilter: "blur(18px)",
  WebkitBackdropFilter: "blur(18px)",
  borderBottom: "none"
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
  padding: "13px 14px 12px 14px", 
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
  width: "26px", 
  height: "2.5px", 
  borderRadius: "9999px", 
  background: "#f3f4f6"
};

const contentContainerStyle = { 
  width: "100%",
  maxWidth: "840px",
  margin: "0 auto",
  boxSizing: "border-box"
};

const heroHeaderStyle = {
  marginBottom: "28px"
};

const charterSealStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "5px 12px",
  borderRadius: "9999px",
  background: "#16181e",
  border: "none",
  color: "#e5e7eb",
  fontFamily: "var(--font-mono, ui-monospace, monospace)",
  fontSize: "9.5px",
  fontWeight: "600",
  letterSpacing: "0.14em",
  textTransform: "uppercase",
  marginBottom: "14px"
};

const heroMetaStyle = {
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: "8px",
  fontSize: "12.5px",
  color: "#9ca3af",
  fontWeight: "500",
  marginBottom: "20px"
};

const heroRuleStyle = {
  height: "0px",
  width: "100%",
  background: "transparent"
};

const bottomNavRowStyle = {
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  alignItems: "stretch",
  gap: "12px",
  marginTop: "48px",
  paddingTop: "12px",
  borderTop: "none"
};

const docNavBtnStyle = {
  background: "#111215",
  border: "none",
  borderRadius: "20px",
  color: "#f4f4f5",
  cursor: "pointer",
  padding: "14px 16px",
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  textAlign: "left",
  gap: "4px",
  minWidth: 0,
  transition: "background 0.2s ease"
};

const docNavEyebrowStyle = {
  fontFamily: "var(--font-mono, ui-monospace, monospace)",
  fontSize: "10px",
  letterSpacing: "0.1em",
  textTransform: "uppercase",
  color: "#9ca3af"
};

const docNavTitleStyle = {
  fontFamily: "inherit",
  fontSize: "15.5px",
  fontWeight: "700",
  color: "#f4f4f5"
};

const supportBannerStyle = {
  marginTop: "28px",
  padding: "16px 18px",
  borderRadius: "20px",
  background: "#111215",
  border: "none",
  fontSize: "12.5px",
  color: "#9ca3af",
  lineHeight: "1.65"
};

const supportLinkStyle = {
  color: "#f3f4f6",
  textDecoration: "underline",
  textDecorationColor: "rgba(243, 244, 246, 0.38)",
  textUnderlineOffset: "3px",
  fontWeight: "600"
};
