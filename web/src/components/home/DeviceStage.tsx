"use client";

import type { StaticImageData } from "next/image";
import { useApp } from "@/lib/app-context";
import browserDark from "./shots/browser-dark.webp";
import browserLight from "./shots/browser-light.webp";
import phoneDark from "./shots/phone-dark.webp";
import phoneLight from "./shots/phone-light.webp";

/** Light and dark captures of the running site (tools/device-shots.py); CSS shows the one for the theme in force. */
function Shot({ light, dark, alt }: { light: StaticImageData; dark: StaticImageData; alt: string }) {
  return (
    <>
      <img className="shot shot-light" src={light.src} width={light.width} height={light.height} alt={alt} decoding="async" />
      <img className="shot shot-dark" src={dark.src} width={dark.width} height={dark.height} alt={alt} decoding="async" loading="lazy" />
    </>
  );
}

/**
 * The hero's product stage (ADR 0039): a hold receipt read from Aevum testnet in a browser frame, and the guest
 * checkout in a phone frame in front of it. Both frames are CSS; the screens are real captures, not drawings.
 */
export function DeviceStage() {
  const { t, config } = useApp();
  const merchant = config.merchants.find((m) => m.id === config.web.judgeListing)!;
  return (
    <figure className="stage" aria-label={t("home.hero.stage")}>
      <div className="browser" data-frame="browser">
        <div className="browser-bar" aria-hidden="true">
          <i />
          <i />
          <i />
          <span>{t("home.hero.browserBar")}</span>
        </div>
        <Shot light={browserLight} dark={browserDark} alt={t("home.hero.browserAlt")} />
      </div>
      <div className="phone" data-frame="phone">
        <Shot light={phoneLight} dark={phoneDark} alt={t("home.hero.phoneAlt", { merchant: merchant.displayName })} />
      </div>
    </figure>
  );
}
