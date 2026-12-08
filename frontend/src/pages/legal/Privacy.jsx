import React from "react";

// 🟢 IMPORT YOUR CENTRAL CONFIG
import { APP_CONFIG } from "../../config";

export default function Privacy() {
  const headerStyle = { color: "#f4f4f5", marginTop: "32px", marginBottom: "12px", fontSize: "20px", fontWeight: "700" };
  const subHeaderStyle = { color: "#f4f4f5", marginTop: "20px", marginBottom: "8px", fontSize: "16px", fontWeight: "600" };
  const textBlockStyle = { marginBottom: "16px", lineHeight: "1.75", color: "#d4d4d8" };
  const noticeBoxStyle = { borderLeft: "2px solid rgba(255, 255, 255, 0.25)", paddingLeft: "16px", margin: "20px 0" };

  // 🟢 Auto-format the brand name, domain, and DPO email
  const brandName = APP_CONFIG.appNamePrefix.charAt(0).toUpperCase() + 
                    APP_CONFIG.appNamePrefix.slice(1).toLowerCase() + 
                    APP_CONFIG.appNameSuffix.toLowerCase();
                    
  const cleanDomain = `${APP_CONFIG.appNamePrefix.toLowerCase()}${APP_CONFIG.appNameSuffix.toLowerCase()}.com`;
  const domainName = `www.${cleanDomain}`;
  const dpoEmail = `dpo@${cleanDomain}`;

  return (
    <div style={{ lineHeight: "1.75", color: "#d6d3cc", fontSize: "15px" }}>
      <div className="atelier-legal-callout" style={noticeBoxStyle}>
        <p style={{ margin: 0, color: "#d6d3cc" }}>
          <strong>NOTE:</strong> This Privacy Notice is drafted in English. In the event of a conflict between the English version and any translation, the English version shall prevail.
        </p>
      </div>

      <section>
        <p style={textBlockStyle}>
          <strong>{APP_CONFIG.companyName}</strong> (hereinafter “we”, “us” or “our”) operates the website 
          <strong> {domainName}</strong> (hereinafter “{brandName}”) and is the controller of the information 
          collected or provided via the platform.
        </p>
        <p style={textBlockStyle}>
          Please read this Privacy Notice carefully. Your access to and use of {brandName} signifies that you have 
          read and understand all terms within this Privacy Notice. We respect your privacy and are committed to 
          protecting your personal data.
        </p>
      </section>

      <section>
        <h2 style={headerStyle}>1. Scope</h2>
        <p style={textBlockStyle}>
          This Privacy Notice applies to information we process on {brandName} and through your communications 
          with us via email, online support chats, or phone support. “Processing” refers to any operation performed 
          on personal data, including collection, storage, use, and erasure.
        </p>
      </section>

      <section>
        <h2 style={headerStyle}>2. Our Policy Towards Minors</h2>
        <div className="atelier-legal-callout atelier-legal-callout--alert" style={{ ...noticeBoxStyle, borderLeftColor: "#e11d48" }}>
          <p style={{ margin: 0, color: "#f2efe9" }}>
            <strong>STRICT PROHIBITION:</strong> {brandName} prohibits minors from using the platform. Access is 
            forbidden for persons under the age of 18. If you believe a minor has provided us with personal 
            information, contact <strong>{APP_CONFIG.supportEmail}</strong> immediately for deletion.
          </p>
        </div>
      </section>

      <section>
        <h2 style={headerStyle}>3. Legal Grounds for Processing</h2>
        <p style={textBlockStyle}>
          We process personal data in accordance with applicable data protection laws. Our legal grounds include contract fulfillment, consent, and legitimate operational interests.
        </p>
      </section>

      <section>
        <h2 style={headerStyle}>4. Information We Collect</h2>
        <p style={textBlockStyle}>
          We collect information directly from you, automatically when you navigate {brandName}, and from third parties:
        </p>

        <h3 style={subHeaderStyle}>Account & Community Information</h3>
        <ul style={{ paddingLeft: "20px", display: "flex", flexDirection: "column", gap: "8px", color: "#d6d3cc" }}>
          <li><strong>Email Address:</strong> Used for account credentials, verification, and critical service notifications.</li>
          <li><strong>Username & Display Name:</strong> Used to identify your public activity on the platform.</li>
          <li><strong>Profile Picture URL:</strong> Used as your default profile avatar on the platform (which you can change anytime).</li>
        </ul>

        <h3 style={subHeaderStyle}>Google Sign-In & OAuth Users</h3>
        <p style={textBlockStyle}>
          When you register or log in using Google Sign-In (OAuth 2.0), we receive specific profile information from Google with your explicit permission:
        </p>
        <ul style={{ paddingLeft: "20px", display: "flex", flexDirection: "column", gap: "8px", color: "#d6d3cc" }}>
          <li><strong>Google Account Identifier:</strong> Unique numeric Google ID (<code>sub</code>) to securely authenticate your account.</li>
          <li><strong>Full Name:</strong> Used to set your initial display name on {brandName}.</li>
          <li><strong>Verified Email Address:</strong> Used to authenticate your account and prevent fraud.</li>
          <li><strong>Profile Picture URL:</strong> Used as your initial avatar.</li>
        </ul>
      </section>

      <section>
        <h2 style={headerStyle}>5. Google API Services & OAuth 2.0 User Data Policy</h2>
        <div className="atelier-legal-callout" style={noticeBoxStyle}>
          <p style={{ margin: "0 0 10px 0", color: "#f2efe9", fontWeight: "700", fontSize: "16px" }}>
            Google User Data Protection & Limited Use Disclosure
          </p>
          <p style={{ margin: "0 0 10px 0", lineHeight: "1.7" }}>
            {brandName} complies strictly with Google's API Services User Data Policy regarding data accessed through Google OAuth:
          </p>
          <ul style={{ paddingLeft: "20px", margin: "0 0 12px 0", lineHeight: "1.7", display: "flex", flexDirection: "column", gap: "8px" }}>
            <li><strong>Limited Access:</strong> We only request basic Google identity scopes (<code>profile</code>, <code>email</code>, <code>openid</code>) necessary to create and authenticate your account. We never request access to your Google Drive, Gmail messages, Contacts, or Calendar.</li>
            <li><strong>No Selling of Google Data:</strong> We <strong>never sell, lease, rent, or trade</strong> your Google user data to any third-party advertisers, data brokers, or commercial marketing entities.</li>
            <li><strong>No Third-Party AI Training:</strong> Your Google user data is never used or transferred to develop, train, or improve any generalized Artificial Intelligence (AI) or Machine Learning (ML) models.</li>
            <li><strong>Data Sharing Restrictions:</strong> Google user data is only shared with trusted cloud infrastructure providers strictly as required to provide you with the {brandName} service, and never for secondary purposes.</li>
          </ul>
          <p style={{ margin: "0", color: "#d1d5db", fontStyle: "italic" }}>
            <strong>Mandatory Google Limited Use Compliance:</strong> {brandName}’s use and transfer to any other app of information received from Google APIs will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" style={{ color: "#f3f4f6", textDecoration: "underline" }}>Google API Services User Data Policy</a>, including the Limited Use requirements.
          </p>
        </div>
      </section>

      <section>
        <h2 style={headerStyle}>6. Disclosure of Information</h2>
        <p style={textBlockStyle}>We may disclose your personal information only in the following limited circumstances:</p>
        <ul style={{ paddingLeft: "20px", display: "flex", flexDirection: "column", gap: "8px" }}>
          <li><strong>Public Community Information:</strong> Your username, public display name, and avatar are visible when you post comments, like videos, or share creator content.</li>
          <li><strong>Essential Service Providers:</strong> Trusted third parties who assist in operating the website, including secure database providers, Cloudflare CDN, and payment gateways. All service providers are contractually bound to confidentiality and data protection.</li>
          <li><strong>Legal Authorities:</strong> When required by lawful court order, subpoena, or to protect the vital interests, safety, and legal rights of our users and the public.</li>
        </ul>
      </section>

      <section>
        <h2 style={headerStyle}>7. Biometric Information</h2>
        <p style={textBlockStyle}>
          We utilize third-party facial recognition technology solely for verified creator identity and 18+ age verification. 
          This creates a mathematical representation of facial features to match a creator's selfie with their government-issued ID. 
          We do not store raw biometric data on our servers; it is processed securely by certified third-party verification partners and deleted per statutory retention guidelines.
        </p>
      </section>

      <section>
        <h2 style={headerStyle}>8. Data Retention & Account Deletion (Right to Erasure)</h2>
        <p style={textBlockStyle}>
          We retain your personal data and Google OAuth information only for as long as your account remains active or as necessary to provide you with services.
        </p>
        <div className="atelier-legal-callout" style={noticeBoxStyle}>
          <p style={{ margin: "0 0 10px 0", color: "#f2efe9", fontWeight: "700" }}>How to Request Immediate Data Deletion:</p>
          <p style={{ margin: "0 0 8px 0" }}>
            You have the absolute right to delete your account, personal data, and revoke Google authentication credentials at any time:
          </p>
          <ul style={{ paddingLeft: "20px", margin: "0 0 10px 0", display: "flex", flexDirection: "column", gap: "6px" }}>
            <li><strong>In-App Deletion:</strong> Navigate to <strong>Settings</strong> ➡️ <strong>Account</strong> ➡️ <strong>Delete Account</strong>.</li>
            <li><strong>Email Request:</strong> Send an email with the subject "Data Deletion Request" from your registered email address to <strong>{APP_CONFIG.supportEmail}</strong> or <strong>{dpoEmail}</strong>.</li>
            <li><strong>Google Account Permissions:</strong> You can also instantly revoke {brandName}'s access directly via your <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" style={{ color: "#f3f4f6", textDecoration: "underline" }}>Google Account Security Permissions</a>.</li>
          </ul>
          <p style={{ margin: "0", fontSize: "13px", color: "#8a877f" }}>
            Upon receiving an account deletion request, your profile, authentication tokens, uploaded media, and activity logs are permanently expunged from our live databases within <strong>30 days</strong>.
          </p>
        </div>
      </section>

      <section>
        <h2 style={headerStyle}>9. Your Rights</h2>
        <p style={textBlockStyle}>
          Depending on your jurisdiction (including GDPR in Europe, UK Data Protection Act, and CCPA/CPRA in California), you possess statutory rights regarding your personal data:
        </p>
        
        <ul style={{ paddingLeft: "20px", marginTop: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
          <li><strong>Right of Access:</strong> Request a copy of all personal and authentication data we hold about you.</li>
          <li><strong>Right to Rectification:</strong> Request correction of inaccurate, outdated, or incomplete data.</li>
          <li><strong>Right to Erasure:</strong> Request permanent deletion of your data and revocation of authentication credentials.</li>
          <li><strong>Right to Restrict or Object:</strong> Restrict processing or object to data processing based on legitimate interests.</li>
          <li><strong>Right to Data Portability:</strong> Receive your personal data in a structured, machine-readable format.</li>
        </ul>
      </section>

      <section>
        <h2 style={headerStyle}>10. Contact Information</h2>
        <div className="atelier-legal-callout" style={noticeBoxStyle}>
          <p style={{ margin: "0 0 8px 0", color: "#d6d3cc" }}><strong style={{ color: "#f2efe9" }}>General Support:</strong> {APP_CONFIG.supportEmail}</p>
          <p style={{ margin: "0 0 8px 0", color: "#d6d3cc" }}><strong style={{ color: "#f2efe9" }}>Data Protection Officer:</strong> {dpoEmail}</p>
          <p style={{ margin: 0, color: "#d6d3cc" }}>
            <strong style={{ color: "#f2efe9" }}>Address:</strong><br/>
            {APP_CONFIG.companyName}<br/>
            {APP_CONFIG.legalAddress.map((line, index) => (
              <React.Fragment key={index}>
                {line}<br/>
              </React.Fragment>
            ))}
          </p>
        </div>
      </section>
    </div>
  );
}
