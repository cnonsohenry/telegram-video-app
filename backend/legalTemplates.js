/**
 * Pre-rendered SSR HTML templates for public legal and about pages.
 * Ensures Google Trust & Safety, OAuth verification scanners, and search crawlers
 * immediately receive full policy text in the initial HTTP response without requiring client-side JS execution.
 */

function getPrivacyHtml() {
  return `
  <div style="line-height: 1.8; color: #d6d3cc; font-size: 15px; max-width: 840px; margin: 0 auto; padding: 40px 20px; font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif; background: #09090b;">
    <p style="font-size: 12.5px; color: #8a877f; margin-bottom: 18px;">Last Updated · February 2026</p>

    <div style="background: #111114; padding: 16px 20px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.068); border-left: 2px solid rgba(230,213,184,0.58); margin: 20px 0;">
      <p style="margin: 0; color: #f2efe9;">
        <strong>NOTE:</strong> This Privacy Notice is drafted in English. In the event of a conflict between the English version and any translation, the English version shall prevail.
      </p>
    </div>

    <section>
      <h1 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 32px; margin-bottom: 15px; font-size: 30px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 12px;">Introduction</h1>
      <p style="margin-bottom: 15px;">
        <strong style="color: #f2efe9;">Naija Homemade LLC</strong> (hereinafter “we”, “us” or “our”) operates the website 
        <strong style="color: #f2efe9;"> www.naijahomemade.com</strong> (hereinafter “Naijahomemade”) and is the controller of the information 
        collected or provided via the platform.
      </p>
      <p style="margin-bottom: 15px;">
        Please read this Privacy Notice carefully. Your access to and use of Naijahomemade signifies that you have 
        read and understand all terms within this Privacy Notice. We respect your privacy and are committed to 
        protecting your personal data.
      </p>
    </section>

    <section>
      <h2 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 36px; margin-bottom: 14px; font-size: 22px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 8px;">1. Scope</h2>
      <p style="margin-bottom: 15px;">
        This Privacy Notice applies to information we process on Naijahomemade and through your communications 
        with us via email, online support chats, or phone support. “Processing” refers to any operation performed 
        on personal data, including collection, storage, use, and erasure.
      </p>
    </section>

    <section>
      <h2 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 36px; margin-bottom: 14px; font-size: 22px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 8px;">2. Our Policy Towards Minors</h2>
      <div style="background: linear-gradient(180deg, rgba(225, 29, 72, 0.05) 0%, #111114 100%); padding: 16px 20px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.068); border-left: 2px solid #e11d48; margin: 20px 0;">
        <p style="margin: 0; color: #f2efe9;">
          <strong>STRICT PROHIBITION:</strong> Naijahomemade prohibits minors from using the platform. Access is 
          forbidden for persons under the age of 18. If you believe a minor has provided us with personal 
          information, contact <strong>support@naijahomemade.com</strong> immediately for deletion.
        </p>
      </div>
    </section>

    <section>
      <h2 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 36px; margin-bottom: 14px; font-size: 22px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 8px;">3. The Data We Process About You</h2>
      
      <h3 style="color: #e6d5b8; margin-top: 24px; margin-bottom: 8px; font-size: 15.5px; font-weight: 600;">Unregistered Users</h3>
      <ul style="padding-left: 20px;">
        <li><strong style="color: #f2efe9;">Activity Data:</strong> IP addresses, browser types, and search history.</li>
        <li><strong style="color: #f2efe9;">Identifiers:</strong> Age verification data processed by trusted third-party providers.</li>
      </ul>

      <h3 style="color: #e6d5b8; margin-top: 24px; margin-bottom: 8px; font-size: 15.5px; font-weight: 600;">Registered Users</h3>
      <ul style="padding-left: 20px;">
        <li><strong style="color: #f2efe9;">Contact Data:</strong> Usernames and email addresses.</li>
        <li><strong style="color: #f2efe9;">Sensitive Data:</strong> Information concerning sex life or sexual orientation provided via preferences or interactions.</li>
        <li><strong style="color: #f2efe9;">Biometric Information:</strong> Facial recognition data used solely for identity and age verification.</li>
      </ul>

      <h3 style="color: #e6d5b8; margin-top: 24px; margin-bottom: 8px; font-size: 15.5px; font-weight: 600;">Google Sign-In & OAuth Users</h3>
      <p style="margin-bottom: 15px;">
        When you choose to register or log in using Google Sign-In (OAuth 2.0), we receive specific profile information 
        from Google with your explicit permission:
      </p>
      <ul style="padding-left: 20px;">
        <li><strong style="color: #f2efe9;">Google Account Identifier:</strong> A unique numeric Google ID (<code style="color:#e6d5b8;">sub</code>) to securely identify your account.</li>
        <li><strong style="color: #f2efe9;">Full Name:</strong> Used to set your public display name on Naijahomemade.</li>
        <li><strong style="color: #f2efe9;">Verified Email Address:</strong> Used to authenticate your account, send critical account security notices, and prevent fraud.</li>
        <li><strong style="color: #f2efe9;">Profile Picture URL:</strong> Used as your default profile avatar on the platform (which you can change anytime).</li>
      </ul>

      <h3 style="color: #e6d5b8; margin-top: 24px; margin-bottom: 8px; font-size: 15.5px; font-weight: 600;">Naijahomemade Models & Creators</h3>
      <ul style="padding-left: 20px;">
        <li><strong style="color: #f2efe9;">Application Data:</strong> Legal name, address, and phone number.</li>
        <li><strong style="color: #f2efe9;">Transaction Data:</strong> Tax Identification Numbers and payment details for revenue processing.</li>
        <li><strong style="color: #f2efe9;">Profile Data:</strong> Stage names, ethnicity, and physical measurements for profile completion.</li>
      </ul>
    </section>

    <section>
      <h2 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 36px; margin-bottom: 14px; font-size: 22px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 8px;">4. Purposes of Processing</h2>
      <p style="margin-bottom: 15px;">We process information to:</p>
      <ul style="padding-left: 20px;">
        <li>Provide and manage your user account, login sessions, and community interactions.</li>
        <li>Verify age, consent, and identity to maintain strict platform safety and 18+ compliance.</li>
        <li>Deliver purchased creator subscriptions and process creator revenue disbursements.</li>
        <li>Analyze platform usage, server performance, and optimize technical stability.</li>
        <li>Detect, prevent, and combat unlawful activities, fraud, unauthorized access, and non-consensual content.</li>
      </ul>
    </section>

    <!-- CRITICAL: Mandatory Google API Services User Data Policy & Limited Use Disclosure -->
    <section>
      <h2 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 36px; margin-bottom: 14px; font-size: 22px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 8px;">5. Google API Services & OAuth 2.0 User Data Policy</h2>
      <div style="background: #111114; padding: 18px 22px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.068); border-left: 2px solid rgba(230,213,184,0.58); margin: 20px 0;">
        <p style="margin: 0 0 12px 0; color: #f2efe9; font-weight: 700; font-size: 16px;">
          Google User Data Protection & Limited Use Disclosure
        </p>
        <p style="margin: 0 0 10px 0; line-height: 1.7;">
          Naijahomemade complies strictly with Google's API Services User Data Policy regarding data accessed through Google OAuth:
        </p>
        <ul style="padding-left: 20px; margin: 0 0 14px 0; line-height: 1.7;">
          <li><strong style="color: #f2efe9;">Limited Access:</strong> We only request basic Google identity scopes (<code style="color:#e6d5b8;">profile</code>, <code style="color:#e6d5b8;">email</code>, <code style="color:#e6d5b8;">openid</code>) necessary to create and authenticate your account. We never request access to your Google Drive, Gmail messages, Contacts, or Calendar.</li>
          <li><strong style="color: #f2efe9;">No Selling of Google Data:</strong> We <strong style="color: #f2efe9;">never sell, lease, rent, or trade</strong> your Google user data to any third-party advertisers, data brokers, or commercial marketing entities.</li>
          <li><strong style="color: #f2efe9;">No Third-Party AI Training:</strong> Your Google user data is never used or transferred to develop, train, or improve any generalized Artificial Intelligence (AI) or Machine Learning (ML) models.</li>
          <li><strong style="color: #f2efe9;">Data Sharing Restrictions:</strong> Google user data is only shared with trusted cloud infrastructure providers strictly as required to provide you with the Naijahomemade service, and never for secondary purposes.</li>
        </ul>
        <p style="margin: 0; color: #d6d3cc; font-style: italic; border-top: 1px solid rgba(255,255,255,0.068); padding-top: 10px;">
          <strong style="color: #f2efe9;">Mandatory Google Limited Use Compliance:</strong> Naijahomemade’s use and transfer to any other app of information received from Google APIs will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" style="color: #e6d5b8; text-decoration: underline;">Google API Services User Data Policy</a>, including the Limited Use requirements.
        </p>
      </div>
    </section>

    <section>
      <h2 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 36px; margin-bottom: 14px; font-size: 22px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 8px;">6. Disclosure of Information</h2>
      <p style="margin-bottom: 15px;">We may disclose your personal information only in the following limited circumstances:</p>
      <ul style="padding-left: 20px;">
        <li><strong style="color: #f2efe9;">Public Community Information:</strong> Your username, public display name, and avatar are visible when you post comments, like videos, or share creator content.</li>
        <li><strong style="color: #f2efe9;">Essential Service Providers:</strong> Trusted third parties who assist in operating the website, including secure database providers, Cloudflare CDN, and payment gateways. All service providers are contractually bound to confidentiality and data protection.</li>
        <li><strong style="color: #f2efe9;">Legal Authorities:</strong> When required by lawful court order, subpoena, or to protect the vital interests, safety, and legal rights of our users and the public.</li>
      </ul>
    </section>

    <section>
      <h2 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 36px; margin-bottom: 14px; font-size: 22px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 8px;">7. Biometric Information</h2>
      <p style="margin-bottom: 15px;">
        We utilize third-party facial recognition technology solely for verified creator identity and 18+ age verification. 
        This creates a mathematical representation of facial features to match a creator's selfie with their government-issued ID. 
        We do not store raw biometric data on our servers; it is processed securely by certified third-party verification partners and deleted per statutory retention guidelines.
      </p>
    </section>

    <section>
      <h2 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 36px; margin-bottom: 14px; font-size: 22px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 8px;">8. Data Retention & Account Deletion (Right to Erasure)</h2>
      <p style="margin-bottom: 15px;">
        We retain your personal data and Google OAuth information only for as long as your account remains active or as necessary to provide you with services.
      </p>
      <div style="background: #111114; padding: 16px 20px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.068); border-left: 2px solid rgba(230,213,184,0.58); margin: 20px 0;">
        <p style="margin: 0 0 10px 0; color: #f2efe9; font-weight: 700;">How to Request Immediate Data Deletion:</p>
        <p style="margin: 0 0 8px 0;">
          You have the absolute right to delete your account, personal data, and revoke Google authentication credentials at any time:
        </p>
        <ul style="padding-left: 20px; margin: 0 0 10px 0;">
          <li><strong style="color: #f2efe9;">In-App Deletion:</strong> Navigate to <strong style="color: #f2efe9;">Settings</strong> ➡️ <strong style="color: #f2efe9;">Account</strong> ➡️ <strong style="color: #f2efe9;">Delete Account</strong>.</li>
          <li><strong style="color: #f2efe9;">Email Request:</strong> Send an email with the subject "Data Deletion Request" from your registered email address to <strong style="color: #f2efe9;">support@naijahomemade.com</strong> or <strong style="color: #f2efe9;">dpo@naijahomemade.com</strong>.</li>
          <li><strong style="color: #f2efe9;">Google Account Permissions:</strong> You can also instantly revoke Naijahomemade's access directly via your <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" style="color: #e6d5b8; text-decoration: underline;">Google Account Security Permissions</a>.</li>
        </ul>
        <p style="margin: 0; font-size: 13px; color: #8a877f;">
          Upon receiving an account deletion request, your profile, authentication tokens, uploaded media, and activity logs are permanently expunged from our live databases within <strong style="color: #f2efe9;">30 days</strong>.
        </p>
      </div>
    </section>

    <section>
      <h2 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 36px; margin-bottom: 14px; font-size: 22px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 8px;">9. Your Rights</h2>
      <p style="margin-bottom: 15px;">
        Depending on your jurisdiction (including GDPR in Europe, UK Data Protection Act, and CCPA/CPRA in California), you possess the following statutory rights regarding your personal data:
      </p>
      <ul style="padding-left: 20px; margin-top: 15px;">
        <li><strong style="color: #f2efe9;">Right of Access:</strong> Request a comprehensive copy of all personal and authentication data we hold about you.</li>
        <li><strong style="color: #f2efe9;">Right to Rectification:</strong> Request correction of inaccurate, outdated, or incomplete data.</li>
        <li><strong style="color: #f2efe9;">Right to Erasure:</strong> Request permanent deletion of your data and revocation of authentication credentials.</li>
        <li><strong style="color: #f2efe9;">Right to Restrict or Object:</strong> Restrict processing or object to data processing based on legitimate interests.</li>
        <li><strong style="color: #f2efe9;">Right to Data Portability:</strong> Receive your personal data in a structured, commonly used, machine-readable format.</li>
      </ul>
    </section>

    <section>
      <h2 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 36px; margin-bottom: 14px; font-size: 22px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 8px;">10. Contact Information</h2>
      <div style="background: #111114; padding: 16px 20px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.068); border-left: 2px solid rgba(230,213,184,0.58); margin: 20px 0;">
        <p style="margin: 0 0 10px 0; color: #f2efe9;"><strong>General Support:</strong> support@naijahomemade.com</p>
        <p style="margin: 0 0 10px 0; color: #f2efe9;"><strong>Data Protection Officer:</strong> dpo@naijahomemade.com</p>
        <p style="margin: 0;">
          <strong style="color: #f2efe9;">Address:</strong><br/>
          Naija Homemade LLC<br/>
          123 Legal Avenue<br/>
          Port Harcourt, Rivers State, Nigeria
        </p>
      </div>
    </section>

    <footer style="margin-top: 48px; padding: 20px 0; border-top: 1px solid rgba(255,255,255,0.068); text-align: center; font-size: 12.5px; color: #64615b;">
      <p>© 2026 Naijahomemade. All rights reserved.</p>
    </footer>
  </div>
  `;
}

function getTermsHtml() {
  return `
  <div style="line-height: 1.8; color: #d6d3cc; font-size: 15px; max-width: 840px; margin: 0 auto; padding: 40px 20px; font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif; background: #09090b;">
    <p style="font-size: 12.5px; color: #8a877f; margin-bottom: 18px;">Last Updated · February 2026</p>

    <section>
      <h2 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 32px; margin-bottom: 14px; font-size: 22px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 8px;">1. Acceptance of Terms</h2>
      <div style="margin-bottom: 15px;">
        <p>By accessing, using, or visiting this Website, any of its Content, functionalities, and services, you signify your agreement to these Terms of Service including policies and related guidelines and our Privacy Notice.</p>
        <p>You may terminate these Terms of Service at any time by deleting your account and refraining from further use of our services. These Terms apply to all users, including Content Partners, Models, and Verified Uploaders.</p>
      </div>

      <h3 style="color: #e6d5b8; margin-top: 22px; margin-bottom: 8px; font-size: 15.5px; font-weight: 600;">Ability to Accept Terms of Service</h3>
      <p style="margin-bottom: 15px;">
        You affirm that you are at least <strong style="color: #f2efe9;">18 years of age</strong> and the age of majority in your jurisdiction. If you are under 18, please do not use this Website. We reserve the right to use third-party age verification service providers to determine eligibility.
      </p>

      <h3 style="color: #e6d5b8; margin-top: 22px; margin-bottom: 8px; font-size: 15.5px; font-weight: 600;">Changes to the Terms</h3>
      <p style="margin-bottom: 15px;">
        We may amend these Terms from time to time. Continued use of the Website after changes come into effect constitutes agreement to the new terms.
      </p>
    </section>

    <section>
      <h2 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 36px; margin-bottom: 14px; font-size: 22px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 8px;">2. Content & Website Usage</h2>
      <p style="margin-bottom: 15px;">
        This Website allows for the general viewing of adult-oriented Content. It also allows for uploading by Content Partners, Verified Uploaders, and Models. Content is provided "AS IS" for your personal use only.
      </p>
      <ul style="padding-left: 20px; margin-bottom: 15px;">
        <li><strong style="color: #f2efe9;">Personal Use:</strong> This Website is for personal use and shall not be used for commercial endeavors except those specifically endorsed.</li>
        <li><strong style="color: #f2efe9;">Third-Party Links:</strong> We assume no responsibility for the content or practices of third-party sites linked from our platform.</li>
      </ul>
    </section>

    <section>
      <h2 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 36px; margin-bottom: 14px; font-size: 22px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 8px;">3. Rules for Uploaders & Content Partners</h2>
      <p style="margin-bottom: 15px;">
        To upload Content, you must be a Verified Uploader, Content Partner, or Model. You represent and warrant that all individuals in the Content are at least 18 years of age and have provided consent.
      </p>
    </section>

    <section>
      <h2 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 36px; margin-bottom: 14px; font-size: 22px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 8px;">4. Contact & Communication</h2>
      <p style="margin-bottom: 15px;">
        For general support, contact <strong style="color: #f2efe9;">support@naijahomemade.com</strong>. For DSA inquiries, contact <strong style="color: #f2efe9;">dsa@naijahomemade.com</strong>.
      </p>
    </section>

    <footer style="margin-top: 48px; padding: 20px 0; border-top: 1px solid rgba(255,255,255,0.068); text-align: center; font-size: 12.5px; color: #64615b;">
      <p>© 2026 Naijahomemade. All rights reserved.</p>
    </footer>
  </div>
  `;
}

function getAboutHtml() {
  return `
  <div style="line-height: 1.8; color: #d6d3cc; font-size: 15px; max-width: 840px; margin: 0 auto; padding: 40px 20px; font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif; background: #09090b;">
    <section>
      <h1 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 32px; margin-bottom: 15px; font-size: 30px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 12px;">About Naijahomemade</h1>
      <p style="margin-bottom: 15px;">
        Welcome to <strong style="color: #f2efe9;">Naijahomemade</strong>, where passion meets privilege, and fandom reaches new heights! We're not just a platform; we're your exclusive gateway to an immersive world of entertainment and connection.
      </p>
      <p style="margin-bottom: 15px;">
        Our Naijahomemade experience is designed for those who crave more than just the ordinary. From exclusive videos to intimate moments with your favorite creators, we ensure you're an integral part of the magic.
      </p>
    </section>

    <section style="background: #111114; padding: 18px 22px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.068); border-left: 2px solid rgba(230,213,184,0.58); margin: 20px 0;">
      <h2 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 0; margin-bottom: 10px; font-size: 22px;">Who Are We?</h2>
      <p style="margin-bottom: 0;">
        Founded on the belief in the transformative power of creativity, <strong style="color: #f2efe9;">Naijahomemade</strong> was born from a desire to address the unique challenges faced by African content creators in the digital landscape.
      </p>
    </section>

    <section>
      <h2 style="font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; color: #f2efe9; margin-top: 36px; margin-bottom: 14px; font-size: 22px; border-bottom: 1px solid rgba(255,255,255,0.068); padding-bottom: 8px;">Our Mission</h2>
      <p style="margin-bottom: 15px;">
        To empower the next generation of African creators by providing a global platform for monetization and fan engagement, enabling them to achieve financial freedom and artistic fulfillment.
      </p>
    </section>

    <footer style="margin-top: 48px; padding: 20px 0; border-top: 1px solid rgba(255,255,255,0.068); text-align: center; font-size: 12.5px; color: #64615b;">
      <p>© 2026 Naijahomemade. All rights reserved.</p>
    </footer>
  </div>
  `;
}

export {
  getPrivacyHtml,
  getTermsHtml,
  getAboutHtml
};
