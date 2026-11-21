"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/lib/app-context";

const HIDDEN_KEY = "cagar:guide-hidden";

/** The guide note on the judge path. Open on a first visit; hiding it is remembered in this browser. */
export function JudgeGuide() {
  const { t } = useApp();
  const [open, setOpen] = useState(true);
  useEffect(() => {
    try {
      if (localStorage.getItem(HIDDEN_KEY) === "1") setOpen(false);
    } catch {
      // Storage blocked (private mode): keep it open.
    }
  }, []);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(HIDDEN_KEY, next ? "0" : "1");
    } catch {
      // Not remembering is fine.
    }
  };
  return (
    <aside className={`guide${open ? " guide-open" : ""}`} aria-labelledby="guide-title">
      <div className="guide-top">
        <h2 id="guide-title">{t("home.guide.title")}</h2>
        <button type="button" className="link-btn" aria-expanded={open} aria-controls="guide-body" onClick={toggle}>
          {open ? t("home.guide.hide") : t("home.guide.show")}
        </button>
      </div>
      {open && (
        <ul id="guide-body">
          <li>{t("home.guide.noWallet")}</li>
          <li>{t("home.guide.order")}</li>
          <li>{t("home.guide.proof")}</li>
          <li>{t("home.guide.counts")}</li>
        </ul>
      )}
    </aside>
  );
}
