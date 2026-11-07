import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRepair, createRepairer, parsePrintedCalls } from "./server.mjs";

const TOOLS = [
  { type: "function", function: { name: "Write", parameters: { type: "object", required: ["file_path", "content"], properties: { file_path: { type: "string" }, content: { type: "string" } } } } },
  { type: "function", function: { name: "Read", parameters: { type: "object", required: ["path"], properties: { path: { type: "string" }, limit: { type: "integer" }, raw: { type: "boolean" }, ids: { type: "array" } } } } },
];
const PRINTED = "<function=Write>\n<parameter=file_path>\n/work/a.txt\n</parameter>\n<parameter=content>\nhi\n</parameter>\n</function>\n</tool_call>";

describe("parsePrintedCalls", () => {
  it("reads a printed call, with the opening tag missing", () => {
    assert.deepEqual(parsePrintedCalls(PRINTED, TOOLS), [{ function: { name: "Write", arguments: { file_path: "/work/a.txt", content: "hi" } } }]);
  });

  it("reads several", () => {
    const calls = parsePrintedCalls(`${PRINTED}\n<function=Read><parameter=path>x</parameter></function>`, TOOLS);
    assert.deepEqual(calls.map((call) => call.function.name), ["Write", "Read"]);
  });

  it("gives arguments the types the tool asks for", () => {
    const [call] = parsePrintedCalls("<function=Read><parameter=path>5</parameter><parameter=limit>5</parameter><parameter=raw>true</parameter><parameter=ids>[1,2]</parameter></function>", TOOLS);
    assert.deepEqual(call.function.arguments, { path: "5", limit: 5, raw: true, ids: [1, 2] });
  });

  it("keeps a file's inner lines exactly", () => {
    const [call] = parsePrintedCalls("<function=Write><parameter=file_path>a</parameter><parameter=content>\n  one\n\n  two\n</parameter></function>", TOOLS);
    assert.equal(call.function.arguments.content, "  one\n\n  two");
  });

  for (const [name, text] of [
    ["a tool the request didn't offer", "<function=Evil><parameter=x>1</parameter></function>"],
    ["a required argument missing", "<function=Write><parameter=file_path>a</parameter></function>"],
    ["text after the call", `${PRINTED} and then some more`],
    ["text inside the call", "<function=Read>look<parameter=path>a</parameter></function>"],
    ["a call that never closes", "<function=Read><parameter=path>a</parameter>"],
    ["a mention in prose", "Use <function=Read> to read things."],
    ["a parameter holding its own closing tag", "<function=Write><parameter=file_path>a</parameter><parameter=content>x</parameter>y</parameter></function>"],
    ["nothing", ""],
  ]) {
    it(`leaves ${name} as text`, () => assert.equal(parsePrintedCalls(text, TOOLS), null));
  }
});

describe("createRepairer", () => {
  const run = (pieces, tools = TOOLS) => {
    const out = [];
    let repaired = 0;
    const feed = createRepairer(tools, (chunk) => out.push(chunk), (count) => (repaired += count));
    pieces.forEach((piece, at) => feed({ model: "m", message: { role: "assistant", content: piece }, done: at === pieces.length - 1 }));
    return {
      out,
      repaired,
      text: out.map((chunk) => chunk.message?.content ?? "").join(""),
      calls: out.flatMap((chunk) => chunk.message?.tool_calls ?? []),
      done: out.filter((chunk) => chunk.done).length,
      last: out.at(-1),
    };
  };

  it("sends the sentence, then makes the call, however the stream is cut", () => {
    const whole = `I'll write it.\n${PRINTED}`;
    for (const size of [1, 3, 7, whole.length]) {
      const pieces = [];
      for (let at = 0; at < whole.length; at += size) pieces.push(whole.slice(at, at + size));
      pieces.push("");
      const { text, calls, done, last, repaired } = run(pieces);
      assert.equal(text.trim(), "I'll write it.", `pieces of ${size}`);
      assert.equal(calls.length, 1);
      assert.equal(done, 1);
      assert.equal(last.done, true);
      assert.equal(repaired, 1);
    }
  });

  it("doesn't change text that holds no call, however it's cut", () => {
    const whole = "A < B, and <function is a word, and so on.";
    for (const size of [1, 4, whole.length]) {
      const pieces = [];
      for (let at = 0; at < whole.length; at += size) pieces.push(whole.slice(at, at + size));
      pieces.push("");
      const { text, calls, done } = run(pieces);
      assert.equal(text, whole);
      assert.equal(calls.length, 0);
      assert.equal(done, 1);
    }
  });

  it("gives back what it held if it wasn't a call after all", () => {
    const whole = "See <function=Read> in the docs.";
    const { text, calls, repaired } = run([whole.slice(0, 10), whole.slice(10), ""]);
    assert.equal(text, whole);
    assert.equal(calls.length, 0);
    assert.equal(repaired, 0);
  });

  it("does the same for a tool that wasn't offered", () => {
    assert.equal(run([PRINTED, ""], TOOLS.slice(1)).calls.length, 0);
    assert.equal(run([PRINTED, ""], TOOLS.slice(1)).text, PRINTED);
  });

  it("passes a real tool call through, after anything held", () => {
    const out = [];
    const feed = createRepairer(TOOLS, (chunk) => out.push(chunk));
    const real = [{ function: { name: "Read", arguments: { path: "a" } } }];
    feed({ message: { role: "assistant", content: "Hi <" }, done: false });
    feed({ message: { role: "assistant", content: "", tool_calls: real }, done: false });
    feed({ message: { role: "assistant", content: "" }, done: true });
    assert.equal(out.map((chunk) => chunk.message.content).join(""), "Hi <");
    assert.deepEqual(out.flatMap((chunk) => chunk.message.tool_calls ?? []), real);
    assert.equal(out.at(-1).done, true);
  });

  it("keeps the final chunk's timings and reason", () => {
    const out = [];
    const feed = createRepairer(TOOLS, (chunk) => out.push(chunk));
    feed({ message: { role: "assistant", content: PRINTED }, done: true, done_reason: "stop", eval_count: 9 });
    assert.deepEqual([out.at(-1).done, out.at(-1).done_reason, out.at(-1).eval_count], [true, "stop", 9]);
  });
});

describe("the service", () => {
  let upstream;
  let repair;
  let base;
  let answer;
  let seen;

  before(async () => {
    upstream = createServer((req, res) => {
      let body = "";
      req.on("data", (part) => (body += part));
      req.on("end", () => {
        seen = { method: req.method, url: req.url, body };
        answer(res);
      });
    });
    await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    repair = createRepair({ upstream: `http://127.0.0.1:${upstream.address().port}`, log: () => {} });
    await new Promise((resolve) => repair.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${repair.address().port}`;
  });
  after(() => {
    repair.closeAllConnections();
    repair.close();
    upstream.closeAllConnections();
    upstream.close();
  });
  beforeEach(() => {
    answer = (res) => res.end('{"ok":true}');
  });

  const chat = (body) => fetch(`${base}/api/chat`, { method: "POST", body: JSON.stringify(body) });
  const lines = (text) => text.trim().split("\n").map((line) => JSON.parse(line));

  it("repairs a stream", async () => {
    answer = (res) => {
      res.write(JSON.stringify({ message: { role: "assistant", content: `Hi.\n${PRINTED.slice(0, 20)}` }, done: false }) + "\n");
      res.write(JSON.stringify({ message: { role: "assistant", content: PRINTED.slice(20) }, done: false }) + "\n");
      res.end(JSON.stringify({ message: { role: "assistant", content: "" }, done: true }) + "\n");
    };
    const got = lines(await (await chat({ model: "m", tools: TOOLS, messages: [] })).text());
    assert.deepEqual(got.flatMap((chunk) => chunk.message.tool_calls ?? []).map((call) => call.function.name), ["Write"]);
    assert.equal(got.map((chunk) => chunk.message.content).join("").trim(), "Hi.");
    assert.equal(got.at(-1).done, true);
    assert.equal(JSON.parse(seen.body).model, "m");
  });

  it("repairs a reply that isn't streamed", async () => {
    answer = (res) => res.end(JSON.stringify({ message: { role: "assistant", content: PRINTED }, done: true }));
    const got = lines(await (await chat({ model: "m", tools: TOOLS, stream: false, messages: [] })).text());
    assert.equal(got.flatMap((chunk) => chunk.message.tool_calls ?? []).length, 1);
  });

  it("doesn't touch a chat that offered no tools", async () => {
    answer = (res) => res.end(JSON.stringify({ message: { role: "assistant", content: PRINTED }, done: true }));
    const got = await (await chat({ model: "m", messages: [] })).json();
    assert.equal(got.message.content, PRINTED);
  });

  it("passes other routes straight through", async () => {
    answer = (res) => res.end('{"models":[]}');
    assert.deepEqual(await (await fetch(`${base}/api/ps`)).json(), { models: [] });
    assert.equal(seen.url, "/api/ps");
  });

  it("passes on Ollama's errors, so the gateway can fall back", async () => {
    answer = (res) => res.writeHead(400, { "content-type": "application/json" }).end('{"error":"no"}');
    const response = await chat({ model: "m", tools: TOOLS, messages: [] });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "no" });
  });

  it("answers 502 when Ollama can't be reached, so the gateway can fall back", async () => {
    const lost = createRepair({ upstream: "http://127.0.0.1:9", log: () => {} });
    await new Promise((resolve) => lost.listen(0, "127.0.0.1", resolve));
    const response = await fetch(`http://127.0.0.1:${lost.address().port}/api/chat`, { method: "POST", body: JSON.stringify({ tools: TOOLS }) });
    assert.equal(response.status, 502);
    await response.text();
    lost.closeAllConnections();
    lost.close();
  });
});
