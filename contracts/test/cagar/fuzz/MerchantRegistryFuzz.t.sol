// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {MerchantRegistry} from "../../../src/MerchantRegistry.sol";
import {VaultBase} from "../VaultBase.sol";

/// @notice Property tests for the registry: only the owner changes it, and what is stored is what a
///         wallet shows before the payer signs.
contract MerchantRegistryFuzzTest is VaultBase {
    function testFuzz_register_storesWhatWasGiven(
        address who,
        string calldata name,
        address pay,
        address cap,
        address signer
    ) public {
        vm.assume(who != address(0) && who != merchant);
        vm.assume(pay != address(0) && cap != address(0) && signer != address(0));
        vm.assume(bytes(name).length > 0);
        vm.prank(owner);
        registry.register(who, name, pay, cap, signer);

        MerchantRegistry.Merchant memory m = registry.merchantOf(who);
        assertEq(m.displayName, name);
        assertEq(m.payout, pay);
        assertEq(m.captureKey, cap);
        assertEq(m.quoteSigner, signer);
        assertTrue(m.active);
        assertTrue(registry.isRegistered(who));
    }

    function testFuzz_onlyOwnerChangesRegistry(address caller, bool active) public {
        vm.assume(caller != owner);
        vm.startPrank(caller);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, caller));
        registry.register(makeAddr("x"), "X", payout, captureKey, quoteSigner);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, caller));
        registry.setActive(merchant, active);
        vm.stopPrank();
        assertTrue(registry.merchantOf(merchant).active);
    }

    function testFuzz_setActive_isStored(bool active) public {
        vm.prank(owner);
        registry.setActive(merchant, active);
        assertEq(registry.merchantOf(merchant).active, active);
    }
}
