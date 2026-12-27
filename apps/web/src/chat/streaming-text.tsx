import { memo, useMemo, type ReactNode } from "react";
import Markdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock, Prose, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@unicron/ui";
import { HtmlBlock } from "../artifacts/html-block";

/** The part of the syntax tree this reads and reshapes. */
type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

/** Blocks that are Unicron parts of their own, drawn beside the reply's text rather than inside it. */
const OWN_BLOCKS = new Set(["pre", "table"]);

/**
 * Splits a reply into runs of text (each one `Prose`) and the blocks between them (`CodeBlock`,
 * `Table`), as Unicron lays them out: Prose styles plain elements, and a block with its own box sits
 * beside it, not in it. Only the reply's top level is split; the marks are hast properties, which
 * Markdown can't write, because raw HTML is never rendered.
 */
function splitBlocks() {
  return (tree: HastNode) => {
    const out: HastNode[] = [];
    let run: HastNode | null = null;
    for (const child of tree.children ?? []) {
      if (child.type === "element" && child.tagName && OWN_BLOCKS.has(child.tagName)) {
        run = null;
        child.properties = { ...child.properties, dataBlock: "" };
        out.push(child);
      } else if (child.type === "text" && !child.value?.trim()) {
        run?.children?.push(child);
      } else {
        if (!run) {
          run = { type: "element", tagName: "div", properties: { dataProse: "" }, children: [] };
          out.push(run);
        }
        run.children!.push(child);
      }
    }
    tree.children = out;
    // Each fenced html block's place in the reply, from 1, as `?beside=page:<seq>.<n>` counts it.
    let n = 0;
    const number = (node: HastNode) => {
      if (node.type === "element" && node.tagName === "pre") {
        const code = node.children?.find((child) => child.type === "element" && child.tagName === "code");
        const classes = code?.properties?.className;
        if (Array.isArray(classes) && classes.includes("language-html")) node.properties = { ...node.properties, dataHtml: ++n };
        return;
      }
      node.children?.forEach(number);
    };
    tree.children.forEach(number);
  };
}

function text(node: HastNode | undefined): string {
  if (!node) return "";
  return node.type === "text" ? (node.value ?? "") : (node.children ?? []).map(text).join("");
}

/** A fenced block's code and its language, from `pre > code.language-ts`. */
function codeOf(pre: HastNode | undefined) {
  const code = pre?.children?.find((child) => child.type === "element" && child.tagName === "code");
  const classes = code?.properties?.className;
  const language = Array.isArray(classes) ? classes.find((c): c is string => typeof c === "string" && c.startsWith("language-"))?.slice("language-".length) : undefined;
  return { code: text(code).replace(/\n$/, ""), language };
}

const own = (node: unknown) => (node as HastNode | undefined)?.properties?.dataBlock !== undefined;

/**
 * A reply's headings sit under the chat's own, so each is read a few levels down; Prose still draws
 * them by their tag (h1 lead, h2 and h3 subtitle, h4 and bold in the strong weight).
 */
const heading = (Tag: "h1" | "h2" | "h3" | "h4" | "h5" | "h6", level: number) =>
  function Heading({ children }: { children?: ReactNode }) {
    return <Tag aria-level={level}>{children}</Tag>;
  };

/**
 * What a model wrote, on Unicron's Prose in the response role. A model's text is untrusted, so
 * react-markdown's refusal of raw HTML and script links stays on. Images become links: loading one
 * fetches whatever address the text names, and that address could carry the conversation away in
 * its query string. Links open apart from the app.
 */
const ELEMENTS: Components = {
  div: ({ node, children }) => ((node as HastNode | undefined)?.properties?.dataProse !== undefined ? <Prose variant="response">{children}</Prose> : <div>{children}</div>),
  h1: heading("h1", 3),
  h2: heading("h2", 3),
  h3: heading("h3", 4),
  h4: heading("h4", 4),
  h5: heading("h5", 4),
  h6: heading("h6", 4),
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
  img: ({ alt, src }) => (
    <a href={typeof src === "string" ? src : undefined} target="_blank" rel="noopener noreferrer">
      {alt || "Image link"}
    </a>
  ),
  pre: ({ node, children }) => {
    // Inside a list or a quote, Prose draws the block itself; it still scrolls, so a keyboard reaches it.
    if (!own(node)) return <pre tabIndex={0}>{children}</pre>;
    const { code, language } = codeOf(node as HastNode);
    return (
      // An ```html block is an Artifact Card that opens the page beside the chat (U-10).
      <HtmlBlock node={node as HastNode}>
        <CodeBlock code={code} language={language} />
      </HtmlBlock>
    );
  },
  table: ({ children }) => <Table>{children}</Table>,
  thead: ({ children }) => <TableHeader>{children}</TableHeader>,
  tbody: ({ children }) => <TableBody>{children}</TableBody>,
  tr: ({ children }) => <TableRow>{children}</TableRow>,
  th: ({ children }) => <TableHead>{children}</TableHead>,
  td: ({ children }) => <TableCell>{children}</TableCell>,
};

const REMARK = [remarkGfm];
const REHYPE = [splitBlocks];

/**
 * A model's text, formatted as it arrives: runs of Prose, with code and tables as their own blocks,
 * 24 apart (the response role's block gap). It's added without animation, per the plan's motion rule.
 */
export const StreamingText = memo(function StreamingText({ text, remark, elements }: { text: string; /** More syntax to read, and how to draw it (a note's `[[links]]`). Keep both stable between renders. */ remark?: Options["remarkPlugins"]; elements?: Components }) {
  const plugins = useMemo(() => (remark ? [...REMARK, ...remark] : REMARK), [remark]);
  const components = useMemo(() => (elements ? { ...ELEMENTS, ...elements } : ELEMENTS), [elements]);
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Markdown remarkPlugins={plugins} rehypePlugins={REHYPE} components={components}>
        {text}
      </Markdown>
    </div>
  );
});
