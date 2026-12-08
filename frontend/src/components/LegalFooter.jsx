import React from "react";
import { FaTelegram, FaXTwitter, FaInstagram, FaTiktok, FaSnapchat } from "react-icons/fa6";
import { APP_CONFIG } from "../config";
import { AtelierCrest } from "./AtelierIdentity";

export default function LegalFooter({ onOpenLegal }) {
  const handleLegalClick = (e, pageId) => {
    e.preventDefault();
    if (onOpenLegal) {
      onOpenLegal(pageId);
    } else {
      window.dispatchEvent(new CustomEvent("openLegalPage", { detail: pageId }));
    }
  };

  return (
    <footer style={footerStyle}>
      {/* Atelier Social Medallions */}
      <div style={socialFooterStyle}>
        <a href="https://t.me/+z-toLOLI2eVjMmYx" target="_blank" rel="noopener noreferrer" style={socialIconStyle} aria-label="Telegram">
           <FaTelegram size={18} />
        </a>
        <a href="https://x.com/addicti18844563" target="_blank" rel="noopener noreferrer" style={socialIconStyle} aria-label="X">
           <FaXTwitter size={18} />
        </a>
        <a href="https://www.instagram.com/nyashbender" target="_blank" rel="noopener noreferrer" style={socialIconStyle} aria-label="Instagram">
           <FaInstagram size={18} />
        </a>
        <a href="https://tiktok.com/@yourlink" target="_blank" rel="noopener noreferrer" style={socialIconStyle} aria-label="TikTok">
           <FaTiktok size={18} />
        </a>
        <a href="https://snapchat.com/add/yourlink" target="_blank" rel="noopener noreferrer" style={socialIconStyle} aria-label="Snapchat">
           <FaSnapchat size={18} />
        </a>
      </div>

      {/* Atelier Hairline + Charter Links */}
      <div style={linkSectionStyle}>
        <div style={crestDividerStyle}>
          <span style={crestRuleSideStyle} />
          <AtelierCrest size={15} />
          <span style={crestRuleSideStyle} />
        </div>

        <div style={linkRowStyle}>
          <a href="/about" onClick={(e) => handleLegalClick(e, "about")} style={linkStyle}>About</a>
          <a href="/terms" onClick={(e) => handleLegalClick(e, "terms")} style={linkStyle}>Terms</a>
          <a href="/privacy" onClick={(e) => handleLegalClick(e, "privacy")} style={linkStyle}>Privacy</a>
          <a href="/cookies" onClick={(e) => handleLegalClick(e, "cookies")} style={linkStyle}>Cookies</a>
          <a href="/dmca" onClick={(e) => handleLegalClick(e, "dmca")} style={linkStyle}>DMCA</a>
          <a href="/2257" onClick={(e) => handleLegalClick(e, "2257")} style={linkStyle}>2257</a>
        </div>
      </div>

      <p style={copyrightStyle}>
        &copy; {new Date().getFullYear()} {APP_CONFIG.appNamePrefix} {APP_CONFIG.appNameSuffix}. All rights reserved.
      </p>
    </footer>
  );
}

// 🖌 Atelier Footer Styles
const footerStyle = { 
  padding: "40px 0 80px",
  textAlign: "center", 
  marginTop: "20px",
  width: "100%", 
  boxSizing: "border-box" 
};

const socialFooterStyle = {
  display: "flex",
  justifyContent: "center",
  alignItems: "center",
  flexWrap: "nowrap",
  gap: "12px",
  marginBottom: "24px"
};

const socialIconStyle = { 
  display: "flex", 
  alignItems: "center",
  justifyContent: "center",
  color: "#9ca3af", 
  textDecoration: "none", 
  width: "38px",
  height: "38px",
  background: "#111215",
  border: "1px solid #22252c",
  borderRadius: "8px", 
  transition: "all 0.2s ease" 
};

const linkSectionStyle = {
  borderTop: "1px solid #22252c",
  paddingTop: "20px",
  marginBottom: "18px"
};

const crestDividerStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "12px",
  maxWidth: "200px",
  margin: "0 auto 14px auto"
};

const crestRuleSideStyle = {
  flex: 1,
  height: "1px",
  background: "linear-gradient(90deg, transparent, #22252c, transparent)"
};

const linkRowStyle = { 
  display: "flex", 
  flexWrap: "wrap", 
  justifyContent: "center", 
  gap: "16px"
};

const linkStyle = {
  fontFamily: "var(--font-sans, 'Inter', 'Plus Jakarta Sans', sans-serif)",
  color: "#9ca3af",
  fontSize: "12px",
  textDecoration: "none",
  fontWeight: "600",
  letterSpacing: "0.02em",
  transition: "color 0.2s"
};

const copyrightStyle = {
  color: "#6b7280",
  fontSize: "11px",
  letterSpacing: "0.02em",
  textTransform: "capitalize"
};