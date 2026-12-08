/**
 * Captures a JPEG thumbnail blob from a selected local video File using an offscreen HTML5 video + canvas.
 * Shared across feed video uploads and 24h story uploads.
 */
export function captureVideoThumbnail(file, { maxDimension = 640, timeoutMs = 6500 } = {}) {
  return new Promise((resolve) => {
    try {
      const video = document.createElement("video");
      video.preload = "metadata";
      video.playsInline = true;
      video.muted = true;
      const url = URL.createObjectURL(file);
      video.src = url;

      const timer = setTimeout(() => {
        URL.revokeObjectURL(url);
        resolve(null);
      }, timeoutMs);

      video.onloadeddata = () => {
        video.currentTime = Math.min(1.0, video.duration > 0.5 ? 0.5 : 0);
      };

      video.onseeked = () => {
        clearTimeout(timer);
        try {
          const canvas = document.createElement("canvas");
          let width = video.videoWidth || 640;
          let height = video.videoHeight || 360;
          if (width > maxDimension) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          }
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(video, 0, 0, width, height);

          canvas.toBlob(
            (blob) => {
              URL.revokeObjectURL(url);
              resolve(blob);
            },
            "image/jpeg",
            0.85
          );
        } catch {
          URL.revokeObjectURL(url);
          resolve(null);
        }
      };

      video.onerror = () => {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });
}
