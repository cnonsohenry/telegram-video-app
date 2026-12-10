import "dotenv/config";
import fs from "fs";
import path from "path";
import { DeleteObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import {
  r2,
  R2_BUCKET_NAME,
  R2_PUBLIC_DOMAIN,
  signR2Url,
  probeBitstreamHealthy,
  normalizeVideoCodecForWebInR2,
} from "../r2.js";

function parseArgs(argv) {
  const args = {};
  for (const raw of argv) {
    if (!raw.startsWith("--")) continue;
    const eqIdx = raw.indexOf("=");
    if (eqIdx === -1) {
      args[raw.slice(2)] = true;
    } else {
      args[raw.slice(2, eqIdx)] = raw.slice(eqIdx + 1);
    }
  }
  return args;
}

function buildVideoThumbKey(chatId, messageId) {
  if (!messageId) return null;
  return chatId === "internal"
    ? `thumbs/internal_${messageId}.jpg`
    : `thumbs/${chatId}_${messageId}.jpg`;
}

function extractR2KeyFromUrlOrCloudflareId(val) {
  const str = String(val || "").trim();
  if (!str) return null;
  if (str.toLowerCase().startsWith("r2:")) {
    return str.slice(3).replace(/^\/+/, "").split(/[?#]/)[0] || null;
  }
  if (str.startsWith("http://") || str.startsWith("https://")) {
    try {
      const u = new URL(str);
      return decodeURIComponent(u.pathname || "").replace(/^\/+/, "") || null;
    } catch {
      return null;
    }
  }
  return str.replace(/^\/+/, "");
}

function buildPublicBucketUrl(r2Key) {
  const domain = (R2_PUBLIC_DOMAIN || "https://bucket.naijahomemade.com").replace(/\/+$/, "");
  return `${domain}/${String(r2Key || "").replace(/^\/+/, "")}`;
}

async function exportManifest(args) {
  const { pool } = await import("../db.js");
  const outPath = args.export === true ? "/var/tmp/nhm_repair_manifest.json" : args.export;
  const limit = Math.max(1, Number(args.limit || 250));
  const days = Math.max(1, Number(args.days || 14));
  const includeStories = args["no-stories"] !== true;
  const extraIds = String(args["extra-ids"] || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  try {
    const failingVideosRes = await pool.query(
      `WITH FailingTargets AS (
         SELECT
           target_id,
           COUNT(*) FILTER (WHERE event_type = 'playback_error') AS error_count,
           COUNT(*) FILTER (WHERE event_type = 'playback_stall') AS stall_count
         FROM user_activity_events
         WHERE event_type IN ('playback_error', 'playback_stall')
           AND target_id IS NOT NULL
           AND target_id != ''
           AND created_at >= NOW() - make_interval(days => $1)
         GROUP BY target_id
       )
       SELECT
         v.id,
         v.chat_id,
         v.message_id,
         v.category,
         v.cloudflare_id,
         v.duration,
         v.views,
         f.error_count::int,
         f.stall_count::int,
         (f.error_count * 3 + f.stall_count)::int AS score
       FROM FailingTargets f
       JOIN videos v ON v.message_id = f.target_id
       WHERE v.cloudflare_id LIKE 'r2:%'
         AND (v.status = 'ready' OR v.status IS NULL)
       ORDER BY score DESC, v.views DESC
       LIMIT $2`,
      [days, limit]
    );

    const seenVideoIds = new Set();
    const items = [];
    for (const row of failingVideosRes.rows) {
      const oldKey = extractR2KeyFromUrlOrCloudflareId(row.cloudflare_id);
      if (!oldKey) continue;
      seenVideoIds.add(Number(row.id));
      items.push({
        kind: "video",
        id: Number(row.id),
        chat_id: row.chat_id,
        message_id: row.message_id,
        category: row.category || "",
        oldKey,
        thumbKey: buildVideoThumbKey(row.chat_id, row.message_id),
        duration: Number(row.duration || 0),
        error_count: Number(row.error_count || 0),
        stall_count: Number(row.stall_count || 0),
        score: Number(row.score || 0),
      });
    }

    if (extraIds.length > 0) {
      const extraRes = await pool.query(
        `SELECT id, chat_id, message_id, category, cloudflare_id, duration
         FROM videos
         WHERE message_id = ANY($1::text[])
           AND cloudflare_id LIKE 'r2:%'`,
        [extraIds]
      );
      for (const row of extraRes.rows) {
        if (seenVideoIds.has(Number(row.id))) continue;
        const oldKey = extractR2KeyFromUrlOrCloudflareId(row.cloudflare_id);
        if (!oldKey) continue;
        seenVideoIds.add(Number(row.id));
        items.push({
          kind: "video",
          id: Number(row.id),
          chat_id: row.chat_id,
          message_id: row.message_id,
          category: row.category || "",
          oldKey,
          thumbKey: buildVideoThumbKey(row.chat_id, row.message_id),
          duration: Number(row.duration || 0),
          error_count: 0,
          stall_count: 0,
          score: 0,
        });
      }
    }

    if (includeStories) {
      const storyRes = await pool.query(
        `SELECT id, creator_id, username, video_url, thumbnail_url, duration
         FROM creator_stories
         WHERE is_active = TRUE
           AND expires_at > NOW()
           AND (media_type IS NULL OR media_type = 'video')
           AND video_url LIKE 'https://bucket.naijahomemade.com/%'
         ORDER BY created_at DESC
         LIMIT 100`
      );
      for (const row of storyRes.rows) {
        const oldKey = extractR2KeyFromUrlOrCloudflareId(row.video_url);
        if (!oldKey) continue;
        items.push({
          kind: "story",
          id: Number(row.id),
          username: row.username || "",
          oldKey,
          thumbKey: extractR2KeyFromUrlOrCloudflareId(row.thumbnail_url),
          duration: Number(row.duration || 0),
          error_count: 0,
          stall_count: 0,
          score: 0,
        });
      }
    }

    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify({ exportedAt: new Date().toISOString(), count: items.length, items }, null, 2));
    console.log(`✅ Exported ${items.length} items (${failingVideosRes.rows.length} failing videos) -> ${outPath}`);
  } finally {
    await pool.end();
  }
}

async function processSingleItem(
  item,
  { threads = 2, maxBytes = 250 * 1024 * 1024, checkBitstream = true } = {}
) {
  const res = await normalizeVideoCodecForWebInR2({
    db: null,
    videoId: item.id,
    r2VideoKey: item.oldKey,
    thumbKey: item.thumbKey || null,
    threads,
    useQueue: false,
    checkBitstream,
    maxBytes,
  });

  if (res?.ok && res?.normalized) {
    return {
      ...item,
      status: "normalized",
      newKey: res.r2Key || item.oldKey,
      action: res.action || "remux",
      reasons: res.reasons || [],
      newDuration: Number(res.duration || item.duration || 0),
    };
  }
  if (res?.ok && res?.skipped) {
    return {
      ...item,
      status: "already_ok",
      newKey: item.oldKey,
      action: "none",
      reasons: res?.probe?.reasons || [],
      newDuration: Number(res?.probe?.duration || item.duration || 0),
    };
  }
  if (res?.corrupt) {
    return {
      ...item,
      status: "corrupt",
      reason: res.reason || "corrupt",
    };
  }
  if (res?.skipped && res?.reason === "missing") {
    return {
      ...item,
      status: "missing",
      reason: "missing_in_r2",
    };
  }
  return {
    ...item,
    status: "error",
    reason: res?.reason || res?.error || "unknown_error",
  };
}

async function runManifestWorker(args) {
  const manifestPath = args.manifest;
  const outPath = args.out || "/var/tmp/nhm_repair_results.jsonl";
  const threads = Math.max(1, Math.min(4, Number(args.threads || 2)));
  const concurrency = Math.max(1, Math.min(4, Number(args.concurrency || 2)));
  const maxBytes = Math.max(10 * 1024 * 1024, Number(args["max-mb"] || 250) * 1024 * 1024);

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const items = Array.isArray(manifest.items) ? manifest.items : [];

  const doneKeys = new Set();
  if (fs.existsSync(outPath)) {
    const existingLines = fs.readFileSync(outPath, "utf8").split("\n").filter(Boolean);
    for (const line of existingLines) {
      try {
        const parsed = JSON.parse(line);
        if (parsed.status && parsed.status !== "error") {
          doneKeys.add(`${parsed.kind}:${parsed.id}`);
        }
      } catch {}
    }
  }

  const pending = items.filter((item) => !doneKeys.has(`${item.kind}:${item.id}`));
  console.log(`🚀 Starting R2 worker: ${pending.length} pending (${doneKeys.size} already done), concurrency=${concurrency}, threads=${threads}`);

  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  const summary = { normalized: 0, already_ok: 0, corrupt: 0, missing: 0, error: 0 };
  let cursor = 0;

  const appendResult = (rec) => {
    summary[rec.status] = (summary[rec.status] || 0) + 1;
    fs.appendFileSync(outPath, `${JSON.stringify(rec)}\n`);
  };

  const workerLoop = async (workerId) => {
    while (true) {
      const idx = cursor++;
      if (idx >= pending.length) break;
      const item = pending[idx];
      const rec = await processSingleItem(item, { threads, maxBytes });
      appendResult(rec);
      const label = item.message_id || `story_${item.id}`;
      console.log(
        `[W${workerId} ${idx + 1}/${pending.length}] ${item.kind}:${label} (${item.oldKey}) -> ${rec.status}${rec.action ? `:${rec.action}` : ""}${rec.reasons?.length ? ` [${rec.reasons.join(",")}]` : ""}${rec.reason ? ` (${rec.reason})` : ""}`
      );
    }
  };

  await Promise.all(Array.from({ length: concurrency }, (_, i) => workerLoop(i + 1)));
  console.log("🏁 Worker complete:", JSON.stringify(summary));
}

async function auditBitstream(args) {
  const inPath = args["audit-bitstream"];
  const outPath = args.out || "/var/tmp/nhm_bitstream_fixes.jsonl";
  const threads = Math.max(1, Math.min(4, Number(args.threads || 2)));
  const concurrency = Math.max(1, Math.min(4, Number(args.concurrency || 3)));
  const maxBytes = Math.max(10 * 1024 * 1024, Number(args["max-mb"] || 250) * 1024 * 1024);

  const rawLines = fs.readFileSync(inPath, "utf8").split("\n").filter(Boolean);
  const byKey = new Map();
  for (const line of rawLines) {
    try {
      const rec = JSON.parse(line);
      if (rec?.kind && rec?.id) byKey.set(`${rec.kind}:${rec.id}`, rec);
    } catch {}
  }

  const candidates = Array.from(byKey.values()).filter(
    (rec) => rec.status === "already_ok" || (rec.status === "normalized" && rec.action === "remux")
  );
  console.log(`🔎 Auditing bitstream health on ${candidates.length} already_ok/remux items (concurrency=${concurrency})...`);

  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  let cursor = 0;
  let healthy = 0;
  let fixed = 0;
  let failed = 0;

  const workerLoop = async (workerId) => {
    while (true) {
      const idx = cursor++;
      if (idx >= candidates.length) break;
      const item = candidates[idx];
      const activeKey = item.newKey || item.oldKey;
      if (!activeKey) continue;
      try {
        const signedUrl = await signR2Url(
          new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: activeKey }),
          600
        );
        const health = await probeBitstreamHealthy(signedUrl, { threads: 1 });
        if (health.ok) {
          healthy += 1;
          continue;
        }
        const label = item.message_id || `story_${item.id}`;
        console.log(`⚠️ [B${workerId}] Corrupt bitstream detected on ${item.kind}:${label} (${activeKey}) — transcoding cleanly...`);
        const res = await normalizeVideoCodecForWebInR2({
          db: null,
          videoId: item.id,
          r2VideoKey: activeKey,
          thumbKey: item.thumbKey || null,
          threads,
          useQueue: false,
          checkBitstream: true,
          maxBytes,
        });
        if (res?.ok && res?.normalized) {
          fixed += 1;
          const outRec = {
            ...item,
            oldKey: activeKey,
            newKey: res.r2Key || activeKey,
            status: "normalized",
            action: "transcode",
            reasons: ["corrupt_bitstream"],
            newDuration: Number(res.duration || item.newDuration || item.duration || 0),
          };
          fs.appendFileSync(outPath, `${JSON.stringify(outRec)}\n`);
          console.log(`✅ [B${workerId}] Repaired ${label} -> ${outRec.newKey}`);
        } else {
          failed += 1;
          fs.appendFileSync(
            outPath,
            `${JSON.stringify({ ...item, oldKey: activeKey, status: res?.corrupt ? "corrupt" : "error", reason: res?.reason || res?.error || "bitstream_repair_failed" })}\n`
          );
        }
      } catch (err) {
        failed += 1;
        console.warn(`[B${workerId}] Audit error on ${activeKey}:`, err.message);
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, (_, i) => workerLoop(i + 1)));
  console.log(`🏁 Bitstream audit complete: ${JSON.stringify({ audited: candidates.length, healthy, fixed, failed })}`);
}

async function applyResults(args) {
  const { pool } = await import("../db.js");
  const resultsPath = args.apply === true ? "/var/tmp/nhm_repair_results.jsonl" : args.apply;
  const lines = fs.readFileSync(resultsPath, "utf8").split("\n").filter(Boolean);

  // Last line wins per (kind, id) so re-runs after partial error converge cleanly
  const byKey = new Map();
  for (const line of lines) {
    try {
      const rec = JSON.parse(line);
      if (rec?.kind && rec?.id) {
        byKey.set(`${rec.kind}:${rec.id}`, rec);
      }
    } catch {}
  }

  const stats = { dbUpdated: 0, dbQuarantined: 0, r2Deleted: 0, storiesUpdated: 0, skipped: 0 };
  try {
    for (const rec of byKey.values()) {
      if (rec.kind === "video") {
        if (rec.status === "normalized" && rec.newKey) {
          const curRes = await pool.query("SELECT cloudflare_id FROM videos WHERE id = $1 LIMIT 1", [rec.id]);
          const currentCfId = curRes.rows[0]?.cloudflare_id || "";
          const targetCfId = `r2:${rec.newKey}`;
          const durVal = Number(rec.newDuration || 0);
          await pool.query(
            `UPDATE videos
             SET cloudflare_id = $1,
                 duration = CASE WHEN $2::numeric > 0 THEN ROUND($2::numeric, 2) ELSE duration END
             WHERE id = $3`,
            [targetCfId, durVal, rec.id]
          );
          stats.dbUpdated += 1;

          if (rec.oldKey && rec.newKey !== rec.oldKey && currentCfId === `r2:${rec.oldKey}`) {
            try {
              await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: rec.oldKey }));
              stats.r2Deleted += 1;
            } catch (delErr) {
              console.warn(`[APPLY DELETE WARN] ${rec.oldKey}:`, delErr.message);
            }
          }
        } else if (rec.status === "corrupt" || rec.status === "missing") {
          await pool.query("UPDATE videos SET status = 'corrupt' WHERE id = $1", [rec.id]);
          stats.dbQuarantined += 1;
        } else {
          stats.skipped += 1;
        }
      } else if (rec.kind === "story") {
        if (rec.status === "normalized" && rec.newKey && rec.newKey !== rec.oldKey) {
          await pool.query("UPDATE creator_stories SET video_url = $1 WHERE id = $2", [
            buildPublicBucketUrl(rec.newKey),
            rec.id,
          ]);
          stats.storiesUpdated += 1;
          try {
            await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: rec.oldKey }));
            stats.r2Deleted += 1;
          } catch {}
        } else if (rec.status === "corrupt" || rec.status === "missing") {
          await pool.query("UPDATE creator_stories SET is_active = FALSE WHERE id = $1", [rec.id]);
          stats.dbQuarantined += 1;
        } else {
          stats.skipped += 1;
        }
      }
    }
    console.log("✅ Apply complete:", JSON.stringify(stats));
  } finally {
    await pool.end();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.export) {
    await exportManifest(args);
    return;
  }
  if (args.manifest) {
    await runManifestWorker(args);
    return;
  }
  if (args["audit-bitstream"]) {
    await auditBitstream(args);
    return;
  }
  if (args.apply) {
    await applyResults(args);
    return;
  }

  console.error(
    "Usage:\n" +
      "  node scripts/repair_r2_videos.mjs --export=/var/tmp/manifest.json [--limit=250] [--days=14] [--extra-ids=id1,id2]\n" +
      "  node scripts/repair_r2_videos.mjs --manifest=/var/tmp/manifest.json --out=/var/tmp/results.jsonl [--concurrency=2] [--threads=2]\n" +
      "  node scripts/repair_r2_videos.mjs --apply=/var/tmp/results.jsonl"
  );
  process.exit(1);
}

main().catch((err) => {
  console.error("❌ repair_r2_videos fatal error:", err);
  process.exit(1);
});
