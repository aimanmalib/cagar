"use client";

import { useApp } from "@/lib/app-context";

export function Footer() {
  const { t, config } = useApp();
  return (
    <footer className="footer">
      <div className="shell footer-row">
        <p>
          {t("footer.built")} {t("footer.testnet")}
        </p>
        <p>
          {t("footer.license")}{" "}
          <a href={config.web.repoUrl} rel="noreferrer">
            {t("nav.source")}
          </a>
        </p>
      </div>
    </footer>
  );
}
