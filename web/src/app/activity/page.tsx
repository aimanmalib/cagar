import { ActivityFeed } from "@/components/activity/ActivityFeed";

/** `/activity`: what the contracts did, newest first, from the indexer (PRD D12, ADR 0013). */
export const dynamic = "force-dynamic";

export default function ActivityPage() {
  return <ActivityFeed />;
}
