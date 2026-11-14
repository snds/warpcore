import { memo } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { HtmlBlock } from "../artifacts/html-block";

const LINK = "text-primary-text underline underline-offset-2";

/**
 * Compact, like the rest of the conversation. A model's text is untrusted, so react-markdown's refusal
 * of raw HTML and script links stays on. Images become links: loading one fetches whatever address the
 * text names, and that address could carry the conversation away in its query string.
 */
const ELEMENTS: Components = {
  h1: ({ children }) => <h3 className="mt-3 mb-1 text-base font-semibold first:mt-0">{children}</h3>,
  h2: ({ children }) => <h3 className="mt-3 mb-1 text-base font-semibold first:mt-0">{children}</h3>,
  h3: ({ children }) => <h4 className="mt-3 mb-1 text-sm font-semibold first:mt-0">{children}</h4>,
  h4: ({ children }) => <h4 className="mt-3 mb-1 text-sm font-semibold first:mt-0">{children}</h4>,
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="mb-2 list-disc pl-5 last:mb-0">{children}</ul>,
  ol: ({ children }) => <ol className="mb-2 list-decimal pl-5 last:mb-0">{children}</ol>,
  blockquote: ({ children }) => <blockquote className="mb-2 border-l-2 pl-3 text-muted-foreground last:mb-0">{children}</blockquote>,
  a: ({ children, href }) => (
    <a className={LINK} href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
  img: ({ alt, src }) => (
    <a className={LINK} href={typeof src === "string" ? src : undefined} target="_blank" rel="noopener noreferrer">
      {alt || "Image link"}
    </a>
  ),
  // A block's code sits inside `pre`, which sets its look, so only inline code styles itself here.
  pre: ({ children, node }) => (
    // An ```html block can also be seen as a page, on the artifact host (W5).
    <HtmlBlock node={node}>
      {/* A code block can be wider than its slot, so it scrolls by itself, and keyboards need to reach it. */}
      <pre tabIndex={0} className="mb-2 overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs last:mb-0 [&_code]:bg-transparent [&_code]:p-0">
        {children}
      </pre>
    </HtmlBlock>
  ),
  code: ({ children }) => <code className="rounded-sm bg-muted px-1 font-mono text-xs">{children}</code>,
  table: ({ children }) => (
    <div tabIndex={0} className="mb-2 overflow-x-auto last:mb-0">
      <table className="w-full border-collapse text-xs">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border-b px-2 py-1 text-left font-semibold">{children}</th>,
  td: ({ children }) => <td className="border-b px-2 py-1">{children}</td>,
};

const PLUGINS = [remarkGfm];

/** A model's text, formatted as it arrives. It's added without animation, per the plan's motion rule. */
export const StreamingText = memo(function StreamingText({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return (
    <div className="text-sm break-words" aria-busy={streaming}>
      <Markdown remarkPlugins={PLUGINS} components={ELEMENTS}>
        {text}
      </Markdown>
    </div>
  );
});
