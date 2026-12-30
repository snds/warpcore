const escaped = (text: string) => text.replace(/[&<>"]/g, (it) => `&#${it.charCodeAt(0)};`);

/** What the person's browser shows after a sign-in that began in Warpcore. It says whether it worked, and `why` not. */
export function signedInPage(done: boolean, backTo?: string, why?: string): string {
  const [title, line] = done ? ["You're signed in", "You can go back to Warpcore."] : ["That sign-in didn't finish", escaped(why ?? "Go back to Warpcore and try again.")];
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>${title}</title><body style="font: 16px/1.5 system-ui; display: grid; place-content: center; min-height: 90vh; text-align: center"><h1 style="font-size: 22px; margin: 0">${title}</h1><p>${line}</p>${backTo ? `<p><a href="${backTo}">Back to Settings</a></p>` : ""}</body></html>`;
}
