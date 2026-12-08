/**
 * Shared external share URL builder used by both ShareSheetModal and CreatorProfileModal.
 */
export function buildExternalShareTargets({ url, title = "", text = "" } = {}) {
  const shareUrl =
    url || (typeof window !== "undefined" ? window.location.href : "https://naijahomemade.com");
  const shareText = text || title || shareUrl;
  const encodedUrl = encodeURIComponent(shareUrl);
  const encodedText = encodeURIComponent(`${shareText}\n${shareUrl}`);
  const encodedTitle = encodeURIComponent(shareText);

  return {
    shareUrl,
    shareTitle: title || shareText,
    shareText,
    whatsappUrl: `https://wa.me/?text=${encodedText}`,
    xUrl: `https://twitter.com/intent/tweet?text=${encodedTitle}&url=${encodedUrl}`,
    telegramUrl: `https://t.me/share/url?url=${encodedUrl}&text=${encodedTitle}`,
    facebookUrl: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
    mailtoUrl: `mailto:?subject=${encodedTitle}&body=${encodedText}`
  };
}
