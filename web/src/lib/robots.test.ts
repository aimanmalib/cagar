import cagar from "@config/cagar.json";
import { describe, expect, it } from "vitest";
import { robotsRules } from "./robots";

describe("robotsRules", () => {
  it("gives the preview crawlers their own allow-all group, then every other crawler", () => {
    const r = robotsRules(["WhatsApp", "Slackbot"]);
    expect(r.rules).toEqual([
      { userAgent: ["WhatsApp", "Slackbot"], allow: "/" },
      { userAgent: "*", allow: "/" },
    ]);
  });

  it("is fed a non-empty list of crawler names from config", () => {
    const bots = (cagar.web as { previewBots: string[] }).previewBots;
    expect(bots.length).toBeGreaterThan(0);
    for (const b of bots) expect(b).toMatch(/^[A-Za-z][\w.-]*$/);
  });
});
