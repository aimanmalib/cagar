"use client";

import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/lib/app-context";
import { autoplaySrc, demoVideo } from "@/lib/video";

/**
 * Demo: the two live entry points (the stay and the agent console) and the one-command Docker demo from the README.
 * web.videoUrl in config adds the demo video (ADR 0048): a YouTube link plays in the youtube-nocookie.com player, any
 * other https URL in a video element; empty = no video and no video link. web.videoPoster (ADR 0056) is a capture of the
 * product shown until the visitor presses play: nothing from YouTube loads before that, so no black box and no badge.
 */
export function Demo() {
  const { t, config } = useApp();
  const { judgeListing, repoUrl, videoUrl, videoPoster } = config.web;
  const video = demoVideo(videoUrl);
  const [playing, setPlaying] = useState(false);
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
        {video?.kind === "youtube" && videoPoster && !playing ? (
          <button type="button" className="demo-video demo-frame demo-poster" onClick={() => setPlaying(true)} data-testid="video-poster">
            <img src={videoPoster} alt="" width={1280} height={720} loading="lazy" decoding="async" />
            <span className="demo-play">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
              </svg>
              {t("home.demo.play")}
            </span>
          </button>
        ) : video?.kind === "youtube" ? (
          <div className="demo-video demo-frame">
            <iframe
              src={playing ? autoplaySrc(video.src) : video.src}
              title={t("home.demo.video")}
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
              allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
            />
          </div>
        ) : video?.kind === "file" ? (
          <video className="demo-video" src={video.src} poster={videoPoster || undefined} controls preload="metadata" playsInline title={t("home.demo.video")} />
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
