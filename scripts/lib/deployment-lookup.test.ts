import { afterEach, describe, expect, it, vi } from "vitest";
import { deploymentFor, loadConfig, networkByName } from "./config";

/**
 * Regression (ADR 0024): on the live site the bundled app could not build the state/deployments URL, and because
 * deploymentFor computed it as a default parameter before looking at the pinned addresses, every page said the
 * contracts were not deployed. Pinned addresses must be returned without touching that folder.
 */
const config = loadConfig();

afterEach(() => vi.unstubAllGlobals());

describe("deploymentFor", () => {
  it("returns pinned addresses without building the deployments folder URL", () => {
    const Real = URL;
    vi.stubGlobal(
      "URL",
      class extends Real {
        constructor(url: string | URL, base?: string | URL) {
          if (String(url).includes("state/deployments")) throw new TypeError("Invalid URL (as in the bundle)");
          super(url, base);
        }
      },
    );
    const aevum = networkByName(config, "aevum");
    expect(aevum.contracts).toBeTruthy();
    expect(deploymentFor(aevum)).toEqual(aevum.contracts);
  });

  it("still reads the deployments folder for a network without pinned addresses", () => {
    const anvil = { ...networkByName(config, "anvil"), contracts: null, chainId: 999_999_999 };
    expect(() => deploymentFor(anvil)).toThrow(/No Cagar deployment for chain 999999999/);
  });
});
