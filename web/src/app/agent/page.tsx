import { AgentConsole } from "@/components/agent/AgentConsole";

/** `/agent`: the booking agent console (PRD D12, ADR 0016). Everything on it is client-side and reads the API. */
export const dynamic = "force-dynamic";

export default function AgentPage() {
  return <AgentConsole />;
}
