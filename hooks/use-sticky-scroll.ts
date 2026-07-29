"use client";

import * as React from "react";
import { isChatNearBottom } from "@/lib/chat-scroll";

/**
 * Bottom-anchored transcript scrolling, shared by every chat surface.
 *
 * The old pattern (`el.scrollTop = el.scrollHeight` keyed on message count)
 * had two bugs: it yanked readers to the bottom on ANY new message even while
 * they were scrolled up reading history, and it ran before late-loading media
 * grew the content — so the view drifted off-bottom as images/videos loaded.
 *
 * This hook tracks whether the user is "pinned" near the bottom and re-anchors
 * only while pinned — including when content grows asynchronously (streamed
 * text or media loads), via a ResizeObserver on the scroll content.
 *
 * Usage:
 *   const { setScrollRef, setContentRef } = useStickyScroll(anchorKey, resetKey);
 *   <div ref={setScrollRef} className="overflow-y-auto">
 *     <div ref={setContentRef}>…messages…</div>
 *   </div>
 *
 * `anchorKey` should change when a new message arrives (e.g. message count);
 * `resetKey` should change when the conversation itself changes (room id) —
 * it forces a jump to the bottom regardless of pin state.
 */

export function useStickyScroll(
  anchorKey: unknown,
  resetKey: unknown = null,
): {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  contentRef: React.RefObject<HTMLDivElement | null>;
  setScrollRef: React.RefCallback<HTMLDivElement>;
  setContentRef: React.RefCallback<HTMLDivElement>;
  isAtBottom: boolean;
  scrollToBottom: (behavior?: ScrollBehavior) => void;
} {
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const [scrollElement, setScrollElement] =
    React.useState<HTMLDivElement | null>(null);
  const [contentElement, setContentElement] =
    React.useState<HTMLDivElement | null>(null);
  const [isAtBottom, setIsAtBottom] = React.useState(true);
  const pinned = React.useRef(true);

  // Stateful callback refs ensure observers attach even when a transcript is
  // conditionally mounted after the hook's first render (for example, opening
  // the first channel from an empty selection).
  const setScrollRef = React.useCallback((node: HTMLDivElement | null) => {
    scrollRef.current = node;
    setScrollElement(node);
  }, []);
  const setContentRef = React.useCallback((node: HTMLDivElement | null) => {
    contentRef.current = node;
    setContentElement(node);
  }, []);

  const updatePinState = React.useCallback((el: HTMLDivElement) => {
    const next = isChatNearBottom(el);
    pinned.current = next;
    setIsAtBottom(next);
  }, []);

  const scrollToBottom = React.useCallback(
    (behavior: ScrollBehavior = "auto") => {
      const el = scrollRef.current;
      if (!el) return;
      pinned.current = true;
      setIsAtBottom(true);
      el.scrollTo({ top: el.scrollHeight, behavior });
    },
    [],
  );

  // Track pin state from user scrolling.
  React.useEffect(() => {
    if (!scrollElement) return;
    const onScroll = () => updatePinState(scrollElement);
    scrollElement.addEventListener("scroll", onScroll, { passive: true });
    return () => scrollElement.removeEventListener("scroll", onScroll);
  }, [scrollElement, updatePinState]);

  // Conversation switch — always jump to the newest message.
  React.useLayoutEffect(() => {
    pinned.current = true;
    const el = scrollRef.current;
    if (scrollElement && el) {
      el.scrollTop = el.scrollHeight;
      const frame = requestAnimationFrame(() => setIsAtBottom(true));
      return () => cancelAnimationFrame(frame);
    }
  }, [resetKey, scrollElement]);

  // New message — re-anchor only if the reader was already at the bottom.
  React.useLayoutEffect(() => {
    const el = scrollRef.current;
    if (scrollElement && el && pinned.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [anchorKey, scrollElement]);

  // Content growth (images/videos finishing their load) — keep the bottom
  // anchored while pinned, instead of letting media push the view off it.
  React.useEffect(() => {
    if (
      !contentElement ||
      !scrollElement ||
      typeof ResizeObserver === "undefined"
    ) {
      return;
    }
    const ro = new ResizeObserver(() => {
      const el = scrollRef.current;
      if (el && pinned.current) {
        el.scrollTop = el.scrollHeight;
      }
    });
    ro.observe(contentElement);
    return () => ro.disconnect();
  }, [contentElement, scrollElement]);

  return {
    scrollRef,
    contentRef,
    setScrollRef,
    setContentRef,
    isAtBottom,
    scrollToBottom,
  };
}

export default useStickyScroll;
