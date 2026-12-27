import { describe, expect, it } from "vitest";
import { pathFor, routeFor } from "./route";
import { ROUTE_SAMPLES, routeShape } from "./route-samples";

describe("route samples", () => {
  it("each sample's address reads back as the same place", () => {
    for (const [kind, route] of Object.entries(ROUTE_SAMPLES)) {
      const path = pathFor(route);
      const [pathname, search] = path.split("?");
      expect(routeFor(pathname!, search ? `?${search}` : "").kind, path).toBe(kind);
    }
  });

  it("shapes hide ids and queries", () => {
    expect(routeShape("/tasks/00000000-0000-4000-8000-000000000000/review?x=1")).toBe("/tasks/:id/review");
  });
});
