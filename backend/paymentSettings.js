import pool from "./db.js";

let cachedSettings = null;
let cachedAt = 0;
const CACHE_TTL_MS = 30000;

export async function ensurePaymentSettingsTable(db = pool) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS payment_settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMP DEFAULT NOW()
    );
  `);
}

function defaultBankSettings() {
  const envAccount = String(process.env.BANK_ACCOUNT_NUMBER || "").trim();
  return {
    enabled: Boolean(envAccount),
    bank_name: String(process.env.BANK_NAME || "").trim(),
    account_number: envAccount,
    account_name: String(process.env.BANK_ACCOUNT_NAME || "").trim(),
    ngn_per_usd: Math.max(500, Number(process.env.NGN_PER_USD || 1200) || 1200),
    instructions: String(process.env.BANK_INSTRUCTIONS || "Transfer the exact Naira amount and enter the sender name on your bank account for instant verification.").trim(),
  };
}

export async function getBankTransferSettings(db = pool, { bypassCache = false } = {}) {
  const now = Date.now();
  if (!bypassCache && cachedSettings && now - cachedAt < CACHE_TTL_MS) {
    return cachedSettings;
  }
  const fallback = defaultBankSettings();
  try {
    await ensurePaymentSettingsTable(db);
    const res = await db.query(
      `SELECT value, updated_at FROM payment_settings WHERE key = 'bank_transfer' LIMIT 1`
    );
    if (res.rows.length > 0 && res.rows[0].value && typeof res.rows[0].value === "object") {
      const v = res.rows[0].value;
      const acctNum = String(v.account_number || "").trim();
      const merged = {
        enabled: Boolean(v.enabled) && Boolean(acctNum),
        bank_name: String(v.bank_name || "").trim(),
        account_number: acctNum,
        account_name: String(v.account_name || "").trim(),
        ngn_per_usd: Math.max(500, Number(v.ngn_per_usd || fallback.ngn_per_usd) || 1200),
        instructions: String(v.instructions || fallback.instructions).trim(),
        updated_at: res.rows[0].updated_at || null,
      };
      cachedSettings = merged;
      cachedAt = now;
      return merged;
    }
  } catch (err) {
    console.warn("[PAYMENT SETTINGS READ WARN]", err.message);
  }
  cachedSettings = fallback;
  cachedAt = now;
  return fallback;
}

export async function saveBankTransferSettings(db = pool, input = {}) {
  await ensurePaymentSettingsTable(db);
  const current = await getBankTransferSettings(db, { bypassCache: true });
  const bankName = String(input.bank_name ?? current.bank_name ?? "").trim().slice(0, 120);
  const accountNumber = String(input.account_number ?? current.account_number ?? "").replace(/\s+/g, "").slice(0, 32);
  const accountName = String(input.account_name ?? current.account_name ?? "").trim().slice(0, 140);
  const ngnPerUsd = Math.max(500, Math.min(5000, Math.round(Number(input.ngn_per_usd ?? current.ngn_per_usd ?? 1200) || 1200)));
  const instructions = String(input.instructions ?? current.instructions ?? "").trim().slice(0, 400);
  const enabled = input.enabled !== undefined ? Boolean(input.enabled) : Boolean(accountNumber);

  const payload = {
    enabled: enabled && Boolean(accountNumber),
    bank_name: bankName,
    account_number: accountNumber,
    account_name: accountName,
    ngn_per_usd: ngnPerUsd,
    instructions: instructions || "Transfer the exact Naira amount and enter the sender name on your bank account for instant verification.",
  };

  await db.query(
    `INSERT INTO payment_settings (key, value, updated_at)
     VALUES ('bank_transfer', $1::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET value = $1::jsonb, updated_at = NOW()`,
    [JSON.stringify(payload)]
  );

  cachedSettings = { ...payload, updated_at: new Date().toISOString() };
  cachedAt = Date.now();
  return cachedSettings;
}

export function invalidatePaymentSettingsCache() {
  cachedSettings = null;
  cachedAt = 0;
}
