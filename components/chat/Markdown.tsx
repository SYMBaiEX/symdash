"use client";

import * as React from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { cn } from "@/lib/utils";
import { openMediaViewer } from "@/components/common/MediaViewer";
import { useEmojiMap } from "./EmojiContext";

// ---------------------------------------------------------------------------
// Markdown — a safe, Starlight-themed Markdown renderer for agent chat text.
//
// Raw HTML is intentionally NOT enabled (no rehype-raw): react-markdown drops
// embedded HTML by default, which keeps us safe from injected markup / XSS.
// GFM (remark-gfm) adds tables, strikethrough, autolinks, and task lists.
//
// Styling maps each element onto the glass theme tokens (text-foreground,
// text-muted-foreground, border-border, bg-muted, text-primary, glass-inset).
// No heavy syntax highlighter — code blocks are clean monospace to keep the
// bundle light.
// ---------------------------------------------------------------------------

/** Pull a "language-xxx" label off a fenced code block's className. */
function languageFromClassName(className?: string): string | undefined {
  if (!className) return undefined;
  const match = /language-([\w+-]+)/.exec(className);
  return match?.[1];
}

const components: Components = {
  a: ({ children, href, ...props }) => (
    <a
      {...props}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-primary underline underline-offset-2 hover:opacity-80"
    >
      {children}
    </a>
  ),
  img: ({ src, alt }) => {
    const url = typeof src === "string" ? src : "";
    if (!url) return null;
    // Constrained, bubble-styled, and opened in the in-app lightbox — agent
    // markdown images otherwise render as raw unbounded <img> in a new tab.
    return (
      <button
        type="button"
        onClick={() =>
          openMediaViewer([{ url, name: alt || "image", mime: "image/*" }])
        }
        aria-label={`View ${alt || "image"}`}
        className="my-1.5 block max-w-full cursor-zoom-in overflow-hidden rounded-xl ring-1 ring-border/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={alt || "Agent-provided image"}
          loading="lazy"
          className="max-h-80 w-auto max-w-full object-contain"
        />
      </button>
    );
  },
  h1: ({ children, ...props }) => (
    <h1
      {...props}
      className="font-heading mt-3 mb-1 text-base font-semibold text-foreground first:mt-0"
    >
      {children}
    </h1>
  ),
  h2: ({ children, ...props }) => (
    <h2
      {...props}
      className="font-heading mt-3 mb-1 text-base font-semibold text-foreground first:mt-0"
    >
      {children}
    </h2>
  ),
  h3: ({ children, ...props }) => (
    <h3
      {...props}
      className="font-heading mt-3 mb-1 text-sm font-semibold text-foreground first:mt-0"
    >
      {children}
    </h3>
  ),
  h4: ({ children, ...props }) => (
    <h4
      {...props}
      className="font-heading mt-3 mb-1 text-sm font-semibold text-foreground first:mt-0"
    >
      {children}
    </h4>
  ),
  p: ({ children, ...props }) => (
    <p {...props} className="my-1.5 leading-relaxed">
      {children}
    </p>
  ),
  ul: ({ children, ...props }) => {
    // Omit GFM's `ordered` marker prop so it doesn't hit the DOM.
    const { ordered: _ordered, ...rest } = props as typeof props & {
      ordered?: boolean;
    };
    return (
      <ul {...rest} className="my-1.5 list-disc space-y-0.5 pl-5">
        {children}
      </ul>
    );
  },
  ol: ({ children, ...props }) => {
    const { ordered: _ordered, ...rest } = props as typeof props & {
      ordered?: boolean;
    };
    return (
      <ol {...rest} className="my-1.5 list-decimal space-y-0.5 pl-5">
        {children}
      </ol>
    );
  },
  li: ({ children, className, ...props }) => {
    // GFM task-list items carry className "task-list-item"; drop list marker.
    const isTask =
      typeof className === "string" && className.includes("task-list-item");
    const { ordered: _ordered, ...rest } = props as typeof props & {
      ordered?: boolean;
    };
    return (
      <li
        {...rest}
        className={cn(
          "marker:text-muted-foreground",
          isTask && "list-none",
          className,
        )}
      >
        {children}
      </li>
    );
  },
  input: ({ type, checked, ...props }) => {
    // Only task-list checkboxes reach here; render them disabled + styled.
    if (type !== "checkbox") return <input type={type} {...props} />;
    return (
      <input
        type="checkbox"
        checked={!!checked}
        disabled
        aria-disabled
        className="mr-1.5 -mt-0.5 inline-block size-3.5 cursor-default rounded border-border/60 align-middle accent-primary"
      />
    );
  },
  code: ({ className, children, ...props }) => {
    const language = languageFromClassName(className);
    const isBlock = !!language || (className?.includes("language-") ?? false);
    if (!isBlock) {
      return (
        <code
          {...props}
          className="rounded bg-muted/50 px-1 py-0.5 font-mono text-xs text-foreground"
        >
          {children}
        </code>
      );
    }
    // Block code: rendered inside <pre>; keep monospace + horizontal scroll.
    return (
      <code {...props} className="block whitespace-pre font-mono text-xs">
        {children}
      </code>
    );
  },
  pre: ({ children, ...props }) => {
    // Try to surface the fenced language as a small header label.
    let language: string | undefined;
    React.Children.forEach(children, (child) => {
      if (
        React.isValidElement<{ className?: string }>(child) &&
        child.props?.className
      ) {
        language = languageFromClassName(child.props.className);
      }
    });
    return (
      <div className="glass-inset my-1.5 overflow-hidden rounded-lg">
        {language && (
          <div className="border-b border-border/60 bg-muted/30 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            {language}
          </div>
        )}
        <pre
          {...props}
          className="overflow-x-auto p-3 font-mono text-xs leading-relaxed"
        >
          {children}
        </pre>
      </div>
    );
  },
  table: ({ children, ...props }) => (
    <div className="glass-inset my-1.5 overflow-x-auto rounded-lg">
      <table {...props} className="w-full border-collapse text-sm">
        {children}
      </table>
    </div>
  ),
  th: ({ children, ...props }) => {
    const { isHeader: _isHeader, ...rest } = props as typeof props & {
      isHeader?: boolean;
    };
    return (
      <th
        {...rest}
        className="border-b border-border/60 bg-muted/30 px-2.5 py-1.5 text-left font-semibold"
      >
        {children}
      </th>
    );
  },
  td: ({ children, ...props }) => {
    const { isHeader: _isHeader, ...rest } = props as typeof props & {
      isHeader?: boolean;
    };
    return (
      <td
        {...rest}
        className="border-b border-border/40 px-2.5 py-1.5 align-top"
      >
        {children}
      </td>
    );
  },
  blockquote: ({ children, ...props }) => (
    <blockquote
      {...props}
      className="my-1.5 border-l-2 border-primary/40 pl-3 italic text-muted-foreground"
    >
      {children}
    </blockquote>
  ),
  hr: (props) => <hr {...props} className="my-3 border-border/60" />,
  strong: ({ children, ...props }) => (
    <strong {...props} className="font-semibold">
      {children}
    </strong>
  ),
  em: ({ children, ...props }) => (
    <em {...props} className="italic">
      {children}
    </em>
  ),
};

// ---------------------------------------------------------------------------
// Chat tokens — spoilers (||hidden||) + @mention chips. A small remark plugin
// (no extra deps) splits text nodes into spoiler/mention nodes via `data.hName`,
// which react-markdown renders through the custom `spoiler` / `mention`
// components below. Code spans, code blocks, and links are left untouched.
// ---------------------------------------------------------------------------

const CHAT_TOKEN_RE =
  /(\|\|[^|]+\|\||@everyone\b|@here\b|@[A-Za-z0-9_-]+|:[a-z0-9_]+:)/g;

type MdNode = {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: { hName?: string };
};

function splitChatText(value: string): MdNode[] {
  if (
    !value.includes("@") &&
    !value.includes("||") &&
    !value.includes(":")
  ) {
    return [{ type: "text", value }];
  }
  const out: MdNode[] = [];
  let last = 0;
  for (const m of value.matchAll(CHAT_TOKEN_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ type: "text", value: value.slice(last, idx) });
    const tok = m[0];
    if (tok.startsWith("||")) {
      out.push({
        type: "spoiler",
        data: { hName: "spoiler" },
        children: [{ type: "text", value: tok.slice(2, -2) }],
      });
    } else if (tok.startsWith(":")) {
      // :name: — resolved to a custom-emoji image by EmojiSpan, else literal.
      out.push({
        type: "emoji",
        data: { hName: "emoji" },
        children: [{ type: "text", value: tok.slice(1, -1) }],
      });
    } else {
      out.push({
        type: "mention",
        data: { hName: "mention" },
        children: [{ type: "text", value: tok }],
      });
    }
    last = idx + tok.length;
  }
  if (last < value.length) out.push({ type: "text", value: value.slice(last) });
  return out;
}

function remarkChatTokens() {
  return (tree: MdNode) => {
    const visit = (node: MdNode) => {
      if (!node || !Array.isArray(node.children)) return;
      const next: MdNode[] = [];
      for (const child of node.children) {
        if (child.type === "text" && typeof child.value === "string") {
          next.push(...splitChatText(child.value));
        } else if (
          child.type === "inlineCode" ||
          child.type === "code" ||
          child.type === "link"
        ) {
          next.push(child); // never tokenize inside code or links
        } else {
          visit(child);
          next.push(child);
        }
      }
      node.children = next;
    };
    visit(tree);
  };
}

function SpoilerSpan({ children }: { children?: React.ReactNode }) {
  const [shown, setShown] = React.useState(false);
  return (
    <span
      role="button"
      tabIndex={0}
      aria-label={shown ? undefined : "Spoiler — click to reveal"}
      onClick={() => setShown(true)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setShown(true);
        }
      }}
      className={cn(
        "rounded px-0.5 transition-colors",
        shown
          ? "bg-muted/40"
          : "cursor-pointer select-none bg-foreground/80 text-transparent hover:bg-foreground/70",
      )}
    >
      {children}
    </span>
  );
}

function MentionSpan({ children }: { children?: React.ReactNode }) {
  return (
    <span className="rounded bg-primary/15 px-1 font-medium text-primary">
      {children}
    </span>
  );
}

function EmojiSpan({ children }: { children?: React.ReactNode }) {
  const name = React.Children.toArray(children).join("");
  const map = useEmojiMap();
  const url = map?.get(name);
  if (!url) return <>:{name}:</>;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={`:${name}:`}
      title={`:${name}:`}
      className="inline-block size-5 align-text-bottom"
    />
  );
}

const chatComponents = {
  ...components,
  spoiler: SpoilerSpan,
  mention: MentionSpan,
  emoji: EmojiSpan,
} as unknown as Components;

function MarkdownImpl({
  children,
  className,
}: {
  children: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "text-sm [&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkChatTokens]}
        components={chatComponents}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

export const Markdown = React.memo(MarkdownImpl);

export default Markdown;
