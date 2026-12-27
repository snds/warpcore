import type { Page } from "@playwright/test";

const NEW_DOC = "99999999-9999-4999-8999-999999999998";

/** Lets New doc make one here: the stand-in keeps it, and forgets it when it's left empty. Call it after `serve`, whose own answers it goes before. */
export async function makesDocs(page: Page) {
  let doc: Record<string, unknown> | null = null;
  await page.route(
    (url) => url.pathname === "/api/docs" || url.pathname === `/api/docs/${NEW_DOC}`,
    (r) => {
      const method = r.request().method();
      const list = new URL(r.request().url()).pathname === "/api/docs";
      if (list && method === "POST") {
        const at = new Date(0).toISOString();
        doc = { id: NEW_DOC, createdAt: at, updatedAt: at, ...r.request().postDataJSON() };
        return r.fulfill({ status: 201, json: { doc } });
      }
      if (list) return r.fallback();
      if (method === "DELETE") {
        doc = null;
        return r.fulfill({ status: 204 });
      }
      if (!doc) return r.fulfill({ status: 404, json: { error: { code: "not_found", message: "That isn't here any more." } } });
      if (method === "PATCH") Object.assign(doc, r.request().postDataJSON());
      return r.fulfill({ json: { doc: { sessionTitle: null, snippet: null, ...doc } } });
    },
  );
}
