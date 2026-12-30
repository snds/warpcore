import { describe, expect, it } from "vitest";
import { createAskProvider } from "./one-provider";

const hi = [{ role: "user" as const, content: "hi" }];
const never = new AbortController().signal;
const words = () => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: "hello" } }] })}\n\ndata: [DONE]\n\n`, { headers: { "x-litellm-model-name": "groq/oss" } });

function setup(answer: (key: string) => Response) {
  let made = 0;
  const asked: { key: string; body: Record<string, unknown> }[] = [];
  const ask = createAskProvider({
    url: "http://gateway.test",
    providers: { keyFor: async () => ({ key: `sk-${++made}`, deployments: { general: `dep-${made}` } }) },
    fetchFn: async (_url, init) => {
      const key = new Headers(init?.headers).get("authorization")!.replace("Bearer ", "");
      asked.push({ key, body: JSON.parse(String(init?.body)) });
      return answer(key);
    },
  });
  return { ask, asked, made: () => made };
}

describe("one of the server's providers, asked by name", () => {
  it("is asked with its own key and model, and nobody steps in for it", async () => {
    const { ask, asked, made } = setup(words);
    expect(await ask("groq", "general", hi, never)).toMatchObject({ provider: "groq", model: "groq/oss" });
    await ask("groq", "general", hi, never);
    expect(asked[0]).toMatchObject({ key: "sk-1", body: { model: "dep-1", disable_fallbacks: true } });
    expect(made()).toBe(1);
  });

  it("gets one new key when the old one is refused, and then gives up", async () => {
    const once = setup((key) => (key === "sk-1" ? Response.json({}, { status: 401 }) : words()));
    expect(await once.ask("groq", "general", hi, never)).toMatchObject({ provider: "groq" });
    expect(once.asked.map((it) => it.body.model)).toEqual(["dep-1", "dep-2"]);
    const always = setup(() => Response.json({}, { status: 403 }));
    await expect(always.ask("groq", "general", hi, never)).rejects.toMatchObject({ status: 403 });
    expect(always.made()).toBe(2);
  });

  it("keeps its key when the provider is busy, and has no answer for a job it doesn't do", async () => {
    const busy = setup(() => Response.json({}, { status: 429 }));
    await expect(busy.ask("groq", "general", hi, never)).rejects.toThrow();
    expect(busy.made()).toBe(1);
    const other = setup(words);
    await expect(other.ask("groq", "coding", hi, never)).rejects.toThrow();
    expect(other.asked).toEqual([]);
  });
});
