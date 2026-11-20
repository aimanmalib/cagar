// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {HoldVault} from "../../../src/HoldVault.sol";
import {MandateBook} from "../../../src/MandateBook.sol";
import {MerchantRegistry} from "../../../src/MerchantRegistry.sol";
import {MockUSD8} from "../../../src/mocks/MockUSD8.sol";
import {Signing} from "../../Signing.sol";

/// @dev Drives random sequences of guest holds, agent holds, captures, releases, expiry, revokes and
///      merchant switches. Inputs are bounded so most calls do real work; calls that would only
///      revert return early instead.
contract HoldHandler is Test {
    struct Keys {
        uint256 payer;
        uint256 quoteSigner;
        uint256 agent;
        address mandateOwner;
        address registryOwner;
        address captureKey;
        address merchant;
    }

    uint128 internal constant MAX_GUEST_HOLD = 5e6;
    uint64 internal constant MAX_GUEST_SECONDS = 1 days;

    HoldVault public immutable vault;
    MockUSD8 public immutable token;
    MerchantRegistry public immutable registry;
    MandateBook public immutable book;
    Keys internal k;
    address public immutable payer;

    bytes32[] public holdIds;
    bytes32[] public mandateIds;
    uint256 internal refCounter;

    uint256 public ghostAuthorized;
    uint256 public ghostCaptured;
    uint256 public ghostReleased;
    mapping(bytes32 => uint256) public calls;

    constructor(HoldVault vault_, Keys memory keys, bytes32[] memory mandateIds_) {
        vault = vault_;
        token = MockUSD8(address(vault_.token()));
        registry = vault_.registry();
        book = vault_.mandates();
        k = keys;
        payer = vm.addr(keys.payer);
        mandateIds = mandateIds_;
    }

    // ---------------------------------------------------------------- open

    function authorizeGuest(uint256 amountSeed, uint256 secondsSeed) external {
        uint256 funds = token.balanceOf(payer);
        if (funds == 0 || !registry.merchantOf(k.merchant).active) return;
        uint128 amount = uint128(bound(amountSeed, 1, funds < MAX_GUEST_HOLD ? funds : MAX_GUEST_HOLD));
        HoldVault.Terms memory t = HoldVault.Terms({
            merchant: k.merchant,
            merchantRef: bytes32(++refCounter),
            payer: payer,
            amount: amount,
            expiresAt: uint64(block.timestamp + bound(secondsSeed, 1, MAX_GUEST_SECONDS))
        });
        bytes32 holdId = _submitGuest(t);
        _opened(holdId, t.amount, "authorizeGuest");
    }

    function authorizeAgent(uint256 mandateSeed, uint256 amountSeed, uint256 secondsSeed) external {
        bytes32 id = mandateIds[bound(mandateSeed, 0, mandateIds.length - 1)];
        (uint256 cap, uint64 maxSeconds) = _agentRoom(id);
        if (cap == 0 || !registry.merchantOf(k.merchant).active) return;

        HoldVault.HoldQuote memory q = HoldVault.HoldQuote({
            merchant: k.merchant,
            merchantRef: bytes32(++refCounter),
            amount: uint128(bound(amountSeed, 1, cap)),
            holdSeconds: uint64(bound(secondsSeed, 1, maxSeconds)),
            quoteDeadline: uint64(block.timestamp + 5 minutes)
        });
        bytes32 holdId = _submitAgent(id, q);
        _opened(holdId, q.amount, "authorizeAgent");
    }

    // ---------------------------------------------------------------- settle

    function capture(uint256 holdSeed, uint256 amountSeed) external {
        (bool ok, bytes32 holdId, HoldVault.Hold memory h) = _pickOpen(holdSeed);
        if (!ok || block.timestamp >= h.expiresAt || !registry.merchantOf(h.merchant).active) return;
        uint128 amount = uint128(bound(amountSeed, 1, h.authorized - h.captured));
        vm.prank(k.captureKey);
        vault.capture(holdId, amount, keccak256(abi.encode(holdId, amount)));
        ghostCaptured += amount;
        calls["capture"]++;
    }

    function release(uint256 holdSeed) external {
        (bool ok, bytes32 holdId, HoldVault.Hold memory h) = _pickOpen(holdSeed);
        if (!ok) return;
        vm.prank(k.captureKey);
        vault.release(holdId);
        ghostReleased += h.authorized - h.captured;
        calls["release"]++;
    }

    function releaseExpired(uint256 holdSeed, address caller) external {
        (bool ok, bytes32 holdId, HoldVault.Hold memory h) = _pickOpen(holdSeed);
        if (!ok) return;
        if (block.timestamp < h.expiresAt) vm.warp(h.expiresAt);
        vm.prank(caller);
        vault.releaseExpired(holdId);
        ghostReleased += h.authorized - h.captured;
        calls["releaseExpired"]++;
    }

    // ---------------------------------------------------------------- environment

    function warp(uint256 secondsSeed) external {
        vm.warp(block.timestamp + bound(secondsSeed, 1, 6 hours));
        calls["warp"]++;
    }

    /// @dev Revokes only the last mandate, so the others keep producing agent holds for the whole run.
    function revoke() external {
        bytes32 id = mandateIds[mandateIds.length - 1];
        if (book.isRevoked(id)) return;
        vm.prank(k.mandateOwner);
        book.revoke(id);
        calls["revoke"]++;
    }

    /// @dev Switches the merchant off one time in four, so holds also meet an inactive merchant.
    function setMerchantActive(uint8 seed) external {
        bool active = seed % 4 != 0;
        vm.prank(k.registryOwner);
        registry.setActive(k.merchant, active);
        calls["setMerchantActive"]++;
    }

    // ---------------------------------------------------------------- views for the invariants

    function holdCount() external view returns (uint256) {
        return holdIds.length;
    }

    function mandateCount() external view returns (uint256) {
        return mandateIds.length;
    }

    // ---------------------------------------------------------------- internals

    function _opened(bytes32 holdId, uint128 amount, bytes32 label) private {
        holdIds.push(holdId);
        ghostAuthorized += amount;
        calls[label]++;
    }

    /// @dev Picks the first open hold at or after a random index, wrapping around.
    function _pickOpen(uint256 seed) private view returns (bool, bytes32, HoldVault.Hold memory h) {
        uint256 n = holdIds.length;
        uint256 start = n == 0 ? 0 : seed % n;
        for (uint256 i = 0; i < n; ++i) {
            bytes32 id = holdIds[(start + i) % n];
            h = vault.holdOf(id);
            if (h.status == HoldVault.Status.Open) return (true, id, h);
        }
        return (false, bytes32(0), h);
    }

    /// @dev Largest hold the mandate still allows (0 when it allows none) and its longest hold.
    function _agentRoom(bytes32 id) private view returns (uint256 cap, uint64 maxSeconds) {
        MandateBook.Mandate memory m = book.mandateOf(id);
        if (book.isRevoked(id) || block.timestamp > m.validUntil) return (0, 0);
        cap = m.maxOpenExposure - book.openExposure(id);
        if (m.maxPerHold < cap) cap = m.maxPerHold;
        uint256 funds = token.balanceOf(m.owner);
        if (funds < cap) cap = funds;
        maxSeconds = m.maxHoldSeconds;
    }

    /// @dev The honest guest path: the payer signs the EIP-3009 authorisation, the relayer submits.
    function _submitGuest(HoldVault.Terms memory t) private returns (bytes32 holdId) {
        holdId = vault.holdIdOf(t.merchant, t.merchantRef);
        Signing.Auth memory auth = Signing.Auth({
            from: t.payer,
            to: address(vault),
            value: t.amount,
            validAfter: 0,
            validBefore: block.timestamp + 1 hours,
            nonce: vault.authorizationNonce(holdId, t.payer, t.amount, t.expiresAt)
        });
        (uint8 v, bytes32 r, bytes32 s) = Signing.signReceive(vm, k.payer, token.DOMAIN_SEPARATOR(), auth);
        vault.authorizeWithReceive(t, 0, auth.validBefore, v, r, s);
    }

    /// @dev The honest agent path: merchant signs the quote, the agent signs the request.
    function _submitAgent(bytes32 id, HoldVault.HoldQuote memory q) private returns (bytes32) {
        bytes32 quoteHash = vault.quoteHashOf(q);
        uint256 deadline = block.timestamp + 5 minutes;
        bytes memory qs = _sig(k.quoteSigner, vault.quoteDigest(quoteHash));
        bytes memory as_ = _sig(k.agent, vault.holdRequestDigest(id, quoteHash, deadline));
        return vault.authorizeByAgent(id, q, qs, deadline, as_);
    }

    function _sig(uint256 key, bytes32 digest) private pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }
}
