// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {HoldVault} from "../../src/HoldVault.sol";
import {MandateBook} from "../../src/MandateBook.sol";
import {MandateBase} from "./MandateBase.sol";

/// @dev `authorizeByAgent`: the happy path, every limit the mandate enforces, and open exposure going
///      up on a hold and down on capture, release and expiry.
contract HoldVaultAgentTest is MandateBase {
    bytes32 internal mandateId;
    uint128 internal constant HOLD = 1_000_000;

    function setUp() public override {
        super.setUp();
        mandateId = register(mandate());
    }

    /// @dev Signs first, so `expectRevert` applies to the vault call and not to a view helper.
    function expectAgentRevert(
        HoldVault.HoldQuote memory q,
        uint256 quoteKey,
        uint256 agentKey_,
        bytes memory err
    ) internal {
        uint256 deadline = block.timestamp + 5 minutes;
        bytes memory qs = quoteSig(q, quoteKey);
        bytes memory as_ = agentSig(mandateId, q, deadline, agentKey_);
        vm.expectRevert(err);
        vault.authorizeByAgent(mandateId, q, qs, deadline, as_);
    }

    // ---------------------------------------------------------------- happy path

    function test_agentHold_pullsFromOwnerAndRaisesExposure() public {
        uint256 before = token.balanceOf(mOwner);
        bytes32 id = agentHold(mandateId, quote(REF, HOLD));
        HoldVault.Hold memory h = vault.holdOf(id);
        assertEq(h.payer, mOwner);
        assertEq(h.mandateId, mandateId);
        assertEq(h.authorized, HOLD);
        assertEq(h.expiresAt, block.timestamp + QUOTE_HOLD);
        assertEq(token.balanceOf(mOwner), before - HOLD);
        assertEq(token.balanceOf(address(vault)), HOLD);
        assertEq(book.openExposure(mandateId), HOLD);
    }

    function test_exposure_fallsOnCaptureAndRelease() public {
        bytes32 id = agentHold(mandateId, quote(REF, HOLD));
        vm.prank(captureKey);
        vault.capture(id, 150_000, keccak256("late check-out"));
        assertEq(book.openExposure(mandateId), HOLD - 150_000);
        vm.prank(captureKey);
        vault.release(id);
        assertEq(book.openExposure(mandateId), 0);
        assertEq(token.balanceOf(payout), 150_000);
    }

    function test_exposure_fallsOnExpiry() public {
        bytes32 id = agentHold(mandateId, quote(REF, HOLD));
        vm.warp(block.timestamp + QUOTE_HOLD);
        vault.releaseExpired(id);
        assertEq(book.openExposure(mandateId), 0);
        assertEq(token.balanceOf(mOwner), 100e6);
    }

    function test_exposure_freedCapacityAllowsNewHold() public {
        bytes32 a = agentHold(mandateId, quote(keccak256("a"), PER_HOLD));
        agentHold(mandateId, quote(keccak256("b"), PER_HOLD)); // exposure now 3.00 = cap
        vm.prank(captureKey);
        vault.release(a);
        agentHold(mandateId, quote(keccak256("c"), PER_HOLD));
        assertEq(book.openExposure(mandateId), EXPOSURE);
    }

    // ---------------------------------------------------------------- quote checks

    function test_revert_QuoteExpired() public {
        HoldVault.HoldQuote memory q = quote(REF, HOLD);
        vm.warp(q.quoteDeadline + 1);
        expectAgentRevert(
            q, quoteSignerKey, agentKey, abi.encodeWithSelector(HoldVault.QuoteExpired.selector)
        );
    }

    function test_revert_BadQuoteSig() public {
        expectAgentRevert(
            quote(REF, HOLD),
            otherQuoteSignerKey,
            agentKey,
            abi.encodeWithSelector(HoldVault.BadQuoteSig.selector)
        );
    }

    function test_revert_BadQuoteSig_tamperedAmount() public {
        HoldVault.HoldQuote memory q = quote(REF, HOLD);
        uint256 deadline = block.timestamp + 5 minutes;
        bytes memory qs = quoteSig(q, quoteSignerKey);
        q.amount = PER_HOLD; // agent or relayer edits the signed quote
        bytes memory as_ = agentSig(mandateId, q, deadline, agentKey);
        vm.expectRevert(HoldVault.BadQuoteSig.selector);
        vault.authorizeByAgent(mandateId, q, qs, deadline, as_);
    }

    function test_revert_UnknownMerchant() public {
        HoldVault.HoldQuote memory q = quote(REF, HOLD);
        q.merchant = makeAddr("lureListing");
        expectAgentRevert(
            q,
            quoteSignerKey,
            agentKey,
            abi.encodeWithSelector(HoldVault.UnknownMerchant.selector, q.merchant)
        );
    }

    // ---------------------------------------------------------------- agent checks

    function test_revert_BadAgentSig_expiredRequest() public {
        HoldVault.HoldQuote memory q = quote(REF, HOLD);
        uint256 deadline = block.timestamp + 1;
        bytes memory qs = quoteSig(q, quoteSignerKey);
        bytes memory as_ = agentSig(mandateId, q, deadline, agentKey);
        vm.warp(deadline + 1);
        vm.expectRevert(HoldVault.BadAgentSig.selector);
        vault.authorizeByAgent(mandateId, q, qs, deadline, as_);
    }

    function test_revert_BadAgentSig_malformed() public {
        HoldVault.HoldQuote memory q = quote(REF, HOLD);
        bytes memory qs = quoteSig(q, quoteSignerKey);
        vm.expectRevert(MandateBook.BadAgentSig.selector);
        vault.authorizeByAgent(mandateId, q, qs, block.timestamp + 60, hex"1234");
    }

    function test_revert_AgentMismatch() public {
        (address stranger, uint256 strangerKey) = makeAddrAndKey("stranger");
        expectAgentRevert(
            quote(REF, HOLD),
            quoteSignerKey,
            strangerKey,
            abi.encodeWithSelector(MandateBook.AgentMismatch.selector, stranger, agent)
        );
    }

    // ---------------------------------------------------------------- mandate limits

    function test_revert_MandateRevoked() public {
        vm.prank(mOwner);
        book.revoke(mandateId);
        expectAgentRevert(
            quote(REF, HOLD),
            quoteSignerKey,
            agentKey,
            abi.encodeWithSelector(MandateBook.MandateRevoked.selector, mandateId)
        );
    }

    function test_revoke_keepsOpenHoldsSettleable() public {
        bytes32 id = agentHold(mandateId, quote(REF, HOLD));
        vm.prank(mOwner);
        book.revoke(mandateId);
        vm.prank(captureKey);
        vault.capture(id, HOLD, keccak256("full"));
        assertEq(book.openExposure(mandateId), 0);
    }

    function test_revert_MandateExpired() public {
        vm.warp(block.timestamp + 7 days + 1);
        expectAgentRevert(
            quote(REF, HOLD),
            quoteSignerKey,
            agentKey,
            abi.encodeWithSelector(MandateBook.MandateExpired.selector, mandateId)
        );
    }

    function test_revert_UnknownMandate() public {
        mandateId = keccak256("nothing");
        expectAgentRevert(
            quote(REF, HOLD),
            quoteSignerKey,
            agentKey,
            abi.encodeWithSelector(MandateBook.UnknownMandate.selector, mandateId)
        );
    }

    function test_revert_MerchantNotAllowed() public {
        HoldVault.HoldQuote memory q = quote(REF, HOLD);
        q.merchant = otherMerchant;
        expectAgentRevert(
            q,
            otherQuoteSignerKey,
            agentKey,
            abi.encodeWithSelector(MandateBook.MerchantNotAllowed.selector, otherMerchant)
        );
    }

    function test_revert_OverPerHoldCap() public {
        expectAgentRevert(
            quote(REF, PER_HOLD + 1),
            quoteSignerKey,
            agentKey,
            abi.encodeWithSelector(MandateBook.OverPerHoldCap.selector, PER_HOLD + 1, PER_HOLD)
        );
    }

    function test_revert_HoldTooLong() public {
        HoldVault.HoldQuote memory q = quote(REF, HOLD);
        q.holdSeconds = MAX_HOLD + 1;
        expectAgentRevert(
            q,
            quoteSignerKey,
            agentKey,
            abi.encodeWithSelector(MandateBook.HoldTooLong.selector, MAX_HOLD + 1, MAX_HOLD)
        );
    }

    function test_revert_OverExposureCap() public {
        agentHold(mandateId, quote(keccak256("a"), PER_HOLD));
        agentHold(mandateId, quote(keccak256("b"), PER_HOLD));
        expectAgentRevert(
            quote(keccak256("c"), 1),
            quoteSignerKey,
            agentKey,
            abi.encodeWithSelector(MandateBook.OverExposureCap.selector, EXPOSURE + 1, EXPOSURE)
        );
    }

    // ---------------------------------------------------------------- vault checks reused

    function test_revert_HoldExists_onRepeat() public {
        agentHold(mandateId, quote(REF, HOLD));
        bytes32 id = vault.holdIdOf(merchant, REF);
        expectAgentRevert(
            quote(REF, HOLD),
            quoteSignerKey,
            agentKey,
            abi.encodeWithSelector(HoldVault.HoldExists.selector, id)
        );
        assertEq(book.openExposure(mandateId), HOLD); // the failed repeat did not count
    }

    function test_revert_MerchantInactive() public {
        vm.prank(owner);
        registry.setActive(merchant, false);
        expectAgentRevert(
            quote(REF, HOLD),
            quoteSignerKey,
            agentKey,
            abi.encodeWithSelector(HoldVault.MerchantInactive.selector, merchant)
        );
    }

    function test_agentCannotCaptureOrRelease() public {
        bytes32 id = agentHold(mandateId, quote(REF, HOLD));
        vm.startPrank(agent);
        vm.expectRevert(abi.encodeWithSelector(HoldVault.NotCaptureKey.selector, agent));
        vault.capture(id, 1, bytes32(0));
        vm.expectRevert(abi.encodeWithSelector(HoldVault.NotCaptureKey.selector, agent));
        vault.release(id);
        vm.stopPrank();
    }
}
