// Sits between the gateway and Ollama, and repairs one bug: Ollama's qwen3-coder parser only recognises
// a tool call that begins with <tool_call>, and the model sometimes leaves that tag out after a sentence
// of text. The call then arrives as plain text, nothing runs, and the engine thinks it's finished.
// https://github.com/ollama/ollama/issues/16686. Delete this service once that's fixed.
//
// Only text that's a complete, well-formed call to a tool the request offered, at the very end of the
// reply, becomes a tool call. Anything else goes through untouched. A repaired call has no more authority
// than any other from the same model. No dependencies, and no logging of content.
import { createServer, request as httpRequest } from "node:http";
import { pathToFileURL } from "node:url";

const MAX_REQUEST_BYTES = 64 * 1024 * 1024;
const OPEN = "<function=";
const FUNCTION = /<function=([^>\s]+)>([\s\S]*?)<\/function>/g;
const PARAMETER = /<parameter=([^>\s]+)>\n?([\s\S]*?)\n?<\/parameter>/g;

/** How much of the end of `text` could be the start of OPEN, so it isn't sent until that's known. */
function partialOpen(text) {
  for (let length = Math.min(OPEN.length - 1, text.length); length > 0; length--) {
    if (OPEN.startsWith(text.slice(-length))) return length;
  }
  return 0;
}

function coerce(value, schema) {
  const type = schema?.type;
  if (type === "number" || type === "integer" || type === "boolean" || type === "array" || type === "object") {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  return value;
}

/** The tool calls in `text`, or null unless all of it is exactly that. */
export function parsePrintedCalls(text, tools) {
  const offered = new Map((tools ?? []).map((tool) => [tool.function?.name, tool.function?.parameters]));
  const calls = [];
  const left = text.replace(FUNCTION, (_, name, body) => {
    const schema = offered.get(name);
    const args = {};
    const rest = body.replace(PARAMETER, (__, key, value) => {
      args[key] = coerce(value, schema?.properties?.[key]);
      return "";
    });
    calls.push({ name, args, valid: offered.has(name) && rest.trim() === "" && (schema?.required ?? []).every((key) => key in args) });
    return "";
  });
  if (calls.length === 0 || !calls.every((call) => call.valid)) return null;
  if (left.replace(/<\/?tool_call>/g, "").trim() !== "") return null;
  return calls.map(({ name, args }) => ({ function: { name, arguments: args } }));
}

/** Holds back what might be a printed call until the reply ends. `emit` gets Ollama's own chunks. */
export function createRepairer(tools, emit, onRepair = () => {}) {
  let held = "";
  let holding = false;
  const send = (chunk, content) => emit({ ...chunk, message: { ...chunk.message, content } });

  return (chunk) => {
    const content = chunk.message?.content ?? "";
    if (!chunk.message || chunk.message.tool_calls?.length) {
      // A real call, or nothing to look at. What was held goes first, in order.
      if (held) send({ ...chunk, done: false, message: { role: chunk.message?.role ?? "assistant" } }, held);
      held = "";
      holding = false;
      emit(chunk);
      return;
    }
    held += content;
    if (!holding) {
      const at = held.indexOf(OPEN);
      if (at >= 0) {
        holding = true;
        if (at > 0) send({ ...chunk, done: false }, held.slice(0, at));
        held = held.slice(at);
      } else {
        const keep = partialOpen(held);
        const ready = held.slice(0, held.length - keep);
        held = held.slice(held.length - keep);
        if (ready || chunk.done) send(chunk.done ? { ...chunk, done: false } : chunk, ready);
      }
    }
    if (!chunk.done) return;
    const calls = holding ? parsePrintedCalls(held, tools) : null;
    if (calls) {
      onRepair(calls.length);
      emit({ ...chunk, done: false, message: { role: chunk.message.role, content: "", tool_calls: calls } });
      emit({ ...chunk, message: { role: chunk.message.role, content: "" } });
    } else {
      send(chunk, held);
    }
    held = "";
    holding = false;
  };
}

export function createRepair({ upstream, log = (line) => console.log(JSON.stringify(line)) }) {
  const target = new URL(upstream);

  const forward = (req, res, body, onAnswer) => {
    const headers = { ...req.headers, host: target.host };
    if (body) headers["content-length"] = String(body.length);
    const onward = httpRequest({ hostname: target.hostname, port: target.port, method: req.method, path: req.url, headers }, onAnswer);
    onward.on("error", () => {
      if (res.headersSent) res.destroy();
      else res.writeHead(502, { "content-type": "application/json" }).end('{"error":"ollama unreachable"}');
    });
    res.on("close", () => onward.destroy());
    if (body) onward.end(body);
    else req.pipe(onward);
  };

  const pipe = (res) => (answer) => {
    res.writeHead(answer.statusCode ?? 502, answer.headers);
    answer.pipe(res);
  };

  const server = createServer((req, res) => {
    if (req.method !== "POST" || new URL(req.url, "http://x").pathname !== "/api/chat") return forward(req, res, null, pipe(res));

    const parts = [];
    let size = 0;
    req.on("data", (part) => {
      size += part.length;
      if (size > MAX_REQUEST_BYTES) {
        res.writeHead(413).end();
        req.destroy();
      } else parts.push(part);
    });
    req.on("end", () => {
      const body = Buffer.concat(parts);
      let tools = null;
      try {
        tools = JSON.parse(body.toString("utf8")).tools;
      } catch {
        // Not ours to judge. Ollama will say what's wrong with it.
      }
      if (!tools?.length) return forward(req, res, body, pipe(res));

      forward(req, res, body, (answer) => {
        if (answer.statusCode !== 200) return pipe(res)(answer);
        const { "content-length": _dropped, ...headers } = answer.headers;
        res.writeHead(200, headers);
        const repair = createRepairer(tools, (chunk) => res.write(JSON.stringify(chunk) + "\n"), (count) => log({ event: "repaired", calls: count }));
        let buffered = "";
        answer.setEncoding("utf8");
        answer.on("data", (text) => {
          buffered += text;
          for (let at = buffered.indexOf("\n"); at >= 0; at = buffered.indexOf("\n")) {
            const line = buffered.slice(0, at).trim();
            buffered = buffered.slice(at + 1);
            if (line) repair(JSON.parse(line));
          }
        });
        answer.on("end", () => {
          // A reply with `stream: false` has no line ending.
          if (buffered.trim()) repair(JSON.parse(buffered));
          res.end();
        });
        answer.on("error", () => res.destroy());
      });
    });
  });
  // A cold model can take minutes to answer, and Ollama's own limits are the ones that count.
  server.requestTimeout = 0;
  server.headersTimeout = 0;
  server.timeout = 0;
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (!process.env.OLLAMA_UPSTREAM) throw new Error("OLLAMA_UPSTREAM is required");
  createRepair({ upstream: process.env.OLLAMA_UPSTREAM }).listen(Number(process.env.PORT ?? 11500), "0.0.0.0");
}
