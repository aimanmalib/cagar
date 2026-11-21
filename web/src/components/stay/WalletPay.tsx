"use client";

import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useEffect, useState } from "react";
import { toHex } from "viem";
import { useAccount, useSignTypedData, useSwitchChain } from "wagmi";
import { signGuestHold, type AuthorizeBody, type TypedDataSigner } from "@cagar/sdk";
import { callJson, isFailure } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { networkByChainId } from "@/lib/env";
import { formatUnits, parseAmount } from "@/lib/format";

type Sign = () => Promise<{ holdId: `0x${string}`; body: AuthorizeBody }>;

/**
 * "Use my wallet" (PRD D7): the visitor's wallet signs the EIP-3009 authorization in the browser and the relayer
 * submits it. The balance is read through the server first, so an empty wallet gets a clear message, not a revert.
 */
export function WalletPay({ merchant, disabled, onSign }: { merchant: `0x${string}` | null; disabled: boolean; onSign: (sign: Sign) => void }) {
  const { t, config } = useApp();
  const { token, guestHold, network } = config;
  const { address, chainId, isConnected } = useAccount();
  const { openConnectModal } = useConnectModal();
  const { switchChainAsync } = useSwitchChain();
  const { signTypedDataAsync } = useSignTypedData();
  const [balance, setBalance] = useState<string | null>(null);

  useEffect(() => {
    setBalance(null);
    if (!address) return;
    let stop = false;
    void callJson<{ balance: string }>(`/api/balance/${address}`).then((r) => !stop && !isFailure(r.body) && setBalance(r.body.balance));
    return () => void (stop = true);
  }, [address]);

  const need = parseAmount(guestHold.amount, token.decimals);
  const enough = balance !== null && BigInt(balance) >= need;
  const networkName = (network && networkByChainId(network.chainId)?.label) ?? network?.name ?? "";
  const onChain = network !== null && chainId === network.chainId;

  const sign: Sign = async () => {
    const c = network?.contracts;
    if (!address || !c || !network?.tusd8 || !merchant) throw new Error("not ready");
    const signer: TypedDataSigner = { address, signTypedData: (args) => signTypedDataAsync(args as Parameters<typeof signTypedDataAsync>[0]) } as TypedDataSigner;
    const now = Math.floor(Date.now() / 1000);
    return signGuestHold(signer, {
      chainId: network.chainId,
      token: network.tusd8,
      holdVault: c.holdVault,
      merchant,
      merchantRef: toHex(crypto.getRandomValues(new Uint8Array(32))),
      amount: need,
      expiresAt: BigInt(now + guestHold.holdSeconds),
      validBefore: BigInt(now + guestHold.signatureSeconds),
    });
  };

  return (
    <div className="pay-option">
      <h3>{t("stay.pay.wallet")}</h3>
      <p className="muted">{t("stay.pay.walletBody", { amount: guestHold.amount, symbol: token.symbol, network: networkName })}</p>
      {!isConnected ? (
        <button type="button" className="btn btn-quiet" onClick={() => openConnectModal?.()} disabled={disabled}>
          {t("stay.pay.connect")}
        </button>
      ) : balance === null ? (
        <p className="muted">{t("stay.pay.checkingBalance")}</p>
      ) : !enough ? (
        <p className="note-warn" role="status" data-testid="wallet-empty">
          {t("stay.pay.empty", { amount: formatUnits(balance, token.decimals), symbol: token.symbol, network: networkName, need: guestHold.amount })}
        </p>
      ) : (
        <>
          <p className="muted">{t("stay.pay.balance", { amount: formatUnits(balance, token.decimals), symbol: token.symbol })}</p>
          {onChain ? (
            <button type="button" className="btn btn-quiet" disabled={disabled} onClick={() => onSign(sign)}>
              {t("stay.pay.sign", { amount: guestHold.amount, symbol: token.symbol })}
            </button>
          ) : (
            <button type="button" className="btn btn-quiet" disabled={disabled} onClick={() => network && void switchChainAsync({ chainId: network.chainId }).catch(() => undefined)}>
              {t("stay.pay.switch", { network: networkName })}
            </button>
          )}
        </>
      )}
    </div>
  );
}
