import type { MetadataRoute } from "next";

/**
 * robots.txt (ADR 0040): the link-preview crawlers in config web.previewBots get a group of their own that may fetch every
 * page, then every other crawler. Today both groups allow everything; the named group is there so share cards keep working
 * if the site later closes the "*" group. Whether pages are indexed is the X-Robots-Tag header's job (deploy/hos.env).
 */
export function robotsRules(previewBots: string[]): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: previewBots, allow: "/" },
      { userAgent: "*", allow: "/" },
    ],
  };
}
