import cagar from "@config/cagar.json";
import { describe, expect, it } from "vitest";
import { refusalOnChain } from "./agent-refusal";

const web = cagar.web as unknown as Parameters<typeof refusalOnChain>[0]["web"];
const aevum = { name: "aevum", chainId: 44005, explorer: cagar.networks.aevum.explorer, tusd8: null, contracts: null };
const refused = { by: "guard", name: web.agentRefusal.error };

describe("refusalOnChain", () => {
  it("links the mined refusal from config on the network it was mined on", () => {
    expect(web.agentRefusalTx).toMatch(/^0x[0-9a-f]{64}$/);
    const url = refusalOnChain({ web, network: aevum }, refused);
    expect(url).toBe(`${aevum.explorer!.replace(/\/+$/, "")}/tx/${web.agentRefusalTx}`);
    expect(refusalOnChain({ web, network: aevum }, { by: "contract", name: web.agentRefusal.error })).toBe(url);
  });

  it("shows nothing for another revert, a relayer refusal, another network or an empty hash", () => {
    expect(refusalOnChain({ web, network: aevum }, { by: "guard", name: "MandateRevoked" })).toBeNull();
    expect(refusalOnChain({ web, network: aevum }, { by: "relayer", name: web.agentRefusal.error })).toBeNull();
    expect(refusalOnChain({ web, network: { ...aevum, name: "anvil", explorer: null } }, refused)).toBeNull();
    expect(refusalOnChain({ web, network: null }, refused)).toBeNull();
    expect(refusalOnChain({ web: { ...web, agentRefusalTx: "" }, network: aevum }, refused)).toBeNull();
    expect(refusalOnChain({ web, network: aevum }, undefined)).toBeNull();
  });
});
