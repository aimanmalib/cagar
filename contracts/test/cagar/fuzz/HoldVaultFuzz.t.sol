// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {HoldVault} from "../../../src/HoldVault.sol";
import {VaultBase} from "../VaultBase.sol";

/// @notice Property tests for guest holds: authorize, capture, release, releaseExpired.
contract HoldVaultFuzzTest is VaultBase {
    uint128 internal constant PAYER_FUNDS = 100e6;

    function _amount(uint256 seed) internal pure returns (uint128) {
        return uint128(bound(seed, 1, PAYER_FUNDS));
    }

    function _open(bytes32 ref, uint128 amount, uint64 holdSeconds) internal returns (bytes32) {
        HoldVault.Terms memory t = terms(ref, amount);
        t.expiresAt = uint64(block.timestamp) + holdSeconds;
        (uint8 v, bytes32 r, bytes32 s) = sign(t);
        return submit(t, v, r, s);
    }

    // ---------- authorizeWithReceive ----------

    function testFuzz_authorize_locksExactAmount(bytes32 ref, uint256 amountSeed, uint256 secondsSeed)
        public
    {
        uint128 amount = _amount(amountSeed);
        uint64 holdSeconds = uint64(bound(secondsSeed, 1, 365 days));
        bytes32 holdId = _open(ref, amount, holdSeconds);

        HoldVault.Hold memory h = vault.holdOf(holdId);
        assertEq(h.payer, payer);
        assertEq(h.merchant, merchant);
        assertEq(h.authorized, amount);
        assertEq(h.captured, 0);
        assertEq(h.expiresAt, block.timestamp + holdSeconds);
        assertEq(vault.remaining(holdId), amount);
        assertEq(token.balanceOf(address(vault)), amount);
        assertEq(token.balanceOf(payer), PAYER_FUNDS - amount);
    }

    /// A submitter cannot change any term the payer signed: the nonce binds them all.
    function testFuzz_authorize_tamperedTermsRevert(uint256 amountSeed, uint256 which, uint256 delta) public {
        HoldVault.Terms memory t = terms(REF, _amount(amountSeed));
        (uint8 v, bytes32 r, bytes32 s) = sign(t);
        delta = bound(delta, 1, 1e6);
        which = bound(which, 0, 2);
        if (which == 0) t.amount = t.amount > delta ? t.amount - uint128(delta) : t.amount + uint128(delta);
        else if (which == 1) t.expiresAt += uint64(delta);
        else t.merchantRef = keccak256(abi.encode(t.merchantRef, delta));

        vm.expectRevert();
        submit(t, v, r, s);
        assertEq(token.balanceOf(address(vault)), 0);
    }

    function testFuzz_authorize_sameRefTwiceReverts(uint256 a1, uint256 a2) public {
        uint128 first = uint128(bound(a1, 1, PAYER_FUNDS / 2));
        uint128 second = uint128(bound(a2, 1, PAYER_FUNDS / 2));
        bytes32 holdId = _open(REF, first, HOLD_SECONDS);
        HoldVault.Terms memory t = terms(REF, second);
        (uint8 v, bytes32 r, bytes32 s) = sign(t);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.HoldExists.selector, holdId));
        submit(t, v, r, s);
    }

    // ---------- capture ----------

    function testFuzz_capture_twoPartsNeverExceedAuthorized(
        uint256 amountSeed,
        uint256 c1Seed,
        uint256 c2Seed
    ) public {
        uint128 amount = _amount(amountSeed);
        bytes32 holdId = _open(REF, amount, HOLD_SECONDS);
        uint128 c1 = uint128(bound(c1Seed, 1, amount));
        uint128 left = amount - c1;

        vm.startPrank(captureKey);
        vault.capture(holdId, c1, keccak256("first"));
        if (left == 0) {
            vm.expectRevert(abi.encodeWithSelector(HoldVault.HoldClosed.selector, holdId));
            vault.capture(holdId, 1, keccak256("second"));
        } else {
            uint128 c2 = uint128(bound(c2Seed, 1, uint256(left) * 2));
            if (c2 > left) {
                vm.expectRevert(abi.encodeWithSelector(HoldVault.ExceedsRemaining.selector, c2, left));
                vault.capture(holdId, c2, keccak256("second"));
                c2 = 0;
            } else {
                vault.capture(holdId, c2, keccak256("second"));
            }
            c1 += c2;
        }
        vm.stopPrank();

        HoldVault.Hold memory h = vault.holdOf(holdId);
        assertEq(h.captured, c1);
        assertLe(h.captured, h.authorized);
        assertEq(token.balanceOf(payout), c1);
        assertEq(token.balanceOf(address(vault)), amount - c1);
        assertEq(uint8(h.status), uint8(c1 == amount ? HoldVault.Status.Closed : HoldVault.Status.Open));
    }

    function testFuzz_capture_onlyCaptureKey(address caller, uint256 amountSeed) public {
        vm.assume(caller != captureKey);
        bytes32 holdId = _open(REF, _amount(amountSeed), HOLD_SECONDS);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.NotCaptureKey.selector, caller));
        vm.prank(caller);
        vault.capture(holdId, 1, bytes32(0));
    }

    function testFuzz_capture_afterExpiryReverts(uint256 amountSeed, uint256 lateBy) public {
        bytes32 holdId = _open(REF, _amount(amountSeed), HOLD_SECONDS);
        vm.warp(block.timestamp + HOLD_SECONDS + bound(lateBy, 0, 365 days));
        vm.expectRevert(abi.encodeWithSelector(HoldVault.HoldExpired.selector, holdId));
        vm.prank(captureKey);
        vault.capture(holdId, 1, bytes32(0));
    }

    // ---------- release ----------

    function testFuzz_release_returnsEverythingNotCaptured(
        uint256 amountSeed,
        uint256 captureSeed,
        uint256 warpBy
    ) public {
        uint128 amount = _amount(amountSeed);
        bytes32 holdId = _open(REF, amount, HOLD_SECONDS);
        uint128 taken = uint128(bound(captureSeed, 0, amount - 1));
        vm.startPrank(captureKey);
        if (taken > 0) vault.capture(holdId, taken, bytes32(0));
        vm.warp(block.timestamp + bound(warpBy, 0, 2 * HOLD_SECONDS));
        vault.release(holdId);
        vm.stopPrank();

        HoldVault.Hold memory h = vault.holdOf(holdId);
        assertEq(h.released, amount - taken);
        assertEq(h.captured + h.released, h.authorized);
        assertEq(token.balanceOf(payer), PAYER_FUNDS - taken);
        assertEq(token.balanceOf(address(vault)), 0);
        assertEq(vault.remaining(holdId), 0);
    }

    function testFuzz_release_onlyCaptureKey(address caller) public {
        vm.assume(caller != captureKey);
        bytes32 holdId = openHold();
        vm.expectRevert(abi.encodeWithSelector(HoldVault.NotCaptureKey.selector, caller));
        vm.prank(caller);
        vault.release(holdId);
    }

    // ---------- releaseExpired ----------

    function testFuzz_releaseExpired_anyoneAfterExpiryOnly(address caller, uint256 amountSeed, uint256 at)
        public
    {
        uint128 amount = _amount(amountSeed);
        bytes32 holdId = _open(REF, amount, HOLD_SECONDS);
        uint256 expiresAt = vault.holdOf(holdId).expiresAt;
        at = bound(at, block.timestamp, expiresAt + 365 days);
        vm.warp(at);
        vm.prank(caller);
        if (at < expiresAt) {
            vm.expectRevert(abi.encodeWithSelector(HoldVault.HoldNotExpired.selector, holdId));
            vault.releaseExpired(holdId);
            assertEq(vault.remaining(holdId), amount);
        } else {
            vault.releaseExpired(holdId);
            assertEq(vault.remaining(holdId), 0);
            assertEq(token.balanceOf(payer), PAYER_FUNDS);
            assertEq(token.balanceOf(address(vault)), 0);
        }
    }

    function testFuzz_unknownHoldReverts(bytes32 holdId) public {
        vm.expectRevert(abi.encodeWithSelector(HoldVault.UnknownHold.selector, holdId));
        vault.releaseExpired(holdId);
    }
}
