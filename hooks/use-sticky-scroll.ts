"use client";

import * as React from "react";

/**
 * Bottom-anchored transcript scrolling, shared by every chat surface.
 *
 * The old pattern (`el.scrollTop = el.scrollHeight` keyed on message count)
 * had two bugs: it yanked readers to the bottom on ANY new message even while
 * they were scrolled up reading history, and it ran before late-loading media
 * grew the content — so the view drifted off-bottom as images/videos loaded.
 *
 * This hook tracks whether the user is "pinned" near the bottom (within
 * STICKY_PX) and re-anchors only while pinned — including when content grows
 * asynchronously (media loads), via a ResizeObserver on the scroll content.
 *
 * Usage:
 *   const { scrollRef, contentRef } = useStickyScroll(anchorKey, resetKey);
 *   <div ref={scrollRef} className="overflow-y-auto">
 *     <div ref={contentRef}>…messages…</div>
 *   </div>
 *
 * `anchorKey` should change when a new message arrives (e.g. message count);
 * `resetKey` should change when the conversation itself changes (room id) —
 * it forces a jump to the bottom regardless of pin state.
 */

const STICKY_PX = 120;

export function useStickyScroll(
  anchorKey: unknown,
  resetKey: unknown = null,
): {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  contentRef: React.RefObject<HTMLDivElement | null>;
} {
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const pinned = React.useRef(true);

  // Track pin state from user scrolling.
  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      pinned.current =
        el.scrollHeight - el.scrollTop - el.clientHeight <= STICKY_PX;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  // Conversation switch — always jump to the newest message.
  React.useEffect(() => {
    pinned.current = true;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [resetKey]);

  // New message — re-anchor only if the reader was already at the bottom.
  React.useEffect(() => {
    const el = scrollRef.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [anchorKey]);

  // Content growth (images/videos finishing their load) — keep the bottom
  // anchored while pinned, instead of letting media push the view off it.
  React.useEffect(() => {
    const content = contentRef.current;
    const el = scrollRef.current;
    if (!content || !el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(content);
    return () => ro.disconnect();
  }, []);

  return { scrollRef, contentRef };
}

export default useStickyScroll;
