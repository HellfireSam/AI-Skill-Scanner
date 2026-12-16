"use client";

import { memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";

/**
 * The one sanitising markdown renderer on the Examinee View (spec #63, Wave 2).
 *
 * It renders model replies, the Problem statement and Expected output, and
 * Material text (including a Markdown/plain-text file's extracted content, #211).
 * All of it is untrusted input. The pipeline is sanitising — raw HTML is not
 * rendered and unsafe URLs are dropped — and GFM supplies the tables, lists, code
 * and quotes a long answer needs. Styling lives in the `.md` component in `src/app/styles/base.css`, so the
 * rendered structure is the contract and this component stays presentational.
 *
 * Kept as its own module so the sanitiser is testable without a browser
 * (`npm run test:markdown`). A caller may pass one scoped size class so the same
 * rendered structure borrows a surface's type step — the Session report's
 * transcript uses it (#178) — without forking the renderer.
 */
export const ChatMarkdown = memo(function ChatMarkdown({
  children,
  className,
}: {
  children: string;
  /** One caller-scoped class (the Session report's transcript size), appended to `.md`. */
  className?: string;
}) {
  return (
    <div className={className ? `md ${className}` : "md"}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={{
          table: ({ node: _node, children: tableChildren, ...props }) => (
            // A wide table scrolls inside its message; the page never scrolls sideways.
            <div className="md-table">
              <table {...props}>{tableChildren}</table>
            </div>
          ),
          a: ({ node: _node, children: linkChildren, ...props }) => (
            // Model-authored citations are external by definition; never let one
            // carry the opener's window object into the app's origin.
            <a {...props} target="_blank" rel="noopener noreferrer nofollow">
              {linkChildren}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
});
