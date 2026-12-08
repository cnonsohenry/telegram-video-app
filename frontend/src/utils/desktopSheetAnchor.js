import { useEffect, useMemo, useState } from "react";

/**
 * Resolves the active visible middle column rect on 3-pane desktop layouts
 * (Explore, Profile, CreatorProfileModal, FollowListModal) while ignoring
 * offscreen cached tabs and overlays obscured by fullscreen players.
 */
export function getActiveDesktopMiddlePaneRect() {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  if (window.innerWidth <= 1024) return null;

  const candidates = Array.from(document.querySelectorAll('[data-desktop-middle-pane="true"]'));
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const el = candidates[i];
    if (!el || el.offsetParent === null) continue;

    const cs = window.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.pointerEvents === "none") continue;
    if (Number(cs.opacity || 1) < 0.25) continue;

    const rect = el.getBoundingClientRect();
    if (rect.width < 320 || rect.height < 200) continue;
    if (rect.right <= 40 || rect.left >= window.innerWidth - 40) continue;

    const probeX = Math.min(window.innerWidth - 12, Math.max(12, rect.left + rect.width * 0.5));
    const probeY = Math.min(window.innerHeight - 100, Math.max(80, rect.top + 140));
    const stack = document.elementsFromPoint(probeX, probeY);

    let coveredByOtherOverlay = false;
    let reachedCandidate = false;
    for (const node of stack) {
      if (!node || node === document.documentElement || node === document.body) continue;
      if (node.closest?.('[data-bottom-sheet-overlay="true"]')) continue;
      if (el.contains(node) || node === el) {
        reachedCandidate = true;
        break;
      }
      let cur = node;
      let fixedAncestor = null;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (window.getComputedStyle(cur).position === "fixed") {
          fixedAncestor = cur;
          break;
        }
        cur = cur.parentElement;
      }
      if (fixedAncestor && !fixedAncestor.contains(el)) {
        coveredByOtherOverlay = true;
        break;
      }
    }

    if (reachedCandidate && !coveredByOtherOverlay) {
      return {
        left: Math.max(0, Math.round(rect.left)),
        top: Math.max(0, Math.round(rect.top)),
        width: Math.min(window.innerWidth, Math.round(rect.width)),
        height: Math.min(window.innerHeight, Math.round(rect.height)),
        isPlayerSidePane: el.getAttribute("data-desktop-player-side-pane") === "true",
      };
    }
  }

  return null;
}

export function useDesktopMiddlePaneRect(isOpen, isDesktop) {
  const [resizeTick, setResizeTick] = useState(0);

  useEffect(() => {
    if (!isOpen || !isDesktop || typeof window === "undefined") return;
    const onResize = () => setResizeTick((t) => t + 1);
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, [isOpen, isDesktop]);

  return useMemo(() => {
    if (!isOpen || !isDesktop) return null;
    void resizeTick;
    return getActiveDesktopMiddlePaneRect();
  }, [isOpen, isDesktop, resizeTick]);
}
