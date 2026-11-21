"use client";

import { useMemo } from "react";
import { CheckIcon, WarnIcon } from "@/components/Icons";
import { useApp } from "@/lib/app-context";
import { matchLines } from "@/lib/receipt-lines";

/**
 * The lines of one capture, proven in the browser (PRD D12): the host's price list is hashed the way `capture`
 * hashed it and compared with the itemsHash in the Captured event (ADR 0012).
 */
export function CaptureLines({ itemsHash, amount }: { itemsHash: `0x${string}`; amount: string }) {
  const { t, lang, config } = useApp();
  const match = useMemo(
    () => matchLines({ itemsHash, amount: BigInt(amount) }, config.captureItems, config.token.decimals),
    [itemsHash, amount, config.captureItems, config.token.decimals],
  );
  return (
    <div className="lines">
      {match && (
        <ul>
          {match.items.map((it) => (
            <li key={it.id}>
              <span>{it.label[lang]}</span>
              <span className="amount">{it.amount}</span>
            </li>
          ))}
        </ul>
      )}
      <p className={`badge ${match ? "badge-ok" : "badge-warn"}`} data-testid="lines-check" data-verified={match ? "yes" : "no"}>
        {match ? <CheckIcon /> : <WarnIcon />}
        <span>{match ? t("receipt.lines.verified") : t("receipt.lines.unmatched")}</span>
      </p>
      <p className="lines-hash">
        <span className="muted">{t("receipt.lines.hash")}</span> <code className="hex">{itemsHash}</code>
      </p>
    </div>
  );
}
