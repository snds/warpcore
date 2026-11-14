import { useEffect, useId, useState } from "react";
import { createReactBlockSpec } from "@blocknote/react";
import { Button, Icon, Textarea } from "@unicron/ui";
import { toHex } from "../theme";

export const STARTING_DIAGRAM = "flowchart TD\n  A[Start] --> B[Finish]";

/** How long after typing stops a diagram redraws, so each key doesn't flash an error from half a line. */
const REDRAW_MS = 300;

/** Mermaid's theme variables, each from the Unicron role that does the same job on the page. */
const DIAGRAM_ROLES = {
  background: "--surface-ground",
  mainBkg: "--surface-raised",
  primaryColor: "--surface-raised",
  primaryBorderColor: "--line-rule",
  primaryTextColor: "--text-body",
  secondaryColor: "--primary-soft",
  secondaryBorderColor: "--line-rule",
  secondaryTextColor: "--text-body",
  tertiaryColor: "--surface-ground",
  tertiaryBorderColor: "--line-rule",
  tertiaryTextColor: "--text-body",
  textColor: "--text-body",
  lineColor: "--text-label",
  edgeLabelBackground: "--surface-ground",
  clusterBkg: "--surface-ground",
  clusterBorder: "--line-rule",
  noteBkgColor: "--primary-soft",
  noteBorderColor: "--line-rule",
  noteTextColor: "--text-body",
  actorBkg: "--surface-raised",
  actorBorder: "--line-rule",
  actorTextColor: "--text-body",
  actorLineColor: "--text-label",
  signalColor: "--text-label",
  signalTextColor: "--text-body",
  labelBoxBkgColor: "--surface-raised",
  labelBoxBorderColor: "--line-rule",
  labelTextColor: "--text-body",
  loopTextColor: "--text-body",
  activationBkgColor: "--primary-soft",
  activationBorderColor: "--line-rule",
} as const;

/**
 * The diagram's colours and type, read from Unicron's roles as the page has them now, so a diagram
 * follows Warpcore's theme on either ground. Mermaid reads plain hex only, so each colour is converted.
 * Null where the roles can't be read (no stylesheet): Mermaid's own theme stands in.
 */
function diagramTheme(): Record<string, string> | null {
  const style = getComputedStyle(document.documentElement);
  const theme: Record<string, string> = {};
  for (const [variable, role] of Object.entries(DIAGRAM_ROLES)) {
    const color = style.getPropertyValue(role).trim();
    if (!color) return null;
    theme[variable] = toHex(color);
  }
  const family = style.getPropertyValue("--font-sans").trim();
  if (family) theme.fontFamily = family;
  return theme;
}

/**
 * Text to a drawing. `strict` has Mermaid clean what it produces, which matters more once agents can
 * write diagrams (W3). It's loaded on the first diagram, as it's large and most canvases won't have one.
 */
async function draw(id: string, source: string, dark: boolean) {
  const { default: mermaid } = await import("mermaid");
  const roles = diagramTheme();
  mermaid.initialize(
    roles
      ? { startOnLoad: false, securityLevel: "strict", theme: "base", themeVariables: { darkMode: dark, ...roles } }
      : { startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "neutral" },
  );
  // Parsing first, because a failed render leaves its error drawing behind in the page.
  await mermaid.parse(source);
  const { svg } = await mermaid.render(id, source);
  return svg;
}

function Diagram({ source, editable, onChange }: { source: string; editable: boolean; onChange: (source: string) => void }) {
  const id = `mermaid-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [svg, setSvg] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const dark = document.documentElement.classList.contains("dark");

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
          if (current) setProblem("This diagram can't be drawn yet. Check its text.");
        },
      );
    }, REDRAW_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [dark, id, source]);

  return (
    <div data-testid="mermaid-block" className="flex w-full flex-col gap-2 rounded-lg border p-2">
      {/* Mermaid's own output, cleaned by its strict mode above. An image would lose its text for screen readers. */}
      <div role="img" aria-label="Diagram" className="overflow-x-auto *:mx-auto" dangerouslySetInnerHTML={{ __html: svg }} />
      {problem && (
        <p role="status" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      {editing && <Textarea aria-label="Diagram text" rows={5} value={source} onChange={(e) => onChange(e.target.value)} />}
      {editable && (
        <div className="self-end">
          <Button variant="ghost" size="sm" onClick={() => setEditing((on) => !on)}>
            <Icon name={editing ? "checkmark" : "edit"} data-icon="inline-start" />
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
