import pool from "../db.js";

export async function runDownloadsMigration() {
  try {
    await pool.query(`
      ALTER TABLE videos ADD COLUMN IF NOT EXISTS downloads_count BIGINT DEFAULT 0;

      CREATE TABLE IF NOT EXISTS video_downloads (
        id SERIAL PRIMARY KEY,
        video_id INTEGER REFERENCES videos(id) ON DELETE SET NULL,
        video_message_id TEXT,
        video_caption TEXT,
        video_category TEXT,
        uploader_id BIGINT,
        uploader_username TEXT,
        user_id INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
        username TEXT NOT NULL,
        user_email TEXT,
        user_role TEXT DEFAULT 'user',
        ip_address TEXT,
        country_code TEXT,
        country_name TEXT,
        city TEXT,
        device_type TEXT,
        browser TEXT,
        os TEXT,
        user_agent TEXT,
        is_watermarked BOOLEAN DEFAULT TRUE,
        downloaded_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_video_downloads_video_id ON video_downloads(video_id);
      CREATE INDEX IF NOT EXISTS idx_video_downloads_user_id ON video_downloads(user_id);
      CREATE INDEX IF NOT EXISTS idx_video_downloads_created_at ON video_downloads(downloaded_at DESC);
      CREATE INDEX IF NOT EXISTS idx_video_downloads_category ON video_downloads(video_category);
      CREATE INDEX IF NOT EXISTS idx_video_downloads_country ON video_downloads(country_code);
    `);
    console.log("✅ [MIGRATION] video_downloads table created successfully");
  } catch (err) {
    console.error("❌ [MIGRATION] Failed to create video_downloads table:", err.message);
  }
}

if (process.argv[1]?.endsWith("create_video_downloads.js")) {
  runDownloadsMigration().then(() => process.exit(0));
}
