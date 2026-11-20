// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {HoldVault} from "../../src/HoldVault.sol";
import {MandateBook} from "../../src/MandateBook.sol";
import {MerchantRegistry} from "../../src/MerchantRegistry.sol";
import {Signing} from "../Signing.sol";

interface ITUSD8Full is IERC20 {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
    function authorizationState(address, bytes32) external view returns (bool);
    function nonces(address) external view returns (uint256);
}

/// @notice The Cagar contracts against the REAL tUSD8 on a local fork of Aevum testnet: guest holds
///         through EIP-3009 `receiveWithAuthorization`, agent holds through an EIP-2612 permit.
///         No funds needed: `deal` writes balances into the fork only. Run with: make test-fork
contract CagarForkTest is Test {
    ITUSD8Full constant TUSD8 = ITUSD8Full(0x456569838f1d43009A91ebA4263147Afd7233483);

    MerchantRegistry internal registry;
    HoldVault internal vault;
    MandateBook internal book;

    address internal merchant = makeAddr("merchant");
    address internal payout = makeAddr("payout");
    address internal captureKey = makeAddr("captureKey");
    address internal relayer = makeAddr("relayer");
    address internal quoteSigner;
    uint256 internal quoteSignerKey;

    function setUp() public {
        assertEq(block.chainid, 44005, "run with --fork-url aevum");
        (quoteSigner, quoteSignerKey) = makeAddrAndKey("quoteSigner");
        registry = new MerchantRegistry(address(this));
        registry.register(merchant, "Fork Homestay", payout, captureKey, quoteSigner);
        vault = new HoldVault(TUSD8, registry);
        book = vault.mandates();
    }

    /// Cycle (a) with the real token: authorize -> two captures -> release of the rest.
    function test_realTusd8_guestHoldCycle() public {
        (address guest, uint256 key) = makeAddrAndKey("guest");
        deal(address(TUSD8), guest, 10e6);
        GuestAuth memory g = _guestAuth(guest, key, 2e6);

        bytes32 holdId = _submit(g.terms, g);
        assertTrue(TUSD8.authorizationState(guest, g.nonce));
        assertEq(TUSD8.balanceOf(address(vault)), 2e6);

        vm.startPrank(captureKey);
        vault.capture(holdId, 150_000, keccak256("Late check-out 0.15"));
        vault.capture(holdId, 200_000, keccak256("Extra cleaning 0.20"));
        vault.release(holdId);
        vm.stopPrank();

        assertEq(TUSD8.balanceOf(payout), 350_000);
        assertEq(TUSD8.balanceOf(guest), 10e6 - 350_000);
        assertEq(TUSD8.balanceOf(address(vault)), 0);
    }

    /// The real token refuses a replayed authorisation and terms the guest did not sign.
    function test_realTusd8_replayAndTamperRejected() public {
        (address guest, uint256 key) = makeAddrAndKey("guest");
        deal(address(TUSD8), guest, 10e6);
        GuestAuth memory g = _guestAuth(guest, key, 2e6);

        HoldVault.Terms memory tampered = _guestAuth(guest, key, 2e6).terms; // a copy, not an alias of g.terms
        tampered.amount = 3e6;
        vm.expectRevert();
        _submit(tampered, g);

        bytes32 holdId = _submit(g.terms, g);
        vm.prank(captureKey);
        vault.release(holdId);
        // Same signature for a new reference: the vault derives a different nonce, so the token rejects it.
        HoldVault.Terms memory other = _guestAuth(guest, key, 2e6).terms;
        other.merchantRef = keccak256("another");
        vm.expectRevert();
        _submit(other, g);
        // And the original authorisation cannot be used twice.
        assertTrue(TUSD8.authorizationState(guest, g.nonce));
        assertEq(TUSD8.balanceOf(guest), 10e6);
    }

    /// Cycle (c) with the real token: permit + mandate -> agent hold -> capture -> expiry release.
    function test_realTusd8_permitMandateAgentHold() public {
        (address owner, uint256 ownerKey) = makeAddrAndKey("mandateOwner");
        (address agent, uint256 agentKey) = makeAddrAndKey("agent");
        deal(address(TUSD8), owner, 10e6);

        bytes32 id = _permitAndRegister(owner, ownerKey, agent);
        assertEq(TUSD8.allowance(owner, address(vault)), 3e6);
        assertEq(TUSD8.nonces(owner), 1);

        bytes32 holdId = _agentHold(id, _quote(keccak256("agent-booking"), 1_200_000), agentKey);
        assertEq(book.openExposure(id), 1_200_000);
        assertEq(TUSD8.balanceOf(owner), 10e6 - 1_200_000);

        vm.prank(captureKey);
        vault.capture(holdId, 400_000, keccak256("Breakfast 0.40"));
        vm.warp(block.timestamp + 601);
        vault.releaseExpired(holdId);

        assertEq(book.openExposure(id), 0);
        assertEq(TUSD8.balanceOf(payout), 400_000);
        assertEq(TUSD8.balanceOf(owner), 10e6 - 400_000);
        assertEq(TUSD8.balanceOf(agent), 0);
        assertEq(TUSD8.allowance(owner, address(vault)), 3e6 - 1_200_000);
    }

    /// A permit the relayer already submitted on its own still lets the mandate register.
    function test_realTusd8_permitFrontRunStillRegisters() public {
        (address owner, uint256 ownerKey) = makeAddrAndKey("mandateOwner");
        MandateBook.Mandate memory m = _mandate(owner, makeAddr("agent"));
        MandateBook.PermitArgs memory p = _permit(owner, ownerKey, 3e6);
        _directPermit(owner, p);

        bytes32 id = book.permitAndRegister(p, m, _sig(ownerKey, book.mandateIdOf(m)));
        assertEq(book.mandateOf(id).owner, owner);
    }

    // ---------------------------------------------------------------- helpers

    function _directPermit(address owner, MandateBook.PermitArgs memory p) internal {
        (bool ok,) = address(TUSD8)
            .call(
                abi.encodeWithSignature(
                    "permit(address,address,uint256,uint256,uint8,bytes32,bytes32)",
                    owner,
                    address(vault),
                    p.value,
                    p.deadline,
                    p.v,
                    p.r,
                    p.s
                )
            );
        assertTrue(ok, "direct permit failed");
    }

    struct GuestAuth {
        HoldVault.Terms terms;
        bytes32 nonce;
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    function _guestAuth(address guest, uint256 key, uint128 amount)
        internal
        view
        returns (GuestAuth memory g)
    {
        g.terms = HoldVault.Terms({
            merchant: merchant,
            merchantRef: keccak256("fork-stay-1"),
            payer: guest,
            amount: amount,
            expiresAt: uint64(block.timestamp + 1 days)
        });
        g.nonce = vault.authorizationNonce(
            vault.holdIdOf(merchant, g.terms.merchantRef), guest, amount, g.terms.expiresAt
        );
        Signing.Auth memory auth = Signing.Auth({
            from: guest,
            to: address(vault),
            value: amount,
            validAfter: 0,
            validBefore: block.timestamp + 1 hours,
            nonce: g.nonce
        });
        (g.v, g.r, g.s) = Signing.signReceive(vm, key, TUSD8.DOMAIN_SEPARATOR(), auth);
    }

    function _submit(HoldVault.Terms memory t, GuestAuth memory g) internal returns (bytes32) {
        vm.prank(relayer);
        return vault.authorizeWithReceive(t, 0, block.timestamp + 1 hours, g.v, g.r, g.s);
    }

    function _permitAndRegister(address owner, uint256 ownerKey, address agent) internal returns (bytes32) {
        MandateBook.Mandate memory m = _mandate(owner, agent);
        MandateBook.PermitArgs memory p = _permit(owner, ownerKey, 3e6);
        vm.prank(relayer);
        return book.permitAndRegister(p, m, _sig(ownerKey, book.mandateIdOf(m)));
    }

    function _quote(bytes32 ref, uint128 amount) internal view returns (HoldVault.HoldQuote memory) {
        return HoldVault.HoldQuote({
            merchant: merchant,
            merchantRef: ref,
            amount: amount,
            holdSeconds: 600,
            quoteDeadline: uint64(block.timestamp + 5 minutes)
        });
    }

    function _mandate(address owner, address agent) internal view returns (MandateBook.Mandate memory m) {
        address[] memory list = new address[](1);
        list[0] = merchant;
        m = MandateBook.Mandate({
            owner: owner,
            agent: agent,
            maxPerHold: 1_500_000,
            maxOpenExposure: 3_000_000,
            maxHoldSeconds: 1 days,
            validUntil: uint64(block.timestamp + 7 days),
            merchants: list,
            salt: keccak256("fork")
        });
    }

    function _permit(address owner, uint256 key, uint256 value)
        internal
        view
        returns (MandateBook.PermitArgs memory p)
    {
        p.value = value;
        p.deadline = block.timestamp + 1 hours;
        uint256 nonce = TUSD8.nonces(owner);
        (p.v, p.r, p.s) = Signing.signPermit(
            vm, key, TUSD8.DOMAIN_SEPARATOR(), owner, address(vault), value, nonce, p.deadline
        );
    }

    function _agentHold(bytes32 id, HoldVault.HoldQuote memory q, uint256 agentKey)
        internal
        returns (bytes32)
    {
        bytes32 quoteHash = vault.quoteHashOf(q);
        uint256 deadline = block.timestamp + 5 minutes;
        bytes memory qs = _sig(quoteSignerKey, vault.quoteDigest(quoteHash));
        bytes memory as_ = _sig(agentKey, vault.holdRequestDigest(id, quoteHash, deadline));
        vm.prank(relayer);
        return vault.authorizeByAgent(id, q, qs, deadline, as_);
    }

    function _sig(uint256 key, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }
}
