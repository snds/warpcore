const TYPES = { md: "text/markdown", html: "text/html", patch: "text/x-diff" } as const;

/** Saves text as a file on the person's device, named after what it is. */
export function saveFile(name: string, kind: keyof typeof TYPES, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: TYPES[kind] }));
  const link = document.createElement("a");
  link.href = url;
  // Letters of any script stay; what a file's name can't hold doesn't.
  link.download = `${name.replace(/[^\p{L}\p{N}_.-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "file"}.${kind}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
