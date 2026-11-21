"use client";

import { useApp } from "@/lib/app-context";
import type { MessageKey } from "@/lib/i18n";

/** Where Cagar runs on this server: network, token and contract addresses, with explorer links when there is one. */
export function NetworkTable() {
  const { t, config } = useApp();
  const net = config.network;
  const link = (addr: string) =>
    net?.explorer ? (
      <a href={`${net.explorer}/address/${addr}`} rel="noreferrer" className="hex">
        {addr}
      </a>
    ) : (
      <span className="hex">{addr}</span>
    );
  const rows: [MessageKey, React.ReactNode][] = net
    ? [
        ["docs.network.name", net.name],
        ["docs.network.chainId", net.chainId],
        ["docs.network.token", net.tusd8 ? link(net.tusd8) : config.token.symbol],
        ...(net.contracts
          ? ([
              ["docs.network.holdVault", link(net.contracts.holdVault)],
              ["docs.network.mandateBook", link(net.contracts.mandateBook)],
              ["docs.network.merchantRegistry", link(net.contracts.merchantRegistry)],
            ] as [MessageKey, React.ReactNode][])
          : []),
        ["docs.network.explorer", net.explorer ? <a href={net.explorer}>{net.explorer.replace(/^https:\/\//, "")}</a> : t("docs.network.none")],
      ]
    : [];
  return (
    <section aria-labelledby="d-net">
      <h2 id="d-net">{t("docs.network.title")}</h2>
      {!net && <p>{t("docs.network.noNetwork")}</p>}
      {net && (
        <dl className="kv">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{t(k)}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {net && !net.contracts && <p className="muted">{t("docs.network.notDeployed")}</p>}
    </section>
  );
}
