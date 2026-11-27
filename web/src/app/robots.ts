import type { MetadataRoute } from "next";
import { publicConfigFromEnv } from "@cagar/server";
import { robotsRules } from "@/lib/robots";

export default function robots(): MetadataRoute.Robots {
  return robotsRules(publicConfigFromEnv().web.previewBots);
}
