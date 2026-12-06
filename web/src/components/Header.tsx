"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { useApp } from "@/lib/app-context";
import type { MessageKey } from "@/lib/i18n";
import { LangToggle } from "./LangToggle";
import { Mark } from "./Mark";
import { ThemeToggle } from "./ThemeToggle";

// One entry per screen. `match` = the path prefix it owns.
type NavLink = { href: string; match: string; key: MessageKey };
const links = (judgeListing: string): NavLink[] => [
  { href: "/", match: "/", key: "nav.home" },
  { href: `/stay/${judgeListing}`, match: "/stay", key: "nav.stay" },
  { href: "/host", match: "/host", key: "nav.host" },
  { href: "/agent", match: "/agent", key: "nav.agent" },
  { href: "/activity", match: "/activity", key: "nav.activity" },
  { href: "/docs", match: "/docs", key: "nav.docs" },
];

export function Header() {
  const pathname = usePathname();
  const { t, config } = useApp();
  const nav = useRef<HTMLElement>(null);
  // The nav is one scrolling line on narrow screens (ADR 0048): bring the current screen's link into view.
  useEffect(() => {
    const bar = nav.current;
    const current = bar?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!bar || !current || bar.scrollWidth <= bar.clientWidth) return;
    const left = current.offsetLeft - bar.offsetLeft;
    if (left < bar.scrollLeft || left + current.offsetWidth > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = left - 12;
  }, [pathname]);
  return (
    <>
    <a className="skip" href="#main">
      {t("nav.skip")}
    </a>
    <header className="topbar">
      <div className="shell topbar-row">
        <Link href="/" className="brand" prefetch={false}>
          <Mark />
          <span>Cagar</span>
        </Link>
        <nav ref={nav} className="nav" aria-label={t("nav.main")}>
          {links(config.web.judgeListing).map((l) => {
            const active = l.match === "/" ? pathname === "/" : pathname.startsWith(l.match);
            return (
              <Link key={l.href} href={l.href} prefetch={false} aria-current={active ? "page" : undefined}>
                {t(l.key)}
              </Link>
            );
          })}
        </nav>
        <div className="tools">
          <LangToggle />
          <ThemeToggle />
        </div>
      </div>
    </header>
    </>
  );
}
