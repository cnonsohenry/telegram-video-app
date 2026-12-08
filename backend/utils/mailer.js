import { Resend } from "resend";
import { render } from "@react-email/render";
import nodemailer from "nodemailer";
import "dotenv/config";

const DEFAULT_RESEND_FROM = "Naijahomemade <noreply@notify.naijahomemade.com>";
const DEFAULT_CLOUDFLARE_FROM = "Naijahomemade <noreply@m.naijahomemade.com>";
const DEFAULT_REPLY_TO = "Naijahomemade Support <support@naijahomemade.com>";
const DEFAULT_PROVIDER_ORDER = ["resend", "cloudflare", "brevo", "mailjet", "smtp"];
const DEFAULT_COOLDOWN_MS = 15 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12000;

const providerCooldowns = new Map();
let cachedResendKey = "";
let cachedResendClient = null;
let cachedSmtpSignature = "";
let cachedSmtpTransporter = null;

const parseAddress = (raw, fallbackName = "Naijahomemade") => {
  const value = String(raw || "").trim();
  const angleMatch = value.match(/^"?([^"<]+?)"?\s*<([^>]+)>$/);
  if (angleMatch) {
    return { name: angleMatch[1].trim() || fallbackName, email: angleMatch[2].trim() };
  }
  return { name: fallbackName, email: value };
};

const stripHtmlToText = (html = "") =>
  String(html)
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const normalizeRecipients = (to) => {
  if (Array.isArray(to)) {
    return to.map((item) => String(item || "").trim()).filter(Boolean);
  }
  const single = String(to || "").trim();
  return single ? [single] : [];
};

const buildEmailHeaders = (customHeaders = {}) => ({
  "X-Entity-Ref-ID": `nh-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`,
  "X-Auto-Response-Suppress": "OOF, AutoReply",
  ...(customHeaders && typeof customHeaders === "object" ? customHeaders : {})
});

const filterCustomXHeaders = (headers = {}) => {
  const filtered = {};
  for (const [key, val] of Object.entries(headers || {})) {
    if (key.toLowerCase().startsWith("x-") && val != null) {
      filtered[key] = String(val);
    }
  }
  return filtered;
};

const createProviderError = (message, { quotaExhausted = false, status = null } = {}) => {
  const err = new Error(message);
  err.quotaExhausted = Boolean(quotaExhausted);
  err.status = status;
  return err;
};

const isQuotaOrPlanMessage = (text = "") =>
  /quota|daily|rate.?limit|too many requests|exceeded|limit reached|recipient_plan_restricted|10208|5\.4\.5/i.test(
    String(text)
  );

const getProviderOrder = () => {
  const raw = String(process.env.EMAIL_PROVIDER_ORDER || "").trim();
  if (!raw) return DEFAULT_PROVIDER_ORDER;
  const parsed = raw
    .split(",")
    .map((p) => p.trim().toLowerCase())
    .filter((p) => DEFAULT_PROVIDER_ORDER.includes(p));
  return parsed.length > 0 ? parsed : DEFAULT_PROVIDER_ORDER;
};

const getCooldownMs = () => {
  const parsed = Number(process.env.EMAIL_FAILOVER_COOLDOWN_MS);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_COOLDOWN_MS;
};

const getResendClient = () => {
  const apiKey = String(process.env.RESEND_API_KEY || "").trim();
  if (!apiKey) return null;
  if (!cachedResendClient || cachedResendKey !== apiKey) {
    cachedResendClient = new Resend(apiKey);
    cachedResendKey = apiKey;
  }
  return cachedResendClient;
};

const getSmtpConfig = () => {
  const host = String(process.env.SMTP_HOST || "").trim();
  const user = String(process.env.SMTP_USER || "").trim();
  const pass = String(process.env.SMTP_PASS || "").trim();
  if (host && user && pass) {
    const port = Number(process.env.SMTP_PORT || 587);
    const secure = process.env.SMTP_SECURE === "true" || port === 465;
    return {
      mode: "custom",
      host,
      port,
      secure,
      user,
      pass,
      from:
        process.env.SMTP_FROM_ADDRESS ||
        process.env.EMAIL_FROM_ADDRESS ||
        DEFAULT_RESEND_FROM
    };
  }

  const gmailUser = String(process.env.GMAIL_USER || "").trim();
  const gmailPass = String(process.env.GMAIL_APP_PASSWORD || "").trim();
  if (gmailUser && gmailPass) {
    return {
      mode: "gmail",
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      user: gmailUser,
      pass: gmailPass,
      // Consumer Gmail cannot DKIM-sign custom domains; default From to the Gmail mailbox for DMARC alignment.
      from: process.env.GMAIL_FROM_ADDRESS || `Naijahomemade <${gmailUser}>`
    };
  }

  return null;
};

const getSmtpTransporter = (cfg) => {
  const signature = `${cfg.host}:${cfg.port}:${cfg.secure}:${cfg.user}:${cfg.pass}`;
  if (!cachedSmtpTransporter || cachedSmtpSignature !== signature) {
    cachedSmtpTransporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: { user: cfg.user, pass: cfg.pass },
      connectionTimeout: REQUEST_TIMEOUT_MS,
      greetingTimeout: REQUEST_TIMEOUT_MS,
      socketTimeout: REQUEST_TIMEOUT_MS
    });
    cachedSmtpSignature = signature;
  }
  return cachedSmtpTransporter;
};

const sendViaResend = async (msg) => {
  const client = getResendClient();
  if (!client) throw createProviderError("RESEND_API_KEY not configured");

  const from =
    msg.options?.from ||
    process.env.RESEND_FROM_ADDRESS ||
    process.env.EMAIL_FROM_ADDRESS ||
    DEFAULT_RESEND_FROM;

  const extraOptions = { ...(msg.options || {}) };
  delete extraOptions.from;
  delete extraOptions.headers;
  delete extraOptions.reply_to;

  const { data, error } = await client.emails.send({
    from,
    to: msg.to,
    reply_to: msg.options?.reply_to || msg.replyTo,
    subject: msg.subject,
    html: msg.html,
    text: msg.text,
    headers: msg.headers,
    ...extraOptions
  });

  if (error) {
    const status = error.statusCode ?? null;
    throw createProviderError(error.message || "Resend delivery failed", {
      status,
      quotaExhausted: status === 429 || isQuotaOrPlanMessage(error.message)
    });
  }

  return { messageId: data?.id || "resend-sent" };
};

const sendViaCloudflare = async (msg) => {
  const token = String(
    process.env.CLOUDFLARE_EMAIL_API_TOKEN || process.env.CLOUDFLARE_EMAIL_TOKEN || ""
  ).trim();
  const accountId = String(process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
  if (!token || !accountId) {
    throw createProviderError("Cloudflare Email Sending credentials not configured");
  }

  const fromParsed = parseAddress(
    process.env.CLOUDFLARE_EMAIL_FROM || DEFAULT_CLOUDFLARE_FROM
  );
  const replyParsed = parseAddress(msg.options?.reply_to || msg.replyTo);
  const xHeaders = filterCustomXHeaders(msg.headers);

  const payload = {
    from: { address: fromParsed.email, name: fromParsed.name },
    to: msg.to.length === 1 ? msg.to[0] : msg.to,
    reply_to: replyParsed.email,
    subject: msg.subject,
    html: msg.html,
    text: msg.text,
    ...(Object.keys(xHeaders).length > 0 ? { headers: xHeaders } : {})
  };

  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/email/sending/send`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    }
  );

  const body = await res.json().catch(() => ({}));
  if (!res.ok || body?.success === false) {
    const firstErr = body?.errors?.[0];
    const code = firstErr?.code;
    const detail = firstErr?.message || `HTTP ${res.status}`;
    const quotaExhausted =
      res.status === 429 || code === 10208 || isQuotaOrPlanMessage(detail);
    throw createProviderError(`Cloudflare Email error (${code || res.status}): ${detail}`, {
      status: res.status,
      quotaExhausted
    });
  }

  const messageId =
    body?.result?.id ||
    body?.result?.message_id ||
    body?.result?.messageId ||
    "cloudflare-sent";
  return { messageId };
};

const sendViaBrevo = async (msg) => {
  const apiKey = String(process.env.BREVO_API_KEY || "").trim();
  if (!apiKey) throw createProviderError("BREVO_API_KEY not configured");

  const fromParsed = parseAddress(
    msg.options?.from ||
      process.env.BREVO_FROM_ADDRESS ||
      process.env.EMAIL_FROM_ADDRESS ||
      DEFAULT_RESEND_FROM
  );
  const replyParsed = parseAddress(msg.options?.reply_to || msg.replyTo);

  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "application/json"
    },
    body: JSON.stringify({
      sender: { name: fromParsed.name, email: fromParsed.email },
      to: msg.to.map((email) => ({ email })),
      replyTo: { name: replyParsed.name, email: replyParsed.email },
      subject: msg.subject,
      htmlContent: msg.html,
      textContent: msg.text,
      headers: msg.headers
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = body?.message || body?.code || `HTTP ${res.status}`;
    throw createProviderError(`Brevo error (${res.status}): ${detail}`, {
      status: res.status,
      quotaExhausted: res.status === 429 || isQuotaOrPlanMessage(detail)
    });
  }

  return { messageId: body?.messageId || body?.messageIds?.[0] || "brevo-sent" };
};

const sendViaMailjet = async (msg) => {
  const apiKey = String(process.env.MAILJET_API_KEY || "").trim();
  const apiSecret = String(process.env.MAILJET_API_SECRET || "").trim();
  if (!apiKey || !apiSecret) {
    throw createProviderError("Mailjet credentials not configured");
  }

  const fromParsed = parseAddress(
    msg.options?.from ||
      process.env.MAILJET_FROM_ADDRESS ||
      process.env.EMAIL_FROM_ADDRESS ||
      DEFAULT_RESEND_FROM
  );
  const replyParsed = parseAddress(msg.options?.reply_to || msg.replyTo);
  const authHeader = Buffer.from(`${apiKey}:${apiSecret}`).toString("base64");

  const res = await fetch("https://api.mailjet.com/v3.1/send", {
    method: "POST",
    headers: {
      Authorization: `Basic ${authHeader}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      Messages: [
        {
          From: { Email: fromParsed.email, Name: fromParsed.name },
          To: msg.to.map((Email) => ({ Email })),
          ReplyTo: { Email: replyParsed.email, Name: replyParsed.name },
          Subject: msg.subject,
          TextPart: msg.text,
          HTMLPart: msg.html,
          Headers: msg.headers
        }
      ]
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });

  const body = await res.json().catch(() => ({}));
  const firstMsg = body?.Messages?.[0];
  if (!res.ok || (firstMsg && firstMsg.Status !== "success")) {
    const errObj = firstMsg?.Errors?.[0];
    const detail = errObj?.ErrorMessage || body?.ErrorMessage || `HTTP ${res.status}`;
    throw createProviderError(`Mailjet error (${res.status}): ${detail}`, {
      status: res.status,
      quotaExhausted: res.status === 429 || isQuotaOrPlanMessage(detail)
    });
  }

  const recipientInfo = firstMsg?.To?.[0];
  return {
    messageId: String(recipientInfo?.MessageID || recipientInfo?.MessageUUID || "mailjet-sent")
  };
};

const sendViaSmtp = async (msg) => {
  const cfg = getSmtpConfig();
  if (!cfg) throw createProviderError("SMTP/Gmail credentials not configured");

  const transporter = getSmtpTransporter(cfg);
  const from = cfg.mode === "gmail" ? cfg.from : msg.options?.from || cfg.from;

  try {
    const info = await transporter.sendMail({
      from,
      to: msg.to.join(", "),
      replyTo: msg.options?.reply_to || msg.replyTo,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
      headers: msg.headers
    });
    return { messageId: info?.messageId || "smtp-sent" };
  } catch (err) {
    const detail = err?.response || err?.message || "SMTP delivery failed";
    const quotaExhausted =
      err?.responseCode === 550 ||
      err?.responseCode === 454 ||
      isQuotaOrPlanMessage(detail);
    throw createProviderError(`SMTP (${cfg.mode}) error: ${detail}`, {
      status: err?.responseCode || null,
      quotaExhausted
    });
  }
};

const PROVIDER_REGISTRY = {
  resend: {
    isConfigured: () => Boolean(String(process.env.RESEND_API_KEY || "").trim()),
    send: sendViaResend
  },
  cloudflare: {
    isConfigured: () =>
      Boolean(
        String(
          process.env.CLOUDFLARE_EMAIL_API_TOKEN || process.env.CLOUDFLARE_EMAIL_TOKEN || ""
        ).trim() && String(process.env.CLOUDFLARE_ACCOUNT_ID || "").trim()
      ),
    send: sendViaCloudflare
  },
  brevo: {
    isConfigured: () => Boolean(String(process.env.BREVO_API_KEY || "").trim()),
    send: sendViaBrevo
  },
  mailjet: {
    isConfigured: () =>
      Boolean(
        String(process.env.MAILJET_API_KEY || "").trim() &&
          String(process.env.MAILJET_API_SECRET || "").trim()
      ),
    send: sendViaMailjet
  },
  smtp: {
    isConfigured: () => Boolean(getSmtpConfig()),
    send: sendViaSmtp
  }
};

const getActiveProviders = () => {
  const now = Date.now();
  const configured = getProviderOrder().filter((name) => PROVIDER_REGISTRY[name]?.isConfigured());
  const ready = [];
  const cooledDown = [];

  for (const name of configured) {
    const until = providerCooldowns.get(name) || 0;
    if (until > now) {
      cooledDown.push(name);
    } else {
      if (until) providerCooldowns.delete(name);
      ready.push(name);
    }
  }

  // If every configured provider is in cooldown, probe them in priority order anyway rather than hard-failing.
  return ready.length > 0 ? ready : cooledDown;
};

/**
 * Returns true when at least one outbound email provider has valid credentials configured.
 */
export const isMailerConfigured = () =>
  getProviderOrder().some((name) => PROVIDER_REGISTRY[name]?.isConfigured());

/**
 * Returns non-secret status of configured email providers and active failover cooldowns.
 */
export const getMailerStatus = () => {
  const now = Date.now();
  return getProviderOrder().map((name) => {
    const cooldownUntil = providerCooldowns.get(name) || 0;
    return {
      provider: name,
      configured: Boolean(PROVIDER_REGISTRY[name]?.isConfigured()),
      inCooldown: cooldownUntil > now,
      cooldownRemainingMs: cooldownUntil > now ? cooldownUntil - now : 0
    };
  });
};

/**
 * Clears in-memory quota/failover cooldown timers across all email providers.
 */
export const clearMailerCooldowns = () => {
  providerCooldowns.clear();
};

const dispatchEmail = async ({ to, subject, html, text, options = {} }) => {
  const recipients = normalizeRecipients(to);
  if (recipients.length === 0) {
    return { success: false, error: "Recipient email address is required" };
  }

  const providers = getActiveProviders();
  if (providers.length === 0) {
    const msg = "No outbound email providers configured";
    console.error(`❌ Email Failed (${recipients.join(", ")}): ${msg}`);
    return { success: false, error: msg };
  }

  const normalizedMsg = {
    to: recipients,
    subject,
    html,
    text,
    replyTo: process.env.EMAIL_REPLY_TO_ADDRESS || DEFAULT_REPLY_TO,
    headers: buildEmailHeaders(options.headers),
    options
  };

  const failures = [];
  const cooldownMs = getCooldownMs();

  for (let i = 0; i < providers.length; i++) {
    const name = providers[i];
    try {
      const result = await PROVIDER_REGISTRY[name].send(normalizedMsg);
      providerCooldowns.delete(name);
      console.log(
        `✉️ Email sent to ${recipients.join(", ")} via ${name} [ID: ${result.messageId}]`
      );
      return { success: true, messageId: result.messageId, provider: name };
    } catch (err) {
      const errMsg = err?.message || "Unknown provider error";
      failures.push(`${name}: ${errMsg}`);

      // Skip exhausted/plan-restricted providers for cooldownMs so subsequent sends fail over immediately.
      if (err?.quotaExhausted && cooldownMs > 0) {
        providerCooldowns.set(name, Date.now() + cooldownMs);
      }

      const nextName = providers[i + 1];
      if (nextName) {
        console.warn(`⚠️ [${name}] failed (${errMsg}); failing over to ${nextName}...`);
      }
    }
  }

  const combinedError = failures.join(" | ");
  console.error(`❌ All email providers failed for ${recipients.join(", ")}: ${combinedError}`);
  return { success: false, error: combinedError };
};

/**
 * Renders a React Email component into multipart HTML + plain text and delivers it with failover.
 */
export const sendReactEmail = async (to, subject, ReactComponent, options = {}) => {
  try {
    const htmlContent = await render(ReactComponent);
    const textContent = await render(ReactComponent, { plainText: true });
    return await dispatchEmail({
      to,
      subject,
      html: htmlContent,
      text: textContent,
      options
    });
  } catch (err) {
    console.error(`❌ React Email Render Failed:`, err.message);
    return { success: false, error: err.message };
  }
};

/**
 * Sends a pre-rendered HTML email with plain-text fallback through the multi-provider failover pipeline.
 */
export const sendHtmlEmail = async (to, subject, htmlContent, plainTextContent = "", options = {}) => {
  const textFallback = plainTextContent || stripHtmlToText(htmlContent);
  return await dispatchEmail({
    to,
    subject,
    html: htmlContent,
    text: textFallback,
    options
  });
};
