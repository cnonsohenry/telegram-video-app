/* ============================================================================
   Naijahomemade Master HTML Email Template Builder
   Calm Obsidian 3-Tier Dark Theme with transactional Yahoo/Gmail-safe markup:
   obsidian canvas (#09090b), quiet card surface (#111215), elevated plaques
   (#18181b), clean sans-serif hierarchy, crisp ivory/light controls (#e4e4e7),
   and calm teal accents (#2dd4bf).
============================================================================ */

const BRAND_LOGO_URL = "https://naijahomemade.com/logo-120.png";
const SITE_URL = "https://naijahomemade.com";
const SUPPORT_EMAIL = "support@naijahomemade.com";

const FONT_SANS = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const FONT_MONO = "'SF Mono', ui-monospace, Menlo, Monaco, Consolas, 'Liberation Mono', monospace";

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Universal wrapper for HTML emails matching the Dark Gallery & Cinema Atelier theme.
 */
export function buildEmailHtml({
  title = "Notification from Naijahomemade",
  previewText = "",
  recipientName = "",
  kicker = "",
  heading = "",
  headingHtml = "",
  contentHtml = "",
  code = null,
  codeSubtext = "Expires in 15 minutes · Do not share this code",
  ctaText = null,
  ctaUrl = null,
  footerReason = "You received this transactional message regarding your account on Naijahomemade."
}) {
  const currentYear = new Date().getFullYear();
  const safeTitle = escapeHtml(title);
  const safePreview = escapeHtml(previewText);
  const safeRecipient = escapeHtml(recipientName);
  const safeKicker = escapeHtml(kicker);
  const resolvedHeading = headingHtml || (heading ? escapeHtml(heading) : "");
  const safeCode = code ? escapeHtml(code) : null;
  const safeCodeSubtext = escapeHtml(codeSubtext);
  const safeCtaText = ctaText ? escapeHtml(ctaText) : null;
  const safeFooterReason = escapeHtml(footerReason);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>${safeTitle}</title>
  ${safePreview ? `<div style="display: none; max-height: 0px; overflow: hidden; opacity: 0; mso-hide: all;">${safePreview}</div>` : ""}
  <style type="text/css">
    :root { color-scheme: dark; supported-color-schemes: dark; }
    @media only screen and (max-width: 600px) {
      .nhm-email-outer { padding: 14px 10px 28px 10px !important; }
      .nhm-email-card-cell { padding: 24px 18px !important; }
      .nhm-email-heading { font-size: 22px !important; }
      .nhm-email-code { font-size: 30px !important; letter-spacing: 8px !important; padding-left: 8px !important; }
    }
  </style>
  <!--[if mso]>
  <style type="text/css">
    body, table, td { font-family: Arial, Helvetica, sans-serif !important; }
  </style>
  <![endif]-->
</head>
<body style="margin: 0; padding: 0; background-color: #09090b; -webkit-font-smoothing: antialiased; font-family: ${FONT_SANS}; color: #d4d4d8;">
  <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #09090b; width: 100%; margin: 0; padding: 0;">
    <tr>
      <td align="center" class="nhm-email-outer" style="padding: 28px 14px 42px 14px;">
        <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="max-width: 556px; width: 100%; margin: 0 auto; text-align: left; background-color: #111215; border: 1px solid #202229; border-radius: 18px; border-collapse: separate; border-spacing: 0;">
          <tr>
            <td class="nhm-email-card-cell" style="padding: 32px 28px; vertical-align: top;">
              <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0">

                <!-- BRAND HEADER LOCKUP -->
                <tr>
                  <td style="padding: 0 0 20px 0; border-bottom: 1px solid #1c1e24;">
                    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                      <tr>
                        <td style="vertical-align: middle;">
                          <table role="presentation" border="0" cellpadding="0" cellspacing="0">
                            <tr>
                              <td style="vertical-align: middle; padding-right: 10px;">
                                <img src="${BRAND_LOGO_URL}" width="34" height="34" alt="" style="display: block; width: 34px; height: 34px; border-radius: 10px; border: 1px solid #202229; background-color: #09090b;" />
                              </td>
                              <td style="vertical-align: middle;">
                                <a href="${SITE_URL}" target="_blank" style="text-decoration: none; line-height: 1; display: inline-block;">
                                  <span style="font-family: ${FONT_SANS}; font-size: 18px; font-weight: 700; letter-spacing: -0.03em; color: #f4f4f5;">Naija</span><span style="font-family: ${FONT_SANS}; font-size: 18px; font-weight: 500; letter-spacing: -0.02em; color: #a1a1aa; margin-left: 1px;">homemade</span>
                                </a>
                              </td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>

                <!-- MAIN CONTENT -->
                <tr>
                  <td style="padding: 28px 0 26px 0;">
                    ${safeKicker ? `<p style="margin: 0 0 10px 0; font-family: ${FONT_MONO}; font-size: 10px; font-weight: 600; letter-spacing: 0.18em; text-transform: uppercase; color: #2dd4bf; line-height: 1.2;">${safeKicker}</p>` : ""}
                    ${resolvedHeading ? `<h1 class="nhm-email-heading" style="margin: 0 0 16px 0; font-family: ${FONT_SANS}; font-size: 23px; font-weight: 700; color: #f4f4f5; letter-spacing: -0.025em; line-height: 1.26;">${resolvedHeading}</h1>` : ""}
                    ${safeRecipient ? `<p style="margin: 0 0 14px 0; font-family: ${FONT_SANS}; font-size: 14.5px; line-height: 23px; color: #d4d4d8;">Hi <strong style="color: #f4f4f5; font-weight: 600;">${safeRecipient}</strong>,</p>` : ""}

                    <div style="font-family: ${FONT_SANS}; font-size: 14.5px; line-height: 23px; color: #d4d4d8;">
                      ${contentHtml}
                    </div>

                    ${safeCode ? `
                    <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 22px 0 18px 0;">
                      <tr>
                        <td align="center" style="background-color: #18181b; border: 1px solid #163834; border-radius: 14px; padding: 24px 18px;">
                          <p style="margin: 0 0 12px 0; font-family: ${FONT_MONO}; font-size: 10px; font-weight: 600; letter-spacing: 0.18em; text-transform: uppercase; color: #2dd4bf; line-height: 1;">ONE-TIME CODE</p>
                          <div class="nhm-email-code" style="font-family: ${FONT_MONO}; font-size: 34px; font-weight: 700; letter-spacing: 10px; padding-left: 10px; color: #f4f4f5; line-height: 1.1;">
                            ${safeCode}
                          </div>
                          ${safeCodeSubtext ? `<p style="margin: 14px 0 0 0; font-family: ${FONT_SANS}; font-size: 12px; font-weight: 500; color: #a1a1aa; line-height: 1.4;">${safeCodeSubtext}</p>` : ""}
                        </td>
                      </tr>
                    </table>
                    ` : ""}

                    ${safeCtaText && ctaUrl ? `
                    <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 24px 0 0 0;">
                      <tr>
                        <td align="left">
                          <a href="${escapeHtml(ctaUrl)}" target="_blank" style="display: inline-block; background-color: #e4e4e7; color: #09090b; font-family: ${FONT_SANS}; font-size: 13.5px; font-weight: 700; text-decoration: none; padding: 12px 26px; border-radius: 9999px; letter-spacing: 0.005em; text-align: center;">
                            ${safeCtaText}
                          </a>
                        </td>
                      </tr>
                    </table>
                    ` : ""}
                  </td>
                </tr>

                <!-- QUIET TRANSACTIONAL FOOTER -->
                <tr>
                  <td style="padding: 20px 0 0 0; border-top: 1px solid #1c1e24;">
                    <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0">
                      <tr>
                        <td style="padding-bottom: 10px; line-height: 22px;">
                          <a href="${SITE_URL}/terms" style="color: #a1a1aa; font-size: 11.5px; text-decoration: none; font-weight: 500;">Terms</a>
                          <span style="color: #52525b; font-size: 12px; padding: 0 4px;"> · </span>
                          <a href="${SITE_URL}/privacy" style="color: #a1a1aa; font-size: 11.5px; text-decoration: none; font-weight: 500;">Privacy</a>
                          <span style="color: #52525b; font-size: 12px; padding: 0 4px;"> · </span>
                          <a href="mailto:${SUPPORT_EMAIL}" style="color: #a1a1aa; font-size: 11.5px; text-decoration: none; font-weight: 500;">${SUPPORT_EMAIL}</a>
                        </td>
                      </tr>
                      <tr>
                        <td style="font-size: 11.5px; line-height: 18px; color: #71717a; padding-bottom: 8px;">
                          ${safeFooterReason}
                        </td>
                      </tr>
                      <tr>
                        <td style="font-family: ${FONT_MONO}; font-size: 10.5px; letter-spacing: 0.04em; color: #52525b; line-height: 1.4;">
                          © ${currentYear} Naijahomemade. All rights reserved.
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>

              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Generates the 6-digit OTP verification email in the Dark Gallery Atelier style.
 */
export function buildVerificationOtpEmail({ recipientName = "Member", code, expiresMinutes = 15 }) {
  return buildEmailHtml({
    title: `Your Naijahomemade verification code: ${code}`,
    previewText: `${code} is your Naijahomemade verification code`,
    recipientName,
    kicker: "VERIFICATION CODE",
    heading: "Confirm your email address",
    contentHtml: `<p style="margin: 0 0 14px 0;">Use the 6-digit verification code below to confirm this email address for your Naijahomemade account:</p>`,
    code,
    codeSubtext: `Expires in ${expiresMinutes} minutes · Do not share this code`,
    footerReason: "You received this automated email because a verification code was requested for your account."
  });
}

/**
 * Generates the welcome email for new accounts in the Calm Obsidian style.
 */
export function buildWelcomeEmail({ username = "Member", exploreUrl = "https://naijahomemade.com" }) {
  const safeUsername = escapeHtml(username);
  return buildEmailHtml({
    title: `Your Naijahomemade account is ready, ${username}`,
    previewText: `Your @${username} account on Naijahomemade is active and ready.`,
    kicker: "ACCOUNT CONFIRMATION",
    headingHtml: `Welcome, <span style="color: #2dd4bf;">${safeUsername}</span>.`,
    contentHtml: `
      <p style="margin: 0 0 20px 0;">Your account <strong style="color: #f4f4f5; font-weight: 600;">@${safeUsername}</strong> has been created and is ready to use.</p>
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="width: 100%; margin: 0 0 4px 0;">
        <tr>
          <td style="padding: 13px 0; border-top: 1px solid #1c1e24; border-bottom: 1px solid #1c1e24;">
            <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
              <tr>
                <td width="30" style="vertical-align: top; padding-top: 2px; font-family: ${FONT_MONO}; font-size: 10.5px; font-weight: 600; letter-spacing: 0.1em; color: #2dd4bf;">01</td>
                <td style="vertical-align: top;">
                  <div style="font-size: 13.5px; font-weight: 600; color: #f4f4f5; margin: 0 0 3px 0; line-height: 1.3;">Personalize Your Profile</div>
                  <div style="font-size: 13px; color: #a1a1aa; margin: 0; line-height: 1.45;">Set your profile photo, bio, and feed preferences anytime in settings.</div>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="padding: 13px 0; border-bottom: 1px solid #1c1e24;">
            <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
              <tr>
                <td width="30" style="vertical-align: top; padding-top: 2px; font-family: ${FONT_MONO}; font-size: 10.5px; font-weight: 600; letter-spacing: 0.1em; color: #2dd4bf;">02</td>
                <td style="vertical-align: top;">
                  <div style="font-size: 13.5px; font-weight: 600; color: #f4f4f5; margin: 0 0 3px 0; line-height: 1.3;">Follow &amp; Save Creators</div>
                  <div style="font-size: 13px; color: #a1a1aa; margin: 0; line-height: 1.45;">Bookmark favorite posts and keep up with creators you follow.</div>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="padding: 13px 0; border-bottom: 1px solid #1c1e24;">
            <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
              <tr>
                <td width="30" style="vertical-align: top; padding-top: 2px; font-family: ${FONT_MONO}; font-size: 10.5px; font-weight: 600; letter-spacing: 0.1em; color: #2dd4bf;">03</td>
                <td style="vertical-align: top;">
                  <div style="font-size: 13.5px; font-weight: 600; color: #f4f4f5; margin: 0 0 3px 0; line-height: 1.3;">Verify Your Email Address</div>
                  <div style="font-size: 13px; color: #a1a1aa; margin: 0; line-height: 1.45;">Confirm your email once in settings to enable comments, saves, and downloads.</div>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    `,
    ctaText: "Open Your Account",
    ctaUrl: exploreUrl,
    footerReason: "You received this automated confirmation because a new account was registered with this email address."
  });
}

/**
 * Generates a calm support/feedback reply email in the unified Calm Obsidian style.
 */
export function buildSupportReplyEmail({
  recipientName = "",
  categoryLabel = "Support",
  replyMessage = "",
  originalMessage = "",
  appUrl = SITE_URL
}) {
  const safeReply = escapeHtml(String(replyMessage || "")).replace(/\r?\n/g, "<br/>");
  const safeOriginal = escapeHtml(String(originalMessage || "")).replace(/\r?\n/g, "<br/>");
  const safeCategory = String(categoryLabel || "Support").trim();

  const contentHtml = `
    <p style="margin: 0 0 18px 0; color: #e4e4e7; line-height: 1.6;">${safeReply}</p>
    ${safeOriginal ? `
    <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 18px 0 4px 0;">
      <tr>
        <td style="background-color: #18181b; border: 1px solid #202229; border-radius: 14px; padding: 14px 16px;">
          <p style="margin: 0 0 6px 0; font-family: ${FONT_MONO}; font-size: 9.5px; font-weight: 600; letter-spacing: 0.16em; text-transform: uppercase; color: #71717a; line-height: 1.2;">YOUR ORIGINAL NOTE</p>
          <p style="margin: 0; font-family: ${FONT_SANS}; font-size: 13px; line-height: 1.5; color: #a1a1aa;">${safeOriginal}</p>
        </td>
      </tr>
    </table>
    ` : ""}
  `;

  return buildEmailHtml({
    title: `Update on your ${safeCategory.toLowerCase()} report`,
    previewText: String(replyMessage || "We have an update on your feedback.").slice(0, 120),
    recipientName,
    kicker: "SUPPORT UPDATE",
    heading: "Update on your feedback",
    contentHtml,
    ctaText: "Return to Naijahomemade",
    ctaUrl: appUrl || SITE_URL,
    footerReason: "You received this reply because you submitted feedback or a support report on Naijahomemade."
  });
}
