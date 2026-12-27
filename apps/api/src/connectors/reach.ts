import { lookup as resolve } from "node:dns";
import { BlockList, isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";
import { AppAddress } from "@warpcore/contracts/connected-apps";

/** Addresses that belong to this server or its network. An added app must never be a way into them. */
const inside = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const) inside.addSubnet(net, bits, "ipv4");
// On the internet, IPv6 addresses are all in 2000::/3. These parts of it carry an IPv4 address or are examples.
for (const [net, bits] of [["2001::", 32], ["2001:db8::", 32], ["2002::", 16]] as const) inside.addSubnet(net, bits, "ipv6");
const internet = new BlockList();
internet.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !inside.check(address, "ipv4");
  return family === 6 && internet.check(address, "ipv6") && !inside.check(address, "ipv6");
}

type Found = { address: string; family: number }[];
type Lookup = (host: string, options: { all: true }, done: (err: Error | null, found: Found) => void) => void;

/**
 * Checked where the connection is made, on the very address it uses, so a name can't pass a check and then point
 * somewhere else.
 */
export function publicLookup(find: Lookup = resolve as unknown as Lookup) {
  return (host: string, options: { all?: boolean }, done: (err: Error | null, address?: string | Found, family?: number) => void) =>
    find(host, { all: true }, (err, found) => {
      if (err) return done(err);
      if (found.length === 0 || !found.every((one) => isPublicAddress(one.address))) return done(new Error("That address is inside this server's network."));
      if (options.all) return done(null, found);
      done(null, found[0]!.address, found[0]!.family);
    });
}

/** The most one answer may weigh, so an app can't fill this server's memory. */
export const MAX_ANSWER_BYTES = 8 * 1024 * 1024;

function capped(response: Response): Response {
  if (!response.body) return response;
  let left = MAX_ANSWER_BYTES;
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        left -= chunk.byteLength;
        if (left < 0) controller.error(new Error("The app's answer was too large."));
        else controller.enqueue(chunk);
      },
    }),
  );
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

/** `fetch` for added apps and their sign-in servers, whose addresses come from outside: https and the internet only. */
export function outsideFetch(send?: typeof fetch): typeof fetch {
  const agent = send ? null : new Agent({ connect: { lookup: publicLookup() as never, timeout: 10_000 }, headersTimeout: 60_000 });
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    // The query is the sign-in's own. The rest is held to what a person may type.
    if (!AppAddress.safeParse(url.origin).success || url.username || url.password) throw new Error("Only https addresses on the internet can be used.");
    const options = { ...init, redirect: init?.redirect === "manual" ? "manual" : "error" } as RequestInit;
    const response = send ? await send(url, options) : ((await undiciFetch(url, { ...options, dispatcher: agent! } as never)) as unknown as Response);
    return capped(response);
  }) as typeof fetch;
}
