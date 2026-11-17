// src/utils/share.js
import { openShareSheet } from "./toast";

export const shareVideo = (video, extra = {}) => {
  if (!video) return;
  const origin = typeof window !== "undefined" ? window.location.origin : "https://naijahomemade.com";
  const videoId = video.message_id || video.id;
  const url = `${origin}/v/${videoId}`;

  openShareSheet({
    url,
    title: video.caption || "Check out this shot!",
    text: `Watch @${video.uploader_name || video.uploader_handle || "Member"} on Naija Homemade`,
    thumbnailUrl: video.thumbnail_url || null,
    subtitle: `@${video.uploader_handle || video.uploader_name || "creator"}`,
    messageId: video.message_id,
    onShared: extra.onShared
  });
};

export { openShareSheet };
