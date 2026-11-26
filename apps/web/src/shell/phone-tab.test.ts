import { describe, expect, it } from "vitest";
import { routeFor } from "../chat/route";
import { phoneProject, phoneTab } from "./phone-chrome";

const ID = "11111111-1111-4111-8111-111111111111";

describe("phoneTab", () => {
  it("puts each place under its tab", () => {
    expect(phoneTab(routeFor("/"), false)).toBe("home");
    expect(phoneTab(routeFor("/tasks"), false)).toBe("home");
    expect(phoneTab(routeFor(`/tasks/${ID}`), false)).toBe("home");
    expect(phoneTab(routeFor("/projects"), false)).toBe("projects");
    expect(phoneTab(routeFor(`/projects/${ID}`), false)).toBe("projects");
    expect(phoneTab(routeFor("/docs"), false)).toBe("projects");
    expect(phoneTab(routeFor("/chats"), false)).toBe("chats");
    expect(phoneTab(routeFor("/new"), false)).toBe("chats");
    expect(phoneTab(routeFor("/automations"), false)).toBe("automations");
  });
  it("puts a chat in a project under Projects, any other chat under Chats", () => {
    expect(phoneTab(routeFor(`/c/${ID}`), true)).toBe("projects");
    expect(phoneTab(routeFor(`/c/${ID}`), false)).toBe("chats");
  });
  it("puts Search, Spend and Settings under none", () => {
    for (const path of ["/search", "/spend", "/settings"]) expect(phoneTab(routeFor(path), false)).toBeNull();
  });
});

describe("phoneProject", () => {
  it("gives a project's page and its notes the project's own tabs", () => {
    expect(phoneProject(routeFor(`/projects/${ID}`))).toEqual({ id: ID, tab: "threads" });
    expect(phoneProject(routeFor("/notes", `?project=${ID}`))).toEqual({ id: ID, tab: "knowledge" });
  });
  it("gives the person's own notes and every other place the app's tabs", () => {
    expect(phoneProject(routeFor("/notes"))).toBeNull();
    for (const path of ["/", "/projects", `/c/${ID}`, "/tasks"]) expect(phoneProject(routeFor(path))).toBeNull();
  });
});
