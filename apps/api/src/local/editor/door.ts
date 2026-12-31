import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type OutgoingHttpHeaders, type Server } from "node:http";
import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { text } from "node:stream/consumers";
import { createDoor, LOCAL_COOKIE } from "../door";
import type { Look } from "./look";

/** The rest of the browser's cookies. The app's own key stays here: an extension could read what the editor is sent. */
const withoutKey = (cookies: string | undefined) =>
  cookies
    ?.split(";")
    .map((it) => it.trim())
    .filter((it) => it && !it.startsWith(`${LOCAL_COOKIE}=`))
    .join("; ");

const onwards = (headers: IncomingHttpHeaders): OutgoingHttpHeaders => {
  const { cookie, ...rest } = headers;
  const kept = withoutKey(cookie);
  return kept ? { ...rest, cookie: kept } : rest;
};

/** Whether a window could show a copy an agent works in. Anything but a plain folder well apart from them counts as one. */
export async function mayHoldCopy(copies: string | null, asked: URLSearchParams): Promise<boolean> {
  if (!copies) return false;
  const folder = asked.get("folder");
  if (!folder || asked.has("workspace")) return true;
  const real = (path: string) => realpath(path).catch(() => resolve(path));
  const [one, other] = await Promise.all([real(folder), real(copies)]);
  const holds = (outer: string, inner: string) => {
    const way = relative(outer, inner);
    return way.split(sep)[0] !== ".." && !isAbsolute(way);
  };
  return holds(one, other) || holds(other, one);
}

/**
 * The editor's own address on this computer: an origin apart from the app's, so nothing in the editor can act as the
 * app. It lets in only the app's window, by the same three checks as the app's own door (../door.ts), and hands what
 * passes to the editor's socket, which only this person's programs can open.
 */
export async function openEditorDoor({ key, appOrigin, look, copies, socket }: { key: string; appOrigin: string; look: Look; copies: string | null; socket: () => string | null }): Promise<{ origin: string; server: Server }> {
  let door: ReturnType<typeof createDoor> | null = null;
  const may = async (req: IncomingMessage): Promise<boolean> => {
    const token = door?.keyFrom(req.headers);
    return token !== undefined && (await door!.verify(token).then(() => true, () => false));
  };

  const server = createServer((req, res) => {
    void may(req).then(async (ok) => {
      if (!ok) return void res.writeHead(403, { "content-type": "text/plain" }).end("Not here.");
      const ours = await look.file(req.url ?? "").catch(() => null);
      if (ours) return void res.writeHead(200, { "content-type": ours.type, "cache-control": "no-cache", "x-content-type-options": "nosniff" }).end(ours.body);
      const to = socket();
      if (!to) return void res.writeHead(503, { "content-type": "text/plain" }).end("Closed.");
      const asked = new URL(req.url ?? "/", "http://editor");
      const page = req.method === "GET" && asked.pathname === "/";
      const headers = onwards(req.headers);
      // Read here before it goes on, so it comes as plain text, and whole.
      if (page) for (const name of ["accept-encoding", "if-none-match", "if-modified-since"]) delete headers[name];
      const on = request({ socketPath: to, method: req.method, path: req.url, headers }, (back) => {
        const policy = [back.headers["content-security-policy"] ?? []].flat();
        // Only the app shows it in a frame, and the editor its own parts.
        const sent = { ...back.headers, "content-security-policy": [...policy, `frame-ancestors 'self' ${appOrigin}`].join(", ") };
        back.on("error", () => res.destroy());
        if (!page || back.statusCode !== 200) return void back.pipe(res.writeHead(back.statusCode ?? 502, sent));
        const { "content-length": _length, etag: _etag, ...rest } = sent;
        void text(back)
          .then(async (html) => look.page(html, { dark: asked.searchParams.get("look") === "dark", app: appOrigin, copy: await mayHoldCopy(copies, asked.searchParams) }))
          .then((html) => res.writeHead(200, { ...rest, "cache-control": "no-store" }).end(html))
          .catch(() => res.destroy());
      });
      on.on("error", () => (res.headersSent ? res.destroy() : res.writeHead(502, { "content-type": "text/plain" }).end("Closed.")));
      res.on("close", () => on.destroy());
      req.pipe(on);
    });
  });

  server.on("upgrade", (req: IncomingMessage, client: Duplex, head: Buffer) => {
    client.on("error", () => client.destroy());
    void may(req).then((ok) => {
      const to = socket();
      if (!ok || !to) return void client.end(`HTTP/1.1 ${ok ? "503 Closed" : "403 Forbidden"}\r\nConnection: close\r\n\r\n`);
      const on = request({ socketPath: to, method: req.method, path: req.url, headers: onwards(req.headers) });
      on.on("upgrade", (back, editor, first) => {
        const lines = back.rawHeaders.flatMap((name, i, all) => (i % 2 ? [] : [`${name}: ${all[i + 1]}`]));
        client.write(`HTTP/1.1 101 Switching Protocols\r\n${lines.join("\r\n")}\r\n\r\n`);
        if (first.length) client.write(first);
        if (head.length) editor.write(head);
        editor.on("error", () => client.destroy()).on("close", () => client.destroy());
        client.on("close", () => editor.destroy());
        editor.pipe(client).pipe(editor);
      });
      // It answered, but not with a live connection.
      on.on("response", () => client.destroy());
      on.on("error", () => client.destroy());
      on.end();
    });
  });

  await new Promise<void>((done, failed) => server.once("error", failed).listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  door = createDoor({ key, port });
  return { origin: `http://127.0.0.1:${port}`, server: server.unref() };
}
