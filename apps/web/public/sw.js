/*
 * Keeps the app itself on the device, so it opens with no connection. Only the shell: the page, its
 * hashed files and its icons. The API is never touched here: conversations kept for reading offline
 * are in IndexedDB (src/chat/offline-store.ts), and live answers always come from the server.
 */
const SHELL = "warpcore-shell-v1";
const ASSETS = "warpcore-assets-v1";
const KEEP = [SHELL, ASSETS];
const PAGE = "/";

const SCRIPT = /<script\b[^>]*?\bsrc="(\/assets\/[^"]+)"/g;
const LINKED = /<link\b[^>]*?\bhref="(\/assets\/[^"]+)"/g;

/** The hashed files a page names. None means it isn't ours: an expired sign-in returns Access's form. */
const assetsIn = (html) => [...html.matchAll(SCRIPT), ...html.matchAll(LINKED)].map((m) => m[1]);

/**
 * Keeps this page as the one to open offline. A new build lets go of the old build's files; its own
 * lazy files aren't named in the page, so they're kept as they're first used.
 */
async function keepPage(response) {
  const named = assetsIn(await response.clone().text());
  if (named.length === 0) return false;
  const shell = await caches.open(SHELL);
  const before = await shell.match(PAGE);
  const sameBuild = before ? assetsIn(await before.text()).sort().join() === [...named].sort().join() : false;
  await shell.put(PAGE, response.clone());
  const assets = await caches.open(ASSETS);
  if (!sameBuild) {
    const wanted = new Set(named);
    const held = await assets.keys();
    await Promise.all(held.filter((r) => !wanted.has(new URL(r.url).pathname)).map((r) => assets.delete(r)));
  }
  await Promise.all(named.map((path) => assets.match(path).then((hit) => hit ?? assets.add(path))));
  return true;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const response = await fetch(PAGE, { cache: "no-store" });
        if (response.ok) await keepPage(response);
      } catch {
        // Offline while installing. The next page load keeps it instead.
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith("warpcore-") && !KEEP.includes(n)).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

/**
 * The page names what it loaded before this worker was in charge, lazy files included, so they're
 * kept too. Only this build's hashed files, from this origin.
 */
self.addEventListener("message", (event) => {
  const paths = event.data?.type === "keep-assets" && Array.isArray(event.data.paths) ? event.data.paths : [];
  const wanted = paths.filter((p) => typeof p === "string" && /^\/assets\/[\w.-]+$/.test(p));
  if (wanted.length === 0) return;
  event.waitUntil(
    caches.open(ASSETS).then((assets) => Promise.all(wanted.map((path) => assets.match(path).then((hit) => hit ?? assets.add(path).catch(() => {}))))),
  );
});

/** The newest page when there's a connection, so a deploy shows at once; the kept one when there isn't. */
async function page(request) {
  try {
    const response = await fetch(request);
    if (response.ok && (response.headers.get("content-type") ?? "").includes("text/html")) await keepPage(response.clone()).catch(() => {});
    return response;
  } catch {
    const kept = await caches.match(PAGE, { cacheName: SHELL, ignoreVary: true });
    return kept ?? Response.error();
  }
}

/** Hashed, so a kept copy is always right. */
async function asset(request) {
  const assets = await caches.open(ASSETS);
  // Hashed files never vary, and the page's requests carry headers (Origin, for modules) the kept copy
  // was fetched without, so a Vary header mustn't turn a kept file into a miss.
  const kept = await assets.match(request, { ignoreVary: true });
  if (kept) return kept;
  const response = await fetch(request);
  if (response.ok) await assets.put(request, response.clone()).catch(() => {});
  return response;
}

/** Icons and the manifest: the kept copy at once, refreshed behind it. */
async function staticFile(request) {
  const shell = await caches.open(SHELL);
  const kept = await shell.match(request, { ignoreVary: true });
  const fresh = fetch(request)
    .then((response) => {
      if (response.ok) void shell.put(request, response.clone());
      return response;
    })
    .catch(() => kept ?? Response.error());
  return kept ?? fresh;
}

/** Only a page of this app: what a notification holds is still just data. */
const pathIn = (value) => (typeof value === "string" && /^\/(?![/\\])/.test(value) ? value : "/");

/** Something needs the person. Browsers want every push shown, so one that can't be read still says something. */
self.addEventListener("push", (event) => {
  let words = {};
  try {
    words = event.data?.json() ?? {};
  } catch {
    // Not ours to read.
  }
  const text = (value) => (typeof value === "string" ? value : undefined);
  event.waitUntil(
    self.registration.showNotification(text(words.title) ?? "Something needs you", {
      body: text(words.body),
      tag: text(words.tag),
      icon: "/icons/icon-192.png",
      data: { path: pathIn(words.path) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = pathIn(event.notification.data?.path);
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: "window" });
      if (!open) return self.clients.openWindow(path);
      await open.focus();
      return open.navigate(path);
    })(),
  );
});

/** The browser gave this device a new address: the server hears it, or notifications would stop with no word. */
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const answer = await fetch("/api/push");
      const { publicKey } = await answer.json();
      const made = event.newSubscription ?? (await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey }));
      const { endpoint, keys } = made.toJSON();
      await fetch("/api/push/device", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint, keys }) });
    })().catch(() => {}),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // The API is the server's, always. Nothing here pretends to answer for it.
  if (url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") {
    event.respondWith(page(request));
  } else if (url.pathname.startsWith("/assets/")) {
    event.respondWith(asset(request));
  } else if (/^\/(icons\/|favicon\.png$|apple-touch-icon\.png$|manifest\.webmanifest$)/.test(url.pathname)) {
    event.respondWith(staticFile(request));
  }
});
