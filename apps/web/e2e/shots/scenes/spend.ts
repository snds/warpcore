import type { Scene } from "../support/scene";
import { openSettings } from "./settings";

/** Spend: today, a part of the Settings sheet; it becomes its own page. */
export const scenes: Scene[] = [
  {
    name: "settings-spend",
    area: "spend",
    screen: "overview",
    kind: "drawn",
    frames: ["37:1970", "38:3768"],
    draw: (page) => openSettings(page, "Spend"),
  },
];
