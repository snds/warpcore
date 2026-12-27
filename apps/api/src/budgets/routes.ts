import type { ApiError } from "@warpcore/contracts";
import { Budgets, NextBudgetQuery } from "@warpcore/contracts/budgets";
import { Hono } from "hono";
import type { AccessVariables } from "../access";
import type { BudgetService } from "./service";

/** GET and PUT /api/budgets, and GET /api/budgets/next. A server has caps on its gateway instead, so there it answers that there are none. */
export function budgetRoutes(budgets: BudgetService | null) {
  const app = new Hono<{ Variables: AccessVariables }>();
  const none: ApiError = { error: { code: "not_found", message: "Budgets work in the desktop app." } };

  app.get("/", async (c) => (budgets ? c.json(await budgets.get(c.get("identity").sub)) : c.json(none, 404)));

  app.put("/", async (c) => {
    if (!budgets) return c.json(none, 404);
    const body = Budgets.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "A budget needs a name, an agent and a limit." } }, 400);
    return c.json(await budgets.put(c.get("identity").sub, body.data));
  });

  app.get("/next", async (c) => {
    if (!budgets) return c.json(none, 404);
    const query = NextBudgetQuery.safeParse(c.req.query());
    if (!query.success) return c.json<ApiError>({ error: { code: "invalid_request", message: "`alias` says which job." } }, 400);
    const { alias, projectId, budgetId, repo } = query.data;
    return c.json(await budgets.next(c.get("identity").sub, { alias, use: "chats", projectId: projectId ?? null, picked: budgetId ?? null, repo: repo === "true" }));
  });
  return app;
}
