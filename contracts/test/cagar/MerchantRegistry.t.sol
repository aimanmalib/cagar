// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {MerchantRegistry} from "../../src/MerchantRegistry.sol";
import {VaultBase} from "./VaultBase.sol";

contract MerchantRegistryTest is VaultBase {
    address internal other = makeAddr("otherMerchant");

    function test_register_storesMerchantAsActive() public view {
        MerchantRegistry.Merchant memory m = registry.merchantOf(merchant);
        assertEq(m.displayName, "Demo Homestay");
        assertEq(m.payout, payout);
        assertEq(m.captureKey, captureKey);
        assertEq(m.quoteSigner, quoteSigner);
        assertTrue(m.active);
        assertTrue(registry.isRegistered(merchant));
        assertFalse(registry.isRegistered(other));
    }

    function test_register_emitsEvent() public {
        vm.expectEmit(true, false, false, true, address(registry));
        emit MerchantRegistry.MerchantRegistered(other, "Other", payout, captureKey, quoteSigner);
        vm.prank(owner);
        registry.register(other, "Other", payout, captureKey, quoteSigner);
    }

    function test_register_onlyOwner() public {
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, merchant));
        registry.register(other, "Other", payout, captureKey, quoteSigner);
    }

    function test_register_revertsWhenAlreadyRegistered() public {
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(MerchantRegistry.MerchantExists.selector, merchant));
        registry.register(merchant, "Again", payout, captureKey, quoteSigner);
    }

    function test_register_revertsOnZeroAddresses() public {
        vm.startPrank(owner);
        vm.expectRevert(MerchantRegistry.ZeroAddress.selector);
        registry.register(address(0), "Other", payout, captureKey, quoteSigner);
        vm.expectRevert(MerchantRegistry.ZeroAddress.selector);
        registry.register(other, "Other", address(0), captureKey, quoteSigner);
        vm.expectRevert(MerchantRegistry.ZeroAddress.selector);
        registry.register(other, "Other", payout, address(0), quoteSigner);
        vm.expectRevert(MerchantRegistry.ZeroAddress.selector);
        registry.register(other, "Other", payout, captureKey, address(0));
        vm.stopPrank();
    }

    function test_register_revertsOnEmptyName() public {
        vm.prank(owner);
        vm.expectRevert(MerchantRegistry.EmptyName.selector);
        registry.register(other, "", payout, captureKey, quoteSigner);
    }

    function test_setActive_togglesAndEmits() public {
        vm.expectEmit(true, false, false, true, address(registry));
        emit MerchantRegistry.MerchantActiveSet(merchant, false);
        vm.prank(owner);
        registry.setActive(merchant, false);
        assertFalse(registry.merchantOf(merchant).active);

        vm.prank(owner);
        registry.setActive(merchant, true);
        assertTrue(registry.merchantOf(merchant).active);
    }

    function test_setActive_onlyOwner() public {
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, merchant));
        registry.setActive(merchant, false);
    }

    function test_setActive_revertsForUnknownMerchant() public {
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(MerchantRegistry.UnknownMerchant.selector, other));
        registry.setActive(other, true);
    }
}
