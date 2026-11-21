import type { AgentService } from "../agent/service";
import { built, json, jsonBody, unavailable } from "./routes";

/** POST /api/agent/run: one agent run, or the last stored run marked as a replay (ADR 0015). */
export async function agentRunPost(req: Request, getAgent: () => AgentService, socketPeer?: string): Promise<Response> {
  const agent = built(getAgent, "agent");
  if (!agent) return unavailable("The agent");
  const body = await jsonBody(req);
  if (body instanceof Response) return body;
  const res = await agent.run(body, { headers: req.headers, socketPeer });
  return json(res.body, res.status);
}

/** GET /api/agent/runs/<id>: one stored run with its transcript (audit). */
export function agentRunGet(id: string, getAgent: () => AgentService): Response {
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ ok: false, error: "bad_request", message: "Run id must be a UUID." }, 400);
  const agent = built(getAgent, "agent");
  if (!agent) return unavailable("The agent");
  const run = agent.get(id);
  return run ? json({ ok: true, run }) : json({ ok: false, error: "not_found", message: "No run with this id." }, 404);
}
