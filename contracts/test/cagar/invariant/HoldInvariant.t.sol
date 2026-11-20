// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {HoldVault} from "../../../src/HoldVault.sol";
import {MandateBook} from "../../../src/MandateBook.sol";
import {MandateBase} from "../MandateBase.sol";
import {HoldHandler} from "./HoldHandler.sol";

/// @notice Invariants of the vault and mandate book under random sequences of calls (ADR 0005).
contract HoldInvariantTest is MandateBase {
    HoldHandler internal handler;
    uint256 internal supplyAtStart;

    function setUp() public override {
        super.setUp();
        bytes32[] memory ids = new bytes32[](3);
        for (uint256 i = 0; i < ids.length; ++i) {
            MandateBook.Mandate memory m = mandate();
            m.salt = bytes32(i);
            m.validUntil = uint64(block.timestamp + 3650 days);
            m.maxPerHold = PER_HOLD / uint128(i + 1);
            ids[i] = register(m);
        }
        handler = new HoldHandler(
            vault,
            HoldHandler.Keys({
                payer: payerKey,
                quoteSigner: quoteSignerKey,
                agent: agentKey,
                mandateOwner: mOwner,
                registryOwner: owner,
                captureKey: captureKey,
                merchant: merchant
            }),
            ids
        );
        supplyAtStart = token.totalSupply();
        targetContract(address(handler));
    }

    /// The vault holds exactly what open holds still lock: no more, no less.
    function invariant_vaultBalanceEqualsOpenRemaining() public view {
        uint256 sum;
        for (uint256 i = 0; i < handler.holdCount(); ++i) {
            sum += vault.remaining(handler.holdIds(i));
        }
        assertEq(token.balanceOf(address(vault)), sum);
        assertEq(handler.ghostAuthorized(), handler.ghostCaptured() + handler.ghostReleased() + sum);
    }

    /// Per hold: captured never exceeds authorized; a closed hold has paid out or returned all of it.
    function invariant_holdAccounting() public view {
        for (uint256 i = 0; i < handler.holdCount(); ++i) {
            HoldVault.Hold memory h = vault.holdOf(handler.holdIds(i));
            assertLe(h.captured, h.authorized);
            assertLe(uint256(h.captured) + h.released, h.authorized);
            if (h.status == HoldVault.Status.Closed) assertEq(h.captured + h.released, h.authorized);
            else assertEq(h.released, 0);
        }
    }

    /// A mandate's open exposure is the sum of what its open holds still lock, and never above its cap.
    function invariant_exposureMatchesOpenAgentHolds() public view {
        for (uint256 j = 0; j < handler.mandateCount(); ++j) {
            bytes32 id = handler.mandateIds(j);
            uint256 sum;
            for (uint256 i = 0; i < handler.holdCount(); ++i) {
                bytes32 holdId = handler.holdIds(i);
                if (vault.holdOf(holdId).mandateId == id) sum += vault.remaining(holdId);
            }
            assertEq(book.openExposure(id), sum);
            assertLe(book.openExposure(id), book.mandateOf(id).maxOpenExposure);
        }
    }

    /// Money only moves between payers, the vault and the merchant's payout address. The agent and the
    /// relayer never receive anything; no tokens are created or lost.
    function invariant_moneyStaysWithPayersVaultAndPayout() public view {
        assertEq(token.totalSupply(), supplyAtStart);
        assertEq(
            token.balanceOf(payer) + token.balanceOf(mOwner) + token.balanceOf(address(vault))
                + token.balanceOf(payout),
            supplyAtStart
        );
        assertEq(token.balanceOf(payout), handler.ghostCaptured());
        assertEq(token.balanceOf(agent), 0);
        assertEq(token.balanceOf(relayer), 0);
    }

    /// The handler's paths must do real work, or the invariants above would pass without testing
    /// anything. A fixed sequence through every action, checked call by call.
    function test_handlerPathsDoRealWork() public {
        handler.authorizeGuest(2e6, 1 hours);
        handler.authorizeAgent(0, 1e6, 1 hours);
        handler.authorizeAgent(1, 1e6, 1 hours);
        assertEq(handler.holdCount(), 3);
        handler.capture(0, 1);
        handler.capture(1, 1);
        assertEq(handler.calls("capture"), 2);
        handler.release(0);
        handler.revoke();
        handler.authorizeAgent(2, 1e6, 1 hours);
        assertEq(handler.holdCount(), 3, "revoked mandate opened a hold");
        handler.setMerchantActive(0);
        handler.authorizeGuest(1, 1);
        assertEq(handler.holdCount(), 3, "inactive merchant opened a hold");
        handler.releaseExpired(1, address(0xBEEF));
        handler.warp(1);
        assertEq(handler.calls("authorizeGuest") + handler.calls("authorizeAgent"), 3);
        assertEq(handler.calls("release") + handler.calls("releaseExpired"), 2);
        assertEq(handler.calls("revoke") + handler.calls("setMerchantActive") + handler.calls("warp"), 3);
        assertGt(handler.ghostCaptured(), 0);
        assertGt(handler.ghostReleased(), 0);
    }
}
