"use client";

import Link from "next/link";
import { useApp } from "@/lib/app-context";
import { demoVideo } from "@/lib/video";

/**
 * Demo: the two live entry points (the stay and the agent console) and the one-command Docker demo from the README.
 * web.videoUrl in config adds the demo video (ADR 0048): a YouTube link plays in the youtube-nocookie.com player, any
 * other https URL in a video element; empty = no video and no video link.
 */
export function Demo() {
  const { t, config } = useApp();
  const { judgeListing, repoUrl, videoUrl } = config.web;
  const video = demoVideo(videoUrl);
  return (
    <section aria-labelledby="demo-title" className="band demo">
      <div className="band-head">
        <h2 id="demo-title">{t("home.demo.title")}</h2>
        <p>{t("home.demo.body")}</p>
        <div className="actions">
          <Link className="btn btn-lg" href={`/stay/${encodeURIComponent(judgeListing)}`} prefetch={false}>
            {t("home.steps.guest.cta")}
          </Link>
          <Link className="btn btn-lg btn-line" href="/agent" prefetch={false}>
            {t("home.steps.agent.cta")}
          </Link>
        </div>
      </div>
      <div className="demo-side">
        {video?.kind === "youtube" ? (
          <div className="demo-video demo-frame">
            <iframe
              src={video.src}
              title={t("home.demo.video")}
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
              allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
            />
          </div>
        ) : video?.kind === "file" ? (
          <video className="demo-video" src={video.src} controls preload="metadata" playsInline title={t("home.demo.video")} />
        ) : null}
        <figure className="demo-code">
          <figcaption>{t("home.demo.code")}</figcaption>
          <pre className="code">
            <code>{`git clone --recursive ${repoUrl}\ncd cagar\nbash demo/run.sh`}</code>
          </pre>
        </figure>
      </div>
    </section>
  );
}
