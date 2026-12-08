import React from "react";

// 🟢 IMPORT YOUR CENTRAL CONFIG
import { APP_CONFIG } from "../../config";

export default function DMCA() {
  const headerStyle = { color: "#f4f4f5", marginTop: "32px", marginBottom: "12px", fontSize: "20px", fontWeight: "700" };
  const subHeaderStyle = { color: "#f4f4f5", marginTop: "20px", marginBottom: "8px", fontSize: "16px", fontWeight: "600" };
  const textBlockStyle = { marginBottom: "16px", lineHeight: "1.75", color: "#d4d4d8" };
  const noticeBoxStyle = { borderLeft: "2px solid rgba(255, 255, 255, 0.25)", paddingLeft: "16px", margin: "20px 0" };

  // 🟢 Auto-format the brand name and domain
  const brandName = APP_CONFIG.appNamePrefix.charAt(0).toUpperCase() + 
                    APP_CONFIG.appNamePrefix.slice(1).toLowerCase() + 
                    APP_CONFIG.appNameSuffix.toLowerCase();
                    
  const cleanDomain = `${APP_CONFIG.appNamePrefix.toLowerCase()}${APP_CONFIG.appNameSuffix.toLowerCase()}.com`;
  const domainName = `www.${cleanDomain}`;

  return (
    <div style={{ lineHeight: "1.75", color: "#d4d4d8", fontSize: "15px" }}>
      <p style={textBlockStyle}>
        We take claims of copyright infringement seriously. We will respond to notices of alleged copyright infringement that comply with the Digital Millennium Copyright Act (the “DMCA”) or any other applicable intellectual property legislation or laws. Responses may include removing, blocking, or disabling access to material claimed to be the subject of infringing activity, terminating the user’s access to <strong>https://{domainName}</strong>, or all of the foregoing.
      </p>

      <p style={textBlockStyle}>
        If you believe any material accessible on <strong>{brandName}</strong> infringes your copyright, you may submit a notification. These requests should only be submitted by the copyright owner, or an agent authorized to act on the owner’s behalf.
      </p>

      <h2 style={headerStyle}>Filing a DMCA Notice</h2>
      <p style={textBlockStyle}>
        If you choose to request removal of content, please remember that you are initiating a legal process. Do not make false claims. Misuse of this process may result in the suspension of your account or other legal consequences.
      </p>

      <div className="atelier-legal-callout" style={noticeBoxStyle}>
        <p style={{ ...textBlockStyle, color: "#f2efe9", fontWeight: "600" }}>Your DMCA Notice must include the following:</p>
        <ul style={{ paddingLeft: "20px", display: "flex", flexDirection: "column", gap: "10px", margin: 0 }}>
          <li>Identification of the copyrighted work you believe to have been infringed.</li>
          <li>Identification of the material you believe to be infringing, including the <strong>exact URL(s)</strong>.</li>
          <li>Your contact information (name, address, telephone number, and email).</li>
          <li>A statement of "good faith belief" that the use is not authorized by the owner.</li>
          <li>A statement that the information is accurate, under penalty of perjury.</li>
          <li>A physical or electronic signature of the copyright owner or authorized representative.</li>
        </ul>
      </div>

      <h3 style={subHeaderStyle}>Designated Copyright Agent</h3>
      <div className="atelier-legal-callout" style={noticeBoxStyle}>
        <p style={{ margin: 0, color: "#d6d3cc", lineHeight: "1.7" }}>
          <strong style={{ color: "#f2efe9" }}>Compliance Officer</strong><br/>
          {APP_CONFIG.companyName}<br/>
          {APP_CONFIG.legalAddress.map((line, index) => (
            <React.Fragment key={index}>
              {line}<br/>
            </React.Fragment>
          ))}
          <strong>Email:</strong> <a href={`mailto:${APP_CONFIG.supportEmail}`} style={{ color: "#f3f4f6", textDecoration: "underline" }}>{APP_CONFIG.supportEmail}</a>
        </p>
      </div>

      <h2 style={headerStyle}>Counter-Notification Procedures</h2>
      <p style={textBlockStyle}>
        If you believe that material you posted on <strong>{brandName}</strong> was removed by mistake or misidentification, you may file a counter-notification with our designated agent listed above.
      </p>

      <div className="atelier-legal-callout" style={noticeBoxStyle}>
        <p style={{ ...textBlockStyle, color: "#f2efe9", fontWeight: "600" }}>The Counter-Notice must include:</p>
        <ul style={{ paddingLeft: "20px", display: "flex", flexDirection: "column", gap: "10px", margin: 0 }}>
          <li>Your name, address, and phone number.</li>
          <li>Identification of the content and its location before removal.</li>
          <li>A statement under penalty of perjury of your good faith belief that removal was a mistake.</li>
          <li>A statement of consent to the jurisdiction of the U.S. Federal District Court (or local equivalent) and acceptance of service of process.</li>
        </ul>
      </div>

      <h2 style={headerStyle}>Repeat Infringers</h2>
      <p style={textBlockStyle}>
        In accordance with the DMCA and other applicable law, we have adopted a policy of terminating or disabling, in appropriate circumstances and at our sole discretion, the accounts of users who are deemed to be repeat infringers.
      </p>

      <h2 style={headerStyle}>Content Fingerprinting</h2>
      <p style={textBlockStyle}>
        <strong>{brandName}</strong> uses automated audiovisual identification systems to assist us in identifying and blocking potentially infringing content from being uploaded. Videos uploaded to our platform are compared against a database of digital fingerprints. When a video is matched to a digital fingerprint, access to it is disabled.
      </p>
    </div>
  );
}