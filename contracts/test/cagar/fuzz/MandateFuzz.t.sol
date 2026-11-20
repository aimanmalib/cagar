// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {HoldVault} from "../../../src/HoldVault.sol";
import {MandateBook} from "../../../src/MandateBook.sol";
import {MandateBase} from "../MandateBase.sol";

/// @notice Property tests for mandates and agent holds: whatever the agent asks for, the mandate's
///         limits hold, and only the owner can stop a mandate.
contract MandateFuzzTest is MandateBase {
    // ---------- registerMandate / permitAndRegister ----------

    function testFuzz_register_storesAnyValidMandate(
        uint128 perHold,
        uint128 exposure,
        uint64 maxHold,
        uint64 validFor,
        uint256 listLen,
        bytes32 salt
    ) public {
        listLen = bound(listLen, 1, book.MAX_MERCHANTS());
        MandateBook.Mandate memory m = mandate();
        m.maxPerHold = perHold;
        m.maxOpenExposure = exposure;
        m.maxHoldSeconds = maxHold;
        m.validUntil =
            uint64(bound(validFor, 0, type(uint64).max - block.timestamp)) + uint64(block.timestamp);
        m.salt = salt;
        m.merchants = new address[](listLen);
        for (uint256 i = 0; i < listLen; ++i) {
            m.merchants[i] = address(uint160(uint256(keccak256(abi.encode(salt, i)))));
        }

        bytes32 id = register(m);
        MandateBook.Mandate memory stored = book.mandateOf(id);
        assertEq(id, book.mandateIdOf(m));
        assertEq(stored.maxPerHold, perHold);
        assertEq(stored.maxOpenExposure, exposure);
        assertEq(stored.maxHoldSeconds, maxHold);
        assertEq(stored.validUntil, m.validUntil);
        assertEq(keccak256(abi.encode(stored.merchants)), keccak256(abi.encode(m.merchants)));
    }

    function testFuzz_register_rejectsBadMerchantList(uint256 listLen) public {
        listLen = bound(listLen, 0, 64);
        vm.assume(listLen == 0 || listLen > book.MAX_MERCHANTS());
        MandateBook.Mandate memory m = mandate();
        m.merchants = new address[](listLen);
        bytes memory sig = signWith(mOwnerKey, book.mandateIdOf(m));
        vm.expectRevert(abi.encodeWithSelector(MandateBook.BadMerchantList.selector, listLen));
        book.registerMandate(m, sig);
    }

    function testFuzz_register_rejectsAnyOtherSigner(uint256 key) public {
        key = bound(key, 1, SECP256K1_ORDER - 1);
        vm.assume(key != mOwnerKey);
        MandateBook.Mandate memory m = mandate();
        bytes memory sig = signWith(key, book.mandateIdOf(m));
        vm.expectRevert(MandateBook.BadOwnerSig.selector);
        book.registerMandate(m, sig);
    }

    function testFuzz_permitAndRegister_setsAllowance(uint256 value) public {
        vm.prank(mOwner);
        token.approve(address(vault), 0);
        MandateBook.PermitArgs memory p = permitArgs(value);
        bytes32 id = book.permitAndRegister(p, mandate(), signWith(mOwnerKey, book.mandateIdOf(mandate())));
        assertEq(token.allowance(mOwner, address(vault)), value);
        assertEq(book.mandateOf(id).owner, mOwner);
    }

    // ---------- revoke / revokeWithSig ----------

    function testFuzz_revoke_onlyOwner(address caller) public {
        bytes32 id = register(mandate());
        vm.prank(caller);
        if (caller != mOwner) {
            vm.expectRevert(abi.encodeWithSelector(MandateBook.NotMandateOwner.selector, caller));
            book.revoke(id);
            assertFalse(book.isRevoked(id));
        } else {
            book.revoke(id);
            assertTrue(book.isRevoked(id));
        }
    }

    function testFuzz_revokeWithSig_onlyBeforeDeadline(uint256 deadline, uint256 at) public {
        bytes32 id = register(mandate());
        deadline = bound(deadline, block.timestamp, block.timestamp + 365 days);
        bytes memory sig = signWith(
            mOwnerKey,
            keccak256(
                abi.encodePacked(
                    "\x19\x01",
                    book.DOMAIN_SEPARATOR(),
                    keccak256(abi.encode(book.REVOKE_TYPEHASH(), id, deadline))
                )
            )
        );
        vm.warp(bound(at, block.timestamp, deadline + 365 days));
        if (block.timestamp > deadline) vm.expectRevert(MandateBook.SignatureExpired.selector);
        vm.prank(relayer);
        book.revokeWithSig(id, deadline, sig);
        assertEq(book.isRevoked(id), block.timestamp <= deadline);
    }

    // ---------- reserve / settle (vault hooks) ----------

    function testFuzz_vaultHooks_onlyVault(address caller) public {
        vm.assume(caller != address(vault));
        bytes32 id = register(mandate());
        vm.startPrank(caller);
        vm.expectRevert(abi.encodeWithSelector(MandateBook.NotVault.selector, caller));
        book.reserve(id, bytes32(0), "", merchant, 1, 1);
        vm.expectRevert(abi.encodeWithSelector(MandateBook.NotVault.selector, caller));
        book.settle(id, 0);
        vm.stopPrank();
    }

    // ---------- authorizeByAgent ----------

    /// Any amount and hold length either fits the mandate and opens, or reverts with the named limit.
    function testFuzz_agentHold_respectsPerHoldAndLength(uint256 amountSeed, uint256 secondsSeed) public {
        bytes32 id = register(mandate());
        HoldVault.HoldQuote memory q = quote(REF, uint128(bound(amountSeed, 1, 4 * PER_HOLD)));
        q.holdSeconds = uint64(bound(secondsSeed, 1, 2 * MAX_HOLD));
        uint256 before = token.balanceOf(mOwner);

        if (q.amount > PER_HOLD) {
            _expectAgentRevert(
                id, q, abi.encodeWithSelector(MandateBook.OverPerHoldCap.selector, q.amount, PER_HOLD)
            );
        } else if (q.holdSeconds > MAX_HOLD) {
            _expectAgentRevert(
                id, q, abi.encodeWithSelector(MandateBook.HoldTooLong.selector, q.holdSeconds, MAX_HOLD)
            );
        } else {
            bytes32 holdId = agentHold(id, q);
            assertEq(vault.holdOf(holdId).payer, mOwner);
            assertEq(book.openExposure(id), q.amount);
            assertEq(token.balanceOf(mOwner), before - q.amount);
            return;
        }
        assertEq(book.openExposure(id), 0);
        assertEq(token.balanceOf(mOwner), before);
    }

    function testFuzz_agentHold_exposureNeverAboveCap(uint256 a1, uint256 a2, uint256 a3) public {
        bytes32 id = register(mandate());
        uint256[3] memory seeds = [a1, a2, a3];
        uint256 open;
        for (uint256 i = 0; i < 3; ++i) {
            HoldVault.HoldQuote memory q = quote(bytes32(i + 1), uint128(bound(seeds[i], 1, PER_HOLD)));
            if (open + q.amount > EXPOSURE) {
                _expectAgentRevert(
                    id,
                    q,
                    abi.encodeWithSelector(MandateBook.OverExposureCap.selector, open + q.amount, EXPOSURE)
                );
            } else {
                agentHold(id, q);
                open += q.amount;
            }
            assertEq(book.openExposure(id), open);
            assertLe(book.openExposure(id), EXPOSURE);
        }
    }

    function testFuzz_agentHold_rejectsAnyOtherAgentKey(uint256 key) public {
        key = bound(key, 1, SECP256K1_ORDER - 1);
        vm.assume(key != agentKey);
        bytes32 id = register(mandate());
        HoldVault.HoldQuote memory q = quote(REF, AMOUNT);
        uint256 deadline = block.timestamp + 5 minutes;
        bytes memory qs = quoteSig(q, quoteSignerKey);
        bytes memory as_ = agentSig(id, q, deadline, key);
        vm.expectRevert(abi.encodeWithSelector(MandateBook.AgentMismatch.selector, vm.addr(key), agent));
        vault.authorizeByAgent(id, q, qs, deadline, as_);
    }

    /// Capturing or releasing any part of an agent hold lowers exposure by exactly that part.
    function testFuzz_agentHold_settleLowersExposure(uint256 amountSeed, uint256 captureSeed) public {
        bytes32 id = register(mandate());
        HoldVault.HoldQuote memory q = quote(REF, uint128(bound(amountSeed, 1, PER_HOLD)));
        bytes32 holdId = agentHold(id, q);
        uint128 taken = uint128(bound(captureSeed, 0, q.amount));
        vm.startPrank(captureKey);
        if (taken > 0) vault.capture(holdId, taken, bytes32(0));
        assertEq(book.openExposure(id), q.amount - taken);
        if (taken < q.amount) vault.release(holdId);
        vm.stopPrank();
        assertEq(book.openExposure(id), 0);
        assertEq(token.balanceOf(payout), taken);
    }

    function _expectAgentRevert(bytes32 id, HoldVault.HoldQuote memory q, bytes memory err) internal {
        uint256 deadline = block.timestamp + 5 minutes;
        bytes memory qs = quoteSig(q, quoteSignerKey);
        bytes memory as_ = agentSig(id, q, deadline, agentKey);
        vm.expectRevert(err);
        vault.authorizeByAgent(id, q, qs, deadline, as_);
    }
}
