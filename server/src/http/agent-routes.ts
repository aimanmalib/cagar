import type { MandateDesk } from "../agent/desk";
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

/**
 * The console's mandate card (ADR 0016):
 *   POST /api/agent/mandate                    create a demo mandate (action undefined)
 *   GET  /api/agent/mandate/<id>               read it from chain
 *   POST /api/agent/mandate/<id>/revoke        the demo owner revokes it
 */
export async function mandatePost(req: Request, id: string | undefined, action: string | undefined, getDesk: () => MandateDesk, socketPeer?: string): Promise<Response> {
  const desk = built(getDesk, "mandate");
  if (!desk) return unavailable("The demo owner");
  const ctx = { headers: req.headers, socketPeer };
  if (id === undefined) {
    const res = await desk.create(ctx);
    return json(res.body, res.status);
  }
  if (action !== "revoke") return json({ ok: false, error: "not_found", message: "Unknown mandate action." }, 404);
  const res = await desk.revoke(id, ctx);
  return json(res.body, res.status);
}

export async function mandateGet(id: string, getDesk: () => MandateDesk): Promise<Response> {
  const desk = built(getDesk, "mandate");
  if (!desk) return unavailable("The demo owner");
  const res = await desk.view(id);
  return json(res.body, res.status);
}
