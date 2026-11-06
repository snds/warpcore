import * as Y from "yjs";

/** Where BlockNote keeps a document, inside its Yjs doc. The web app's editor has to use the same name. */
export const FRAGMENT = "document-store";

/** Attributes holding words people wrote, rather than settings. A diagram's text lives in one. */
const WRITTEN_ATTRIBUTES = ["source"];

function walk(node: Y.XmlFragment | Y.XmlElement | Y.XmlText, into: string[]) {
  if (node instanceof Y.XmlText) {
    // `toString` would include formatting as tags. The delta is just the runs of text.
    const text = (node.toDelta() as { insert?: unknown }[]).map((run) => (typeof run.insert === "string" ? run.insert : "")).join("");
    if (text) into.push(text);
    return;
  }
  if (node instanceof Y.XmlElement) {
    for (const name of WRITTEN_ATTRIBUTES) {
      const value = node.getAttribute(name);
      if (typeof value === "string" && value) into.push(value);
    }
  }
  for (const child of node.toArray()) {
    if (child instanceof Y.XmlText || child instanceof Y.XmlElement || child instanceof Y.XmlFragment) walk(child, into);
  }
}

/** What a document says, as plain text, for search. Yjs's own state is binary, and can't be searched. */
export function textOf(document: Y.Doc): string {
  const parts: string[] = [];
  walk(document.getXmlFragment(FRAGMENT), parts);
  return parts.join("\n");
}

/** The same, from what's stored. */
export function textOfState(state: Uint8Array): string {
  const document = new Y.Doc();
  try {
    Y.applyUpdate(document, state);
    return textOf(document);
  } finally {
    document.destroy();
  }
}
