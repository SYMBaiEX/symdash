import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  CHAT_STICKY_THRESHOLD_PX,
  chatDistanceFromBottom,
  isChatNearBottom,
} from "../lib/chat-scroll.ts";

const hookSource = readFile(
  new URL("../hooks/use-sticky-scroll.ts", import.meta.url),
  "utf8",
);

test("chat auto-scroll follows only while the reader is near the bottom", () => {
  const atBottom = {
    scrollHeight: 2_000,
    scrollTop: 1_400,
    clientHeight: 600,
  };
  assert.equal(chatDistanceFromBottom(atBottom), 0);
  assert.equal(isChatNearBottom(atBottom), true);

  const insideThreshold = {
    ...atBottom,
    scrollTop: 1_400 - CHAT_STICKY_THRESHOLD_PX,
  };
  assert.equal(isChatNearBottom(insideThreshold), true);

  const readingHistory = {
    ...insideThreshold,
    scrollTop: insideThreshold.scrollTop - 1,
  };
  assert.equal(isChatNearBottom(readingHistory), false);
});

test("chat bottom distance is stable during browser overscroll", () => {
  assert.equal(
    chatDistanceFromBottom({
      scrollHeight: 1_000,
      scrollTop: 450,
      clientHeight: 500,
    }),
    50,
  );
  assert.equal(
    chatDistanceFromBottom({
      scrollHeight: 1_000,
      scrollTop: 520,
      clientHeight: 500,
    }),
    0,
  );
});

test("sticky observers attach after a conditional transcript mount", async () => {
  const source = await hookSource;
  assert.match(source, /setScrollElement\(node\)/);
  assert.match(source, /setContentElement\(node\)/);
  assert.match(source, /\[scrollElement, updatePinState\]/);
  assert.match(source, /\[contentElement, scrollElement\]/);
  assert.match(source, /new ResizeObserver/);
});
