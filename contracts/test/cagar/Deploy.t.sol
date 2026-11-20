// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Deploy} from "../../script/Deploy.s.sol";
import {MerchantRegistry} from "../../src/MerchantRegistry.sol";
import {MockUSD8} from "../../src/mocks/MockUSD8.sol";

/// @dev Runs the real deploy script. Expected merchants are read from config/cagar.json at test time,
///      so editing the demo merchants in the config never breaks these tests (they check the shape).
contract DeployTest is Test {
    Deploy internal script;
    string internal json;

    function setUp() public {
        script = new Deploy();
        json = vm.readFile(string.concat(vm.projectRoot(), "/../config/cagar.json"));
    }

    function test_anvilDeploysMockAndRegistersEveryConfigMerchant() public {
        Deploy.Deployment memory d = script.run();
        assertEq(address(d.vault.registry()), address(d.registry));
        assertEq(address(d.vault.token()), d.token);
        assertEq(address(d.vault.mandates().vault()), address(d.vault));
        assertEq(MockUSD8(d.token).decimals(), 6);
        assertGt(d.merchants, 0);
        assertMerchantsMatch(d.registry, "local", d.merchants);
    }

    function test_aevumRegistersTheAevumAddressSet() public {
        address token = vm.parseJsonAddress(json, ".networks.aevum.tusd8");
        vm.etch(token, address(new MockUSD8()).code);
        vm.chainId(44005);
        Deploy.Deployment memory d = script.run();
        assertEq(d.token, token);
        assertMerchantsMatch(d.registry, "aevum", d.merchants);
    }

    function test_aevumWithoutTokenStops() public {
        vm.chainId(44005);
        vm.expectRevert(bytes("tUSD8 not found on this chain. Check the RPC."));
        script.run();
    }

    function test_unknownChainStops() public {
        vm.chainId(1);
        vm.expectRevert();
        script.run();
    }

    /// The non-local guard must reject the local (anvil) set and accept the Aevum set.
    function test_localAddressesAreAnvilAndAevumAddressesAreNot() public view {
        for (uint256 i = 0; vm.keyExistsJson(json, at(i)); i++) {
            assertTrue(script.isAnvilAccount(addr(i, "local", "captureSigner")));
            assertFalse(script.isAnvilAccount(addr(i, "aevum", "merchant")));
            assertFalse(script.isAnvilAccount(addr(i, "aevum", "payout")));
            assertFalse(script.isAnvilAccount(addr(i, "aevum", "captureSigner")));
            assertFalse(script.isAnvilAccount(addr(i, "aevum", "quoteSigner")));
        }
    }

    function assertMerchantsMatch(MerchantRegistry registry, string memory set, uint256 count) internal view {
        uint256 listed;
        for (; vm.keyExistsJson(json, at(listed)); listed++) {
            MerchantRegistry.Merchant memory m = registry.merchantOf(addr(listed, set, "merchant"));
            assertEq(m.displayName, vm.parseJsonString(json, string.concat(at(listed), ".displayName")));
            assertEq(m.payout, addr(listed, set, "payout"));
            assertEq(m.captureKey, addr(listed, set, "captureSigner"));
            assertEq(m.quoteSigner, addr(listed, set, "quoteSigner"));
            assertTrue(m.active);
        }
        assertEq(listed, count);
    }

    function at(uint256 i) internal view returns (string memory) {
        return string.concat(".merchants[", vm.toString(i), "]");
    }

    function addr(uint256 i, string memory set, string memory field) internal view returns (address) {
        return vm.parseJsonAddress(json, string.concat(at(i), ".", set, ".", field));
    }
}
