// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {HoldVault} from "../../src/HoldVault.sol";
import {MerchantRegistry} from "../../src/MerchantRegistry.sol";
import {MockUSD8} from "../../src/mocks/MockUSD8.sol";
import {VaultBase} from "./VaultBase.sol";

contract HoldVaultAuthorizeTest is VaultBase {
    function test_constructor_revertsOnZeroAddress() public {
        vm.expectRevert(HoldVault.ZeroAddress.selector);
        new HoldVault(IERC20(address(0)), registry);
        vm.expectRevert(HoldVault.ZeroAddress.selector);
        new HoldVault(IERC20(address(token)), MerchantRegistry(address(0)));
    }

    function test_authorize_locksFundsAndRecordsHold() public {
        HoldVault.Terms memory t = terms(REF, AMOUNT);
        (uint8 v, bytes32 r, bytes32 s) = sign(t);
        bytes32 expectedId = keccak256(abi.encode(merchant, REF));

        vm.expectEmit(true, true, true, true, address(vault));
        emit HoldVault.HoldAuthorized(expectedId, payer, merchant, REF, AMOUNT, t.expiresAt, bytes32(0));
        bytes32 holdId = submit(t, v, r, s);

        assertEq(holdId, expectedId);
        assertEq(token.balanceOf(address(vault)), AMOUNT);
        assertEq(token.balanceOf(payer), 100e6 - AMOUNT);
        assertEq(vault.remaining(holdId), AMOUNT);
        HoldVault.Hold memory h = vault.holdOf(holdId);
        assertEq(h.payer, payer);
        assertEq(h.merchant, merchant);
        assertEq(h.authorized, AMOUNT);
        assertEq(h.captured, 0);
        assertEq(h.released, 0);
        assertEq(h.expiresAt, t.expiresAt);
        assertEq(h.mandateId, bytes32(0));
        assertEq(uint8(h.status), uint8(HoldVault.Status.Open));
    }

    function test_authorize_nonceBindsAllTerms() public view {
        bytes32 holdId = vault.holdIdOf(merchant, REF);
        assertEq(
            vault.authorizationNonce(holdId, payer, AMOUNT, 1000),
            keccak256(abi.encode(holdId, payer, uint256(AMOUNT), uint64(1000)))
        );
    }

    function test_authorize_revertsWhenHoldExists() public {
        bytes32 holdId = openHold();
        HoldVault.Terms memory t = terms(REF, AMOUNT);
        (uint8 v, bytes32 r, bytes32 s) = sign(t);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.HoldExists.selector, holdId));
        submit(t, v, r, s);
    }

    function test_authorize_revertsForUnknownMerchant() public {
        address stranger = makeAddr("unregistered");
        HoldVault.Terms memory t = terms(REF, AMOUNT);
        t.merchant = stranger;
        (uint8 v, bytes32 r, bytes32 s) = sign(t);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.UnknownMerchant.selector, stranger));
        submit(t, v, r, s);
    }

    function test_authorize_revertsForInactiveMerchant() public {
        vm.prank(owner);
        registry.setActive(merchant, false);
        HoldVault.Terms memory t = terms(REF, AMOUNT);
        (uint8 v, bytes32 r, bytes32 s) = sign(t);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.MerchantInactive.selector, merchant));
        submit(t, v, r, s);
    }

    function test_authorize_revertsOnZeroAmount() public {
        HoldVault.Terms memory t = terms(REF, 0);
        (uint8 v, bytes32 r, bytes32 s) = sign(t);
        vm.expectRevert(HoldVault.ZeroAmount.selector);
        submit(t, v, r, s);
    }

    function test_authorize_revertsOnZeroPayer() public {
        HoldVault.Terms memory t = terms(REF, AMOUNT);
        t.payer = address(0);
        vm.expectRevert(HoldVault.ZeroAddress.selector);
        vm.prank(relayer);
        vault.authorizeWithReceive(t, 0, block.timestamp + 1 hours, 27, bytes32(0), bytes32(0));
    }

    function test_authorize_revertsWhenExpiryNotInFuture() public {
        HoldVault.Terms memory t = terms(REF, AMOUNT);
        t.expiresAt = uint64(block.timestamp);
        (uint8 v, bytes32 r, bytes32 s) = sign(t);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.HoldExpired.selector, vault.holdIdOf(merchant, REF)));
        submit(t, v, r, s);
    }

    /// The relayer cannot change any term the payer signed: each change breaks the signature.
    function test_authorize_rejectsTamperedTerms() public {
        HoldVault.Terms memory t = terms(REF, AMOUNT);
        (uint8 v, bytes32 r, bytes32 s) = sign(t);

        HoldVault.Terms memory more = t;
        more.amount = AMOUNT + 1;
        vm.expectRevert(MockUSD8.InvalidSignature.selector);
        submit(more, v, r, s);

        HoldVault.Terms memory longer = terms(REF, AMOUNT);
        longer.expiresAt = t.expiresAt + 1 days;
        vm.expectRevert(MockUSD8.InvalidSignature.selector);
        submit(longer, v, r, s);

        HoldVault.Terms memory otherRef = terms(keccak256("booking-2"), AMOUNT);
        vm.expectRevert(MockUSD8.InvalidSignature.selector);
        submit(otherRef, v, r, s);

        address other = makeAddr("otherMerchant");
        vm.prank(owner);
        registry.register(other, "Other", payout, captureKey, quoteSigner);
        HoldVault.Terms memory otherMerchant = terms(REF, AMOUNT);
        otherMerchant.merchant = other;
        vm.expectRevert(MockUSD8.InvalidSignature.selector);
        submit(otherMerchant, v, r, s);

        assertEq(token.balanceOf(address(vault)), 0);
    }

    /// A signature made for another nonce scheme (e.g. a plain transfer) cannot open a hold.
    function test_authorize_rejectsForeignNonce() public {
        HoldVault.Terms memory t = terms(REF, AMOUNT);
        (uint8 v, bytes32 r, bytes32 s) = signRaw(t, keccak256("something else"));
        vm.expectRevert(MockUSD8.InvalidSignature.selector);
        submit(t, v, r, s);
    }

    function test_authorize_revertsWhenPayerLacksFunds() public {
        HoldVault.Terms memory t = terms(REF, 101e6);
        (uint8 v, bytes32 r, bytes32 s) = sign(t);
        vm.expectRevert();
        submit(t, v, r, s);
        assertEq(uint8(vault.holdOf(vault.holdIdOf(merchant, REF)).status), uint8(HoldVault.Status.None));
    }

    function test_views_unknownHoldIsEmpty() public view {
        bytes32 id = keccak256("nothing");
        assertEq(vault.remaining(id), 0);
        assertEq(uint8(vault.holdOf(id).status), uint8(HoldVault.Status.None));
    }

    function testFuzz_authorize_anyAmountAndDuration(uint128 amount, uint64 holdSeconds) public {
        amount = uint128(bound(amount, 1, 100e6));
        holdSeconds = uint64(bound(holdSeconds, 1, 365 days));
        HoldVault.Terms memory t = terms(REF, amount);
        t.expiresAt = uint64(block.timestamp) + holdSeconds;
        (uint8 v, bytes32 r, bytes32 s) = sign(t);
        bytes32 holdId = submit(t, v, r, s);
        assertEq(vault.remaining(holdId), amount);
        assertEq(token.balanceOf(address(vault)), amount);
    }
}
