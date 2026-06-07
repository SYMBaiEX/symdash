/**
 * A compact, dependency-free emoji set for the reaction picker, grouped into the
 * categories people actually reach for in chat, plus localStorage-backed "recent"
 * and "frequently used" tracking. No emoji-data package — the curated list keeps
 * the bundle tiny and the picker instant.
 */

export interface EmojiCategory {
  key: string;
  label: string;
  emojis: string[];
}

/** Eight one-tap reactions surfaced in the hover toolbar + picker header. */
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏", "🔥", "🎉"];

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    key: "smileys",
    label: "Smileys & People",
    emojis: [
      "😀", "😄", "😁", "😆", "😅", "🤣", "😂", "🙂", "😉", "😊",
      "😇", "🥰", "😍", "🤩", "😘", "😜", "🤪", "😎", "🤓", "🥳",
      "😏", "😒", "😞", "😔", "😟", "😣", "😖", "😢", "😭", "😤",
      "😠", "😡", "🤬", "🤯", "😳", "🥵", "🥶", "😱", "😨", "😰",
      "🤔", "🤨", "😐", "😑", "🙄", "😬", "🤐", "😴", "🤤", "😷",
      "🤒", "🤕", "🤢", "🤮", "🥴", "😵", "🤠", "🥺", "😬", "🫡",
    ],
  },
  {
    key: "gestures",
    label: "Gestures",
    emojis: [
      "👍", "👎", "👌", "🤌", "✌️", "🤞", "🫰", "🤟", "🤘", "👏",
      "🙌", "🙏", "🤝", "💪", "👋", "🫶", "🤙", "👊", "✊", "🫵",
      "👀", "🧠", "🖖", "🖐️", "✋", "👆", "👇", "👈", "👉", "🫳",
    ],
  },
  {
    key: "hearts",
    label: "Hearts & Symbols",
    emojis: [
      "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "🤎", "💔",
      "❣️", "💕", "💞", "💓", "💗", "💖", "💘", "💝", "💟", "♥️",
      "✨", "⭐", "🌟", "💫", "⚡", "🔥", "💯", "✅", "❌", "❗",
    ],
  },
  {
    key: "animals",
    label: "Animals & Nature",
    emojis: [
      "🐶", "🐱", "🦊", "🐻", "🐼", "🐨", "🐯", "🦁", "🐮", "🐷",
      "🐸", "🐵", "🐔", "🐧", "🦄", "🐝", "🦋", "🐢", "🐙", "🦖",
      "🌵", "🌲", "🌴", "🌸", "🌺", "🌻", "🌈", "🌙", "☀️", "❄️",
    ],
  },
  {
    key: "food",
    label: "Food & Drink",
    emojis: [
      "🍕", "🍔", "🍟", "🌮", "🍣", "🍜", "🍱", "🍩", "🍪", "🎂",
      "🍰", "🍫", "🍿", "🧋", "☕", "🍺", "🍻", "🥂", "🍷", "🥤",
      "🍎", "🍌", "🍓", "🍑", "🥑", "🌶️", "🧀", "🥐", "🍙", "🍦",
    ],
  },
  {
    key: "activities",
    label: "Activities & Objects",
    emojis: [
      "⚽", "🏀", "🏈", "🎾", "🎮", "🕹️", "🎲", "🎯", "🎸", "🎧",
      "🎉", "🎊", "🎁", "🏆", "🥇", "💡", "📌", "📎", "✏️", "📝",
      "💻", "📱", "🚀", "🛸", "⏰", "💰", "🔑", "🔒", "📈", "🧩",
    ],
  },
  {
    key: "travel",
    label: "Travel & Places",
    emojis: [
      "🚗", "✈️", "🚀", "🚁", "🛥️", "🚲", "🏔️", "🏖️", "🏝️", "🌋",
      "🗺️", "🧭", "🏠", "🏢", "🌃", "🌆", "🌉", "🗽", "🎡", "🎢",
    ],
  },
];

const RECENT_KEY = "sc:emoji:recent";
const FREQ_KEY = "sc:emoji:freq";
const MAX_RECENT = 24;

function read<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* quota / private mode — non-fatal */
  }
}

/** Most-recently used emojis, newest first. */
export function getRecentEmojis(): string[] {
  return read<string[]>(RECENT_KEY, []);
}

/** Most-frequently used emojis, by all-time count. */
export function getFrequentEmojis(limit = 16): string[] {
  const counts = read<Record<string, number>>(FREQ_KEY, {});
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([emoji]) => emoji);
}

/** Record a pick — bumps both the recent list and the frequency map. */
export function recordEmojiUse(emoji: string) {
  const recent = [emoji, ...getRecentEmojis().filter((e) => e !== emoji)].slice(
    0,
    MAX_RECENT,
  );
  write(RECENT_KEY, recent);
  const counts = read<Record<string, number>>(FREQ_KEY, {});
  counts[emoji] = (counts[emoji] ?? 0) + 1;
  write(FREQ_KEY, counts);
}
