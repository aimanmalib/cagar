// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {HoldVault} from "../../src/HoldVault.sol";
import {VaultBase} from "./VaultBase.sol";

contract HoldVaultSettleTest is VaultBase {
    bytes32 internal constant ITEMS = keccak256("Late check-out 0.15");
    bytes32 internal holdId;

    function setUp() public override {
        super.setUp();
        holdId = openHold();
    }

    // ---------- capture ----------

    function test_capture_paysMerchantAndEmits() public {
        vm.expectEmit(true, false, false, true, address(vault));
        emit HoldVault.Captured(holdId, 150_000, ITEMS, 150_000);
        vm.prank(captureKey);
        vault.capture(holdId, 150_000, ITEMS);

        assertEq(token.balanceOf(payout), 150_000);
        assertEq(token.balanceOf(address(vault)), AMOUNT - 150_000);
        assertEq(vault.remaining(holdId), AMOUNT - 150_000);
        assertEq(uint8(vault.holdOf(holdId).status), uint8(HoldVault.Status.Open));
    }

    /// Cycle (a): authorize -> two partial captures -> release of the rest.
    function test_cycle_twoCapturesThenRelease() public {
        vm.startPrank(captureKey);
        vault.capture(holdId, 150_000, ITEMS);
        vm.expectEmit(true, false, false, true, address(vault));
        emit HoldVault.Captured(holdId, 200_000, keccak256("Extra cleaning 0.20"), 350_000);
        vault.capture(holdId, 200_000, keccak256("Extra cleaning 0.20"));
        vm.expectEmit(true, true, false, true, address(vault));
        emit HoldVault.Released(holdId, payer, AMOUNT - 350_000, false);
        vault.release(holdId);
        vm.stopPrank();

        HoldVault.Hold memory h = vault.holdOf(holdId);
        assertEq(h.captured, 350_000);
        assertEq(h.released, AMOUNT - 350_000);
        assertEq(uint8(h.status), uint8(HoldVault.Status.Closed));
        assertEq(token.balanceOf(payout), 350_000);
        assertEq(token.balanceOf(payer), 100e6 - 350_000);
        assertEq(token.balanceOf(address(vault)), 0);
        assertEq(vault.remaining(holdId), 0);
    }

    function test_capture_fullAmountClosesHold() public {
        vm.prank(captureKey);
        vault.capture(holdId, AMOUNT, ITEMS);
        HoldVault.Hold memory h = vault.holdOf(holdId);
        assertEq(uint8(h.status), uint8(HoldVault.Status.Closed));
        assertEq(h.released, 0);
        vm.prank(captureKey);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.HoldClosed.selector, holdId));
        vault.capture(holdId, 1, ITEMS);
    }

    function test_capture_revertsForNonCaptureKey() public {
        vm.prank(merchant);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.NotCaptureKey.selector, merchant));
        vault.capture(holdId, 1, ITEMS);
        vm.prank(payout);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.NotCaptureKey.selector, payout));
        vault.capture(holdId, 1, ITEMS);
    }

    function test_capture_revertsAtAndAfterExpiry() public {
        vm.warp(vault.holdOf(holdId).expiresAt);
        vm.prank(captureKey);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.HoldExpired.selector, holdId));
        vault.capture(holdId, 1, ITEMS);
    }

    function test_capture_revertsOverRemaining() public {
        vm.startPrank(captureKey);
        vault.capture(holdId, 600_000, ITEMS);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.ExceedsRemaining.selector, 400_001, 400_000));
        vault.capture(holdId, 400_001, ITEMS);
        vm.stopPrank();
    }

    function test_capture_revertsOnZeroAmount() public {
        vm.prank(captureKey);
        vm.expectRevert(HoldVault.ZeroAmount.selector);
        vault.capture(holdId, 0, ITEMS);
    }

    function test_capture_revertsWhileMerchantInactive() public {
        vm.prank(owner);
        registry.setActive(merchant, false);
        vm.prank(captureKey);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.MerchantInactive.selector, merchant));
        vault.capture(holdId, 1, ITEMS);
    }

    function test_capture_revertsForUnknownHold() public {
        bytes32 unknown = keccak256("nothing");
        vm.prank(captureKey);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.UnknownHold.selector, unknown));
        vault.capture(unknown, 1, ITEMS);
    }

    // ---------- release ----------

    function test_release_returnsEverythingUncaptured() public {
        vm.prank(captureKey);
        vault.release(holdId);
        assertEq(token.balanceOf(payer), 100e6);
        assertEq(vault.holdOf(holdId).released, AMOUNT);
    }

    function test_release_worksAfterExpiryAndWhileInactive() public {
        vm.prank(owner);
        registry.setActive(merchant, false);
        vm.warp(block.timestamp + 1 days);
        vm.prank(captureKey);
        vault.release(holdId);
        assertEq(token.balanceOf(payer), 100e6);
    }

    function test_release_revertsForNonCaptureKey() public {
        vm.prank(payer);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.NotCaptureKey.selector, payer));
        vault.release(holdId);
    }

    function test_release_revertsWhenClosed() public {
        vm.startPrank(captureKey);
        vault.release(holdId);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.HoldClosed.selector, holdId));
        vault.release(holdId);
        vm.stopPrank();
    }

    function test_release_revertsForUnknownHold() public {
        bytes32 unknown = keccak256("nothing");
        vm.prank(captureKey);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.UnknownHold.selector, unknown));
        vault.release(unknown);
    }

    // ---------- releaseExpired ----------

    /// Cycle (b): authorize -> capture -> expiry -> anyone returns the rest.
    function test_releaseExpired_byAnyoneAfterExpiry() public {
        vm.prank(captureKey);
        vault.capture(holdId, 100_000, ITEMS);
        vm.warp(vault.holdOf(holdId).expiresAt);

        vm.expectEmit(true, true, false, true, address(vault));
        emit HoldVault.Released(holdId, payer, AMOUNT - 100_000, true);
        vm.prank(makeAddr("keeper"));
        vault.releaseExpired(holdId);

        assertEq(token.balanceOf(payer), 100e6 - 100_000);
        assertEq(token.balanceOf(address(vault)), 0);
        assertEq(uint8(vault.holdOf(holdId).status), uint8(HoldVault.Status.Closed));
    }

    function test_releaseExpired_revertsBeforeExpiry() public {
        vm.warp(vault.holdOf(holdId).expiresAt - 1);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.HoldNotExpired.selector, holdId));
        vault.releaseExpired(holdId);
    }

    function test_releaseExpired_secondCallReverts() public {
        vm.warp(vault.holdOf(holdId).expiresAt);
        vault.releaseExpired(holdId);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.HoldClosed.selector, holdId));
        vault.releaseExpired(holdId);
    }

    function test_releaseExpired_revertsForUnknownHold() public {
        bytes32 unknown = keccak256("nothing");
        vm.expectRevert(abi.encodeWithSelector(HoldVault.UnknownHold.selector, unknown));
        vault.releaseExpired(unknown);
    }

    // ---------- money is conserved ----------

    function testFuzz_settle_conservesMoney(uint128 first, uint128 second, bool expire) public {
        first = uint128(bound(first, 1, AMOUNT));
        second = uint128(bound(second, 0, AMOUNT - first));
        vm.startPrank(captureKey);
        vault.capture(holdId, first, ITEMS);
        if (second > 0) vault.capture(holdId, second, ITEMS);
        vm.stopPrank();

        uint256 captured = uint256(first) + second;
        if (captured < AMOUNT) {
            if (expire) {
                vm.warp(vault.holdOf(holdId).expiresAt);
                vault.releaseExpired(holdId);
            } else {
                vm.prank(captureKey);
                vault.release(holdId);
            }
        }
        HoldVault.Hold memory h = vault.holdOf(holdId);
        assertEq(uint256(h.captured) + h.released, AMOUNT);
        assertEq(token.balanceOf(payout), captured);
        assertEq(token.balanceOf(payer), 100e6 - captured);
        assertEq(token.balanceOf(address(vault)), 0);
        assertEq(uint8(h.status), uint8(HoldVault.Status.Closed));
    }
}
