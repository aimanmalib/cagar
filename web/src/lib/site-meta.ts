import type { Metadata } from "next";

// Share metadata (og:*, twitter:*) for every page. Link previews need an absolute og:image URL, so the origin comes
// from the request: the live site sits behind a proxy that sets x-forwarded-proto, the one-command demo answers on
// http://localhost:<port>. The image itself is web/src/app/opengraph-image.png (made by brand/jana-aset.py).

const HOST = /^[a-z0-9.-]+(:\d{1,5})?$/i;

export function siteOrigin(headers: Pick<Headers, "get">): URL | undefined {
  const host = (headers.get("x-forwarded-host") ?? headers.get("host") ?? "").split(",")[0].trim();
  if (!HOST.test(host)) return undefined;
  const forwarded = (headers.get("x-forwarded-proto") ?? "").split(",")[0].trim();
  const proto = forwarded === "https" || forwarded === "http" ? forwarded : /^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? "http" : "https";
  return new URL(`${proto}://${host}`);
}

export function siteMetadata(text: { title: string; description: string; lang: string }, origin: URL | undefined): Metadata {
  return {
    metadataBase: origin,
    title: text.title,
    description: text.description,
    openGraph: { type: "website", siteName: "Cagar", title: text.title, description: text.description, locale: text.lang === "ms" ? "ms_MY" : "en_US" },
    twitter: { card: "summary_large_image", title: text.title, description: text.description },
  };
}
