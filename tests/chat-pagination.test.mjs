import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
const exported = (source, name, nextMarker) => {
  const start = source.indexOf(`export const ${name}`);
  assert.notEqual(start, -1, `missing export ${name}`);
  const end = source.indexOf(nextMarker, start);
  return source.slice(start, end === -1 ? undefined : end);
};

test("chat and notification history queries use true Convex cursor pagination", async () => {
  const [rooms, direct, groups, threads, notifications] = await Promise.all([
    read("convex/rooms.ts"),
    read("convex/directMessages.ts"),
    read("convex/dmGroups.ts"),
    read("convex/threads.ts"),
    read("convex/notifications.ts"),
  ]);

  const queries = [
    exported(rooms, "listMessages", "export const searchMessages"),
    exported(direct, "listDirectMessages", "export const sendDirectMessage"),
    exported(groups, "listGroupMessages", "export const sendGroupMessage"),
    exported(threads, "listThreadMessages", "export const sendThreadMessage"),
    exported(notifications, "listHistory", "export const unreadCount"),
  ];

  for (const query of queries) {
    assert.match(query, /paginationOpts:\s*paginationOptsValidator/);
    assert.match(query, /\.paginate\(args\.paginationOpts\)/);
    assert.match(query, /order\("desc"\)/);
  }
});

test("room main history excludes thread replies through its compound index", async () => {
  const [schema, rooms] = await Promise.all([
    read("convex/schema.ts"),
    read("convex/rooms.ts"),
  ]);
  const listMessages = exported(
    rooms,
    "listMessages",
    "export const searchMessages",
  );

  assert.match(schema, /\.index\("by_room_thread", \["roomId", "threadId"\]\)/);
  assert.match(listMessages, /\.withIndex\("by_room_thread"/);
  assert.match(listMessages, /\.eq\("threadId", undefined\)/);
  assert.doesNotMatch(listMessages, /rows\.filter/);
  assert.doesNotMatch(listMessages, /rawPage\.page\.filter/);
});

test("history clients use cursor status and loadMore while rendering chronologically", async () => {
  const paths = [
    ["components/chat/RoomMainPane.tsx", /api\.rooms\.listMessages/],
    [
      "components/dm/UserDmTranscript.tsx",
      /api\.directMessages\.listDirectMessages/,
    ],
    [
      "components/dm/GroupDmTranscript.tsx",
      /api\.dmGroups\.listGroupMessages/,
    ],
    ["components/chat/ThreadPane.tsx", /api\.threads\.listThreadMessages/],
    ["app/(app)/notifications/page.tsx", /api\.notifications\.listHistory/],
  ];

  for (const [path, apiPattern] of paths) {
    const source = await read(path);
    assert.match(source, /usePaginatedQuery/);
    assert.match(source, apiPattern);
    assert.match(source, /loadMore\(/);
    assert.match(source, /"CanLoadMore"|"Exhausted"/);
  }

  for (const path of paths.slice(0, 4).map(([path]) => path)) {
    assert.match(await read(path), /\.slice\(\)\.reverse\(\)/);
  }
});

test("conversation access state and room scroll anchoring survive pagination", async () => {
  const [direct, groups, userDm, groupDm, roomMain, sticky] =
    await Promise.all([
      read("convex/directMessages.ts"),
      read("convex/dmGroups.ts"),
      read("components/dm/UserDmTranscript.tsx"),
      read("components/dm/GroupDmTranscript.tsx"),
      read("components/chat/RoomMainPane.tsx"),
      read("hooks/use-sticky-scroll.ts"),
    ]);

  assert.match(
    exported(direct, "getDirectConversation", "export const listDirectMessages"),
    /if \(!viewer\) return null/,
  );
  assert.match(
    exported(groups, "getGroupConversation", "export const listGroupMessages"),
    /if \(!viewerId\) return null/,
  );
  assert.match(userDm, /if \(data === null\)/);
  assert.match(groupDm, /if \(data === null\)/);

  assert.match(roomMain, /prevScrollHeight\.current = scrollRef\.current\.scrollHeight/);
  assert.match(roomMain, /loadMore\(MESSAGE_PAGE_SIZE\)/);
  assert.match(roomMain, /const delta = el\.scrollHeight - prevScrollHeight\.current/);
  assert.match(roomMain, /el\.scrollTop \+= delta/);
  assert.match(sticky, /if \(scrollElement && el && pinned\.current\)/);
  assert.match(sticky, /if \(el && pinned\.current\)/);
});
