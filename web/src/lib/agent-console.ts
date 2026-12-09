/**
 * What the console's Run button does (V3, ADR 0057). With no mandate in this browser, one click creates the demo
 * mandate (config demoMandate, relayed) and runs the task under it as soon as it is in a block, so a visitor who
 * opens /agent fresh reaches a run in one step. While a saved mandate is still being read from the chain the button
 * waits, so a reload never creates a second mandate.
 */
export type RunPlan = "run" | "create-then-run" | "wait" | "off";

export function runPlan(s: { deployed: boolean; savedId: string | null; hasView: boolean }): RunPlan {
  if (!s.deployed) return "off";
  if (s.hasView) return "run";
  return s.savedId ? "wait" : "create-then-run";
}

/** The date a recorded run (a replay) was made, in the console's language. */
export function recordedOn(startedAt: string, lang: string): string {
  const d = new Date(startedAt);
  if (Number.isNaN(d.getTime())) return startedAt;
  return d.toLocaleString(lang === "ms" ? "ms-MY" : "en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC", timeZoneName: "short" });
}
