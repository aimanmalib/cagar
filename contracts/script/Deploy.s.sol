// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MerchantRegistry} from "../src/MerchantRegistry.sol";
import {HoldVault} from "../src/HoldVault.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";

/// @notice Deploys Cagar: MerchantRegistry, then HoldVault (which creates its MandateBook), then registers
///         every merchant listed in config/cagar.json for this chain (ADR 0006).
///   - Aevum testnet (44005) and `make fork` (440050): the real tUSD8 from the config.
///   - `make anvil` (31337) only: a MockUSD8 that anyone can mint.
///   - Any other chain: stops.
///   On a non-local chain every merchant address is checked against anvil's public accounts, whose keys
///   everyone has.
///   CAGAR_DEPLOYMENT_OUT (optional env): file to write the deployed addresses to, as JSON.
///
///   make deploy-local | make deploy-fork | make deploy-aevum
contract Deploy is Script {
    uint256 constant AEVUM_CHAIN = 44005;
    uint256 constant FORK_CHAIN = 440050;
    uint256 constant ANVIL_CHAIN = 31337;
    /// anvil's default accounts come from this public mnemonic.
    string constant ANVIL_MNEMONIC = "test test test test test test test test test test test junk";
    uint32 constant ANVIL_ACCOUNTS_CHECKED = 20;

    struct MerchantKeys {
        address merchant;
        address payout;
        address captureKey;
        address quoteSigner;
    }

    struct Deployment {
        address token;
        MerchantRegistry registry;
        HoldVault vault;
        uint256 merchants;
        uint256 startBlock;
    }

    function run() external returns (Deployment memory d) {
        string memory json = vm.readFile(string.concat(vm.projectRoot(), "/../config/cagar.json"));
        string memory net = string.concat(".networks.", networkKey(block.chainid));
        bool local = vm.parseJsonBool(json, string.concat(net, ".local"));
        string memory set = vm.parseJsonString(json, string.concat(net, ".addressSet"));

        d.startBlock = block.number;
        vm.startBroadcast();
        (, address deployer,) = vm.readCallers();
        d.token = resolveToken(json, net);
        d.registry = new MerchantRegistry(deployer);
        d.vault = new HoldVault(IERC20(d.token), d.registry);
        d.merchants = registerMerchants(json, set, d.registry, local);
        vm.stopBroadcast();

        report(d, deployer);
    }

    function networkKey(uint256 chainId) public pure returns (string memory) {
        if (chainId == AEVUM_CHAIN) return "aevum";
        if (chainId == FORK_CHAIN) return "fork";
        if (chainId == ANVIL_CHAIN) return "anvil";
        revert("Unknown chain. Cagar deploys to Aevum testnet (44005), make fork (440050) or make anvil (31337).");
    }

    function resolveToken(string memory json, string memory net) internal returns (address token) {
        if (block.chainid == ANVIL_CHAIN) return address(new MockUSD8());
        token = vm.parseJsonAddress(json, string.concat(net, ".tusd8"));
        require(token.code.length > 0, "tUSD8 not found on this chain. Check the RPC.");
    }

    function registerMerchants(string memory json, string memory set, MerchantRegistry registry, bool local)
        internal
        returns (uint256 n)
    {
        while (vm.keyExistsJson(json, string.concat(".merchants[", vm.toString(n), "]"))) {
            string memory at = string.concat(".merchants[", vm.toString(n), "]");
            string memory name = vm.parseJsonString(json, string.concat(at, ".displayName"));
            MerchantKeys memory k = readKeys(json, string.concat(at, ".", set));
            if (!local) requireNotAnvil(k);
            registry.register(k.merchant, name, k.payout, k.captureKey, k.quoteSigner);
            n++;
        }
        require(n > 0, "config/cagar.json lists no merchants");
    }

    function readKeys(string memory json, string memory at) internal pure returns (MerchantKeys memory k) {
        k.merchant = vm.parseJsonAddress(json, string.concat(at, ".merchant"));
        k.payout = vm.parseJsonAddress(json, string.concat(at, ".payout"));
        k.captureKey = vm.parseJsonAddress(json, string.concat(at, ".captureSigner"));
        k.quoteSigner = vm.parseJsonAddress(json, string.concat(at, ".quoteSigner"));
    }

    function requireNotAnvil(MerchantKeys memory k) internal pure {
        require(
            !isAnvilAccount(k.merchant) && !isAnvilAccount(k.payout) && !isAnvilAccount(k.captureKey)
                && !isAnvilAccount(k.quoteSigner),
            "A merchant address is a public anvil account. Use your own addresses."
        );
    }

    function isAnvilAccount(address a) public pure returns (bool) {
        for (uint32 i = 0; i < ANVIL_ACCOUNTS_CHECKED; i++) {
            if (vm.addr(vm.deriveKey(ANVIL_MNEMONIC, i)) == a) return true;
        }
        return false;
    }

    function report(Deployment memory d, address deployer) internal {
        console.log("chainId          ", block.chainid);
        console.log("token            ", d.token);
        console.log("MerchantRegistry ", address(d.registry));
        console.log("HoldVault        ", address(d.vault));
        console.log("MandateBook      ", address(d.vault.mandates()));
        console.log("merchants        ", d.merchants);

        string memory out = vm.envOr("CAGAR_DEPLOYMENT_OUT", string(""));
        if (bytes(out).length == 0) return;
        string memory o = "deployment";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeUint(o, "startBlock", d.startBlock);
        vm.serializeAddress(o, "deployer", deployer);
        vm.serializeAddress(o, "tusd8", d.token);
        vm.serializeAddress(o, "merchantRegistry", address(d.registry));
        vm.serializeAddress(o, "holdVault", address(d.vault));
        vm.writeJson(vm.serializeAddress(o, "mandateBook", address(d.vault.mandates())), out);
        console.log("written to       ", out);
    }
}
