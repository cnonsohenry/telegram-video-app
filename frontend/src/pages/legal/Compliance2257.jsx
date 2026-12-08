import React from "react";

// 🟢 IMPORT YOUR CENTRAL CONFIG
import { APP_CONFIG } from "../../config";

export default function Compliance2257() {
  const sectionHeaderStyle = { color: "#f4f4f5", marginTop: "28px", marginBottom: "10px", fontSize: "17px", fontWeight: "600" };
  const textBlockStyle = { marginBottom: "16px", lineHeight: "1.75", color: "#d4d4d8" };
  const noticeBoxStyle = { borderLeft: "2px solid rgba(255, 255, 255, 0.25)", paddingLeft: "16px", margin: "20px 0" };

  // 🟢 Auto-format the brand name for prose
  const brandName = APP_CONFIG.appNamePrefix.charAt(0).toUpperCase() + 
                    APP_CONFIG.appNamePrefix.slice(1).toLowerCase() + 
                    APP_CONFIG.appNameSuffix.toLowerCase();

  return (
    <div style={{ lineHeight: "1.75", color: "#d4d4d8", fontSize: "15px" }}>
      <p style={{ ...textBlockStyle, color: "#f4f4f5", fontWeight: "600" }}>
        All models, actors, and other persons appearing in visual depictions of actual or simulated sexually explicit conduct on this website were 18 years of age or older at the time of the creation of such depictions.
      </p>

      <div style={textBlockStyle}>
        <p>
          The operator of <strong>{brandName}</strong> is not the producer (whether primary or secondary as defined in 18 U.S.C. § 2257) of any of the content found on {brandName}. The operator’s activities are limited to the transmission, storage, retrieval, hosting and/or formatting of depictions posted by third-party users.
        </p>
      </div>

      <h3 style={sectionHeaderStyle}>Requests for Records</h3>
      <p style={textBlockStyle}>
        Please direct any request regarding §2257 records in relation to any content found on {brandName} directly to the respective uploader, amateur, producer, studio, or account holder of the content (<strong>"Verified Uploaders"</strong>).
      </p>
      
      <p style={textBlockStyle}>
        For further assistance in communicating with Verified Uploaders or questions regarding this notice, please contact our compliance department at: 
        <a href={`mailto:${APP_CONFIG.supportEmail}`} style={{ color: "#f3f4f6", marginLeft: "5px", textDecoration: "underline" }}>{APP_CONFIG.supportEmail}</a>.
      </p>

      <h3 style={sectionHeaderStyle}>Strict Compliance Procedures</h3>
      <p style={textBlockStyle}>{brandName} abides by the following mandatory procedures for all uploaded content:</p>
      
      <ul style={{ paddingLeft: "20px", marginBottom: "20px", display: "flex", flexDirection: "column", gap: "10px", color: "#d6d3cc" }}>
        <li>
          <strong style={{ color: "#f2efe9" }}>Identification:</strong> All Verified Uploaders must be over 18 (or the age of majority in their jurisdiction) and are personally identified and verified at account activation.
        </li>
        <li>
          <strong style={{ color: "#f2efe9" }}>Consent & Age:</strong> Uploaders must certify that all individuals in the content are over 18 and freely consented to the production and upload.
        </li>
        <li>
          <strong style={{ color: "#f2efe9" }}>§ 2257 Certification:</strong> As producers, Verified Uploaders certify compliance with record-keeping requirements under U.S.C. § 2257 and agree to deliver documentation promptly upon request.
        </li>
        <li>
          <strong style={{ color: "#f2efe9" }}>Policy Adherence:</strong> Content must not violate our Child Sexual Abuse Material (CSAM) Policy or Non-Consensual Content Policy.
        </li>
      </ul>

      <h3 style={sectionHeaderStyle}>Custodian of Records</h3>
      <div className="atelier-legal-callout" style={noticeBoxStyle}>
        <p style={{ margin: 0, fontStyle: "normal", color: "#d6d3cc", lineHeight: "1.7" }}>
          <strong style={{ color: "#f2efe9" }}>Compliance Department</strong><br/>
          {APP_CONFIG.companyName}<br/>
          {APP_CONFIG.legalAddress.map((line, index) => (
            <React.Fragment key={index}>
              {line}<br/>
            </React.Fragment>
          ))}
        </p>
      </div>

      <p style={{ marginTop: "30px", fontSize: "12.5px", color: "#71717a" }}>
        This statement is made pursuant to 18 U.S.C. § 2257 and related federal regulations.
      </p>
    </div>
  );
}