import "dotenv/config";
import {
  ListObjectsV2Command,
  DeleteObjectsCommand,
  GetBucketLifecycleConfigurationCommand,
  PutBucketLifecycleConfigurationCommand,
} from "@aws-sdk/client-s3";
import pool from "../db.js";
import { r2, R2_BUCKET_NAME } from "../r2.js";
import { normalizeR2Key, pruneExpiredUnhighlightedStories } from "../storyPruner.js";

const APPLY = process.argv.includes("--apply");
const GRACE_DAYS = 7;

function fmtGb(bytes) {
  return (bytes / 1e9).toFixed(2);
}

async function listObjects(prefix, { delimiter = undefined, filterFn = null } = {}) {
  const matched = [];
  let totalBytes = 0;
  let token;
  do {
    const res = await r2.send(
      new ListObjectsV2Command({
        Bucket: R2_BUCKET_NAME,
        Prefix: prefix,
        ...(delimiter ? { Delimiter: delimiter } : {}),
        ContinuationToken: token,
      })
    );
    for (const obj of res.Contents || []) {
      if (!obj.Key) continue;
      if (!filterFn || filterFn(obj)) {
        matched.push(obj.Key);
        totalBytes += Number(obj.Size || 0);
      }
    }
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  return { keys: matched, totalBytes };
}

async function batchDeleteKeys(keys, label) {
  if (!keys.length) {
    console.log(`⏭️  [${label}] Nothing to delete.`);
    return 0;
  }
  let deleted = 0;
  for (let i = 0; i < keys.length; i += 1000) {
    const chunk = keys.slice(i, i + 1000).map((Key) => ({ Key }));
    const res = await r2.send(
      new DeleteObjectsCommand({
        Bucket: R2_BUCKET_NAME,
        Delete: { Objects: chunk, Quiet: true },
      })
    );
    if (res.Errors && res.Errors.length > 0) {
      console.warn(`⚠️ [${label}] Batch errors (${res.Errors.length}):`, res.Errors.slice(0, 3));
    }
    deleted += chunk.length - (res.Errors?.length || 0);
    if (deleted % 10000 === 0 || i + 1000 >= keys.length) {
      console.log(`🗑️  [${label}] Deleted ${deleted}/${keys.length} objects...`);
    }
  }
  return deleted;
}

async function ensureR2LifecycleRules() {
  let existingRules = [];
  try {
    const res = await r2.send(
      new GetBucketLifecycleConfigurationCommand({ Bucket: R2_BUCKET_NAME })
    );
    existingRules = Array.isArray(res.Rules) ? res.Rules : [];
  } catch (err) {
    if (err?.name !== "NoSuchLifecycleConfiguration") {
      throw err;
    }
  }

  const desiredRules = [
    {
      ID: "Expire Watermarked Cache 7d",
      Status: "Enabled",
      Filter: { Prefix: "watermarked/" },
      Expiration: { Days: GRACE_DAYS },
    },
    {
      ID: "Expire Worker Telegram Cache 2d",
      Status: "Enabled",
      Filter: { Prefix: "videos_file_" },
      Expiration: { Days: 2 },
    },
  ];
  const desiredIds = new Set(desiredRules.map((r) => r.ID));

  const alreadySynced = desiredRules.every((dr) =>
    existingRules.some(
      (r) =>
        r.ID === dr.ID &&
        r.Status === "Enabled" &&
        (r.Filter?.Prefix === dr.Filter.Prefix || r.Prefix === dr.Filter.Prefix) &&
        r.Expiration?.Days === dr.Expiration.Days
    )
  );

  if (alreadySynced) {
    console.log("✅ [LIFECYCLE] Desired R2 lifecycle rules are already active.");
    return;
  }

  const nextRules = [
    ...existingRules.filter((r) => !desiredIds.has(r.ID)),
    ...desiredRules,
  ];

  console.log("📋 [LIFECYCLE] Proposed R2 Lifecycle Rules:", JSON.stringify(nextRules));
  if (!APPLY) return;

  await r2.send(
    new PutBucketLifecycleConfigurationCommand({
      Bucket: R2_BUCKET_NAME,
      LifecycleConfiguration: { Rules: nextRules },
    })
  );
  console.log("✅ [LIFECYCLE] Applied R2 expiration rules for watermarked/ (7d) & videos_file_ (2d).");
}

async function main() {
  console.log(`\n🚀 R2 Storage Cleanup (${APPLY ? "APPLY MODE — LIVE DELETES" : "DRY RUN — READ ONLY"})\n`);

  // 1. Lifecycle Rules for watermarked/ and videos_file_
  await ensureR2LifecycleRules();

  // 2. Expired unhighlighted stories (DB + R2)
  const storyPruneRes = await pruneExpiredUnhighlightedStories(pool, {
    graceDays: GRACE_DAYS,
    dryRun: !APPLY,
    maxDelete: 5000,
  });
  console.log("📖 [EXPIRED UNHIGHLIGHTED STORIES]:", storyPruneRes);

  // 3. Unreferenced stories/ orphans in R2
  const [csUrlsRes, hlCoversRes] = await Promise.all([
    pool.query("SELECT video_url, thumbnail_url FROM creator_stories"),
    pool.query("SELECT cover_url FROM creator_story_highlights WHERE cover_url IS NOT NULL"),
  ]);
  const referencedStoryKeys = new Set();
  for (const row of csUrlsRes.rows || []) {
    const v = normalizeR2Key(row.video_url);
    const t = normalizeR2Key(row.thumbnail_url);
    if (v) referencedStoryKeys.add(v);
    if (t) referencedStoryKeys.add(t);
  }
  for (const row of hlCoversRes.rows || []) {
    const c = normalizeR2Key(row.cover_url);
    if (c) referencedStoryKeys.add(c);
  }

  const oneHourAgoMs = Date.now() - 3600 * 1000;
  const orphanStories = await listObjects("stories/", {
    filterFn: (obj) => {
      const mtime = new Date(obj.LastModified).getTime();
      return mtime < oneHourAgoMs && !referencedStoryKeys.has(obj.Key);
    },
  });
  console.log(
    `📦 [ORPHAN R2 STORIES/]: ${orphanStories.keys.length} objects (${fmtGb(orphanStories.totalBytes)} GB)`
  );
  if (APPLY) {
    await batchDeleteKeys(orphanStories.keys, "ORPHAN STORIES/");
  }

  // 4. Stale watermarked/ objects older than GRACE_DAYS
  const cutoffMs = Date.now() - GRACE_DAYS * 86400 * 1000;
  const staleWm = await listObjects("watermarked/", {
    filterFn: (obj) => new Date(obj.LastModified).getTime() < cutoffMs,
  });
  console.log(
    `💧 [STALE WATERMARKED/ >${GRACE_DAYS}d]: ${staleWm.keys.length} objects (${fmtGb(staleWm.totalBytes)} GB)`
  );
  if (APPLY) {
    await batchDeleteKeys(staleWm.keys, "STALE WATERMARKED/");
  }

  // 5. Orphaned _root videos_file_* safety check & purge
  const refCheck = await Promise.all([
    pool.query(
      `SELECT COUNT(*)::int AS c FROM videos
       WHERE cloudflare_id LIKE '%videos_file_%'
          OR file_id LIKE '%videos_file_%'
          OR thumb_file_id LIKE '%videos_file_%'`
    ),
    pool.query(
      `SELECT COUNT(*)::int AS c FROM creator_stories
       WHERE video_url LIKE '%videos_file_%' OR thumbnail_url LIKE '%videos_file_%'`
    ),
    pool.query(
      `SELECT COUNT(*)::int AS c FROM app_users
       WHERE avatar_url LIKE '%videos_file_%' OR banner_url LIKE '%videos_file_%'`
    ),
    pool.query(
      `SELECT COUNT(*)::int AS c FROM direct_messages WHERE media_url LIKE '%videos_file_%'`
    ),
  ]);
  const anyRootRefs = refCheck.reduce((acc, r) => acc + Number(r.rows[0]?.c || 0), 0);
  if (anyRootRefs > 0) {
    console.warn(`⚠️ [ROOT VIDEOS_FILE_*] Found ${anyRootRefs} DB references! Skipping root cleanup.`);
  } else {
    const oneDayAgoMs = Date.now() - 86400 * 1000;
    const rootOrphans = await listObjects("videos_file_", {
      delimiter: "/",
      filterFn: (obj) =>
        obj.Key.startsWith("videos_file_") &&
        !obj.Key.includes("/") &&
        new Date(obj.LastModified).getTime() < oneDayAgoMs,
    });
    console.log(
      `🧹 [ORPHAN _ROOT VIDEOS_FILE_*]: ${rootOrphans.keys.length} objects (${fmtGb(rootOrphans.totalBytes)} GB)`
    );
    if (APPLY) {
      await batchDeleteKeys(rootOrphans.keys, "ROOT VIDEOS_FILE_*");
    }
  }

  console.log("\n✅ Cleanup run finished.\n");
  await pool.end();
}

main().catch(async (err) => {
  console.error("❌ Cleanup script failed:", err);
  await pool.end().catch(() => {});
  process.exit(1);
});
