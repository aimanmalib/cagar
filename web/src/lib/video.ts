/**
 * How the home page's Demo section plays web.videoUrl (ADR 0048). A YouTube watch, share, Shorts or embed link becomes
 * the privacy-enhanced youtube-nocookie.com player in an iframe, so no YouTube cookie is set until the visitor presses
 * play; any other https URL is a file for a plain video element; empty or unusable = no video at all.
 */
export type DemoVideo = { kind: "youtube"; src: string } | { kind: "file"; src: string } | null;

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

function youtubeId(url: URL): string | null {
  const host = url.hostname.replace(/^(www|m)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.slice(1).split("/")[0] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const [first, second] = url.pathname.split("/").filter(Boolean);
    if (first === "watch") id = url.searchParams.get("v");
    else if (first === "embed" || first === "shorts" || first === "live") id = second ?? null;
  } else return null;
  return id && YOUTUBE_ID.test(id) ? id : "";
}

export function demoVideo(videoUrl: string): DemoVideo {
  let url: URL;
  try {
    url = new URL(videoUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const id = youtubeId(url);
  if (id === "") return null; // a YouTube address without a video id plays nothing
  if (id) return { kind: "youtube", src: `https://www.youtube-nocookie.com/embed/${id}?rel=0` };
  return { kind: "file", src: url.toString() };
}

/** The player address once the visitor has pressed the poster (ADR 0056): the same embed, told to start playing. */
export function autoplaySrc(src: string): string {
  return src + (src.includes("?") ? "&" : "?") + "autoplay=1";
}
