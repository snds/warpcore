import { useEffect, useId, useState } from "react";
import { createReactBlockSpec } from "@blocknote/react";
import { Button, Icon, Textarea } from "@unicron/ui";

export const STARTING_DIAGRAM = "flowchart TD\n  A[Start] --> B[Finish]";

/** How long after typing stops a diagram redraws, so each key doesn't flash an error from half a line. */
const REDRAW_MS = 300;

/**
 * Text to a drawing. `strict` has Mermaid clean what it produces, which matters more once agents can
 * write diagrams (W3). It's loaded on the first diagram, as it's large and most canvases won't have one.
 */
async function draw(id: string, source: string, dark: boolean) {
  const { default: mermaid } = await import("mermaid");
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "neutral" });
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
            <Icon name={editing ? "check" : "edit"} data-icon="inline-start" />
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
