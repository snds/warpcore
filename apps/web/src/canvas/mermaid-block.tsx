import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createReactBlockSpec } from "@blocknote/react";
import { Button, TextField } from "@unicron/ui";
import { toHex } from "../theme";

export const STARTING_DIAGRAM = "flowchart TD\n  A[Start] --> B[Finish]";

/** How long after typing stops a diagram redraws, so each key doesn't flash an error from half a line. */
const REDRAW_MS = 300;

/**
 * Warpcore's diagram theme (U-17, and the drawing Chat workspace 06 shows): Mermaid's theme
 * variables, each from the Unicron role that does the same job on the page. Boxes are the raised
 * surface with a 1px rule; lifelines are the rule; a sequence's arrows are the primary fill, as
 * drawn; every other line is the label ink. Nothing here is a colour of its own.
 */
const DIAGRAM_ROLES = {
  background: "--surface-ground",
  mainBkg: "--surface-raised",
  primaryColor: "--surface-raised",
  primaryBorderColor: "--line-rule",
  primaryTextColor: "--text-body",
  secondaryColor: "--surface-raised",
  secondaryBorderColor: "--line-rule",
  secondaryTextColor: "--text-body",
  tertiaryColor: "--surface-ground",
  tertiaryBorderColor: "--line-rule",
  tertiaryTextColor: "--text-body",
  nodeBorder: "--line-rule",
  textColor: "--text-body",
  titleColor: "--text-body",
  lineColor: "--text-label",
  edgeLabelBackground: "--surface-ground",
  clusterBkg: "--surface-ground",
  clusterBorder: "--line-rule",
  noteBkgColor: "--surface-raised",
  noteBorderColor: "--line-rule",
  noteTextColor: "--text-body",
  actorBkg: "--surface-raised",
  actorBorder: "--line-rule",
  actorTextColor: "--text-body",
  actorLineColor: "--line-rule",
  signalColor: "--primary-fill",
  signalTextColor: "--text-body",
  labelBoxBkgColor: "--surface-raised",
  labelBoxBorderColor: "--line-rule",
  labelTextColor: "--text-body",
  loopTextColor: "--text-body",
  activationBkgColor: "--primary-soft",
  activationBorderColor: "--line-rule",
  sequenceNumberColor: "--primary-on-fill",
} as const;

/** A type role's size in pixels, which is what Mermaid measures text with. */
function rolePx(style: CSSStyleDeclaration, role: string) {
  const size = style.getPropertyValue(`--type-${role}-size`).trim();
  const root = parseFloat(style.fontSize) || 16;
  const value = parseFloat(size);
  if (!value) return undefined;
  return size.endsWith("rem") ? value * root : value;
}

/**
 * The diagram's colours and type, read from Unicron's roles as the page has them now, so a diagram
 * follows Warpcore's theme on either ground. Mermaid reads plain hex only, so each colour is converted.
 * Labels on arrows are mono at the meta role, boxes sans at the ui role, as Chat workspace 06 draws them.
 * Null where the roles can't be read (no stylesheet): Mermaid's own theme stands in.
 */
function diagramTheme() {
  const style = getComputedStyle(document.documentElement);
  const colors: Record<string, string> = {};
  for (const [variable, role] of Object.entries(DIAGRAM_ROLES)) {
    const color = style.getPropertyValue(role).trim();
    if (!color) return null;
    colors[variable] = toHex(color);
  }
  const sans = style.getPropertyValue("--font-sans").trim() || undefined;
  const mono = style.getPropertyValue("--font-mono").trim() || sans;
  const ui = rolePx(style, "ui");
  const meta = rolePx(style, "meta");
  // Mermaid measures every label in its one font family, so that is the mono (the widest), and the
  // boxes' names are set back to sans in its theme CSS: measured wide, drawn narrower, they always fit.
  const themeCSS = [
    sans && `.actor, text.actor > tspan, .nodeLabel, .cluster-label, .titleText { font-family: ${sans}; }`,
    "rect.actor, rect.note, rect.labelBox, .node rect, .cluster rect { rx: 0; ry: 0; filter: none; }",
  ]
    .filter(Boolean)
    .join("\n");
  return {
    themeCSS,
    themeVariables: { ...colors, ...(mono && { fontFamily: mono }), ...(ui && { fontSize: `${ui}px` }) },
    sequence: {
      mirrorActors: false,
      messageAlign: "left" as const,
      ...(ui && { actorFontSize: ui }),
      ...(meta && { messageFontSize: meta, noteFontSize: meta }),
    },
  };
}

/**
 * Text to a drawing. `strict` has Mermaid clean what it produces, which matters more once agents can
 * write diagrams (W3). It's loaded on the first diagram, as it's large and most canvases won't have one.
 */
async function draw(id: string, source: string, dark: boolean) {
  const { default: mermaid } = await import("mermaid");
  const theme = diagramTheme();
  mermaid.initialize(
    theme
      ? {
          startOnLoad: false,
          securityLevel: "strict",
          theme: "base",
          themeCSS: theme.themeCSS,
          themeVariables: { darkMode: dark, ...theme.themeVariables },
          sequence: theme.sequence,
        }
      : { startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "neutral" },
  );
  // Parsing first, because a failed render leaves its error drawing behind in the page.
  await mermaid.parse(source);
  const { svg } = await mermaid.render(id, source);
  return svg;
}

/** Graphite or stone, as <html> has it now: a diagram redraws when the ground changes. */
function useDarkGround() {
  return useSyncExternalStore(
    (changed) => {
      const watch = new MutationObserver(changed);
      watch.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
      return () => watch.disconnect();
    },
    () => document.documentElement.classList.contains("dark"),
  );
}

function Diagram({ source, editable, onChange }: { source: string; editable: boolean; onChange: (source: string) => void }) {
  const id = `mermaid-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [svg, setSvg] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const dark = useDarkGround();

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      draw(id, source, dark).then(
        (drawn) => {
          if (!current) return;
          setSvg(drawn);
          setProblem(null);
        },
        () => {
          // The last good drawing stays; this line says why it hasn't changed.
          if (current) setProblem("This diagram can't be drawn yet. Check its text.");
        },
      );
    }, REDRAW_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [dark, id, source]);

  // Leaving the field, by Done or Escape, puts focus back on the button that opened it.
  const leave = () => {
    setEditing(false);
    requestAnimationFrame(() => toggle.current?.focus());
  };

  return (
    <div data-testid="mermaid-block" className="rule-box flex w-full flex-col gap-4 p-4">
      {/* Mermaid's own output, cleaned by its strict mode above. An image would lose its text for screen readers. */}
      {svg && <div role="img" aria-label="Diagram" className="overflow-x-auto *:mx-auto" dangerouslySetInnerHTML={{ __html: svg }} />}
      {problem && (
        // A div, not a p: BlockNote sizes every p in a doc as body text.
        <div role="status" className="type-meta text-critical-text">
          {problem}
        </div>
      )}
      {editing && (
        <TextField
          multiline
          minRows={5}
          label="Diagram text"
          spellCheck={false}
          autoFocus
          value={source}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            e.stopPropagation();
            leave();
          }}
        />
      )}
      {editable && (
        <div className="flex justify-end">
          <Button ref={toggle} variant="ghost" size="sm" onClick={() => (editing ? leave() : setEditing(true))}>
            {editing ? "Done" : "Edit diagram"}
          </Button>
        </div>
      )}
    </div>
  );
}

export const createMermaidBlock = createReactBlockSpec(
  {
    type: "mermaid",
    propSchema: { source: { default: STARTING_DIAGRAM } },
    content: "none",
  },
  {
    render: ({ block, editor }) => (
      <Diagram source={block.props.source} editable={editor.isEditable} onChange={(source) => editor.updateBlock(block, { props: { source } })} />
    ),
    // In this form it survives being copied out, or added to a message as Markdown.
    toExternalHTML: ({ block }) => (
      <pre>
        <code className="language-mermaid">{block.props.source}</code>
      </pre>
    ),
  },
);
