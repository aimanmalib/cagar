// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {HoldVault} from "../../src/HoldVault.sol";
import {MandateBook} from "../../src/MandateBook.sol";
import {VaultBase} from "./VaultBase.sol";
import {Signing} from "../Signing.sol";

/// @dev Adds a mandate owner, an agent and a second merchant that the mandate does not allow.
abstract contract MandateBase is VaultBase {
    MandateBook internal book;

    address internal mOwner;
    uint256 internal mOwnerKey;
    address internal agent;
    uint256 internal agentKey;
    uint256 internal quoteSignerKey;

    address internal otherMerchant = makeAddr("otherMerchant");
    address internal otherQuoteSigner;
    uint256 internal otherQuoteSignerKey;

    uint128 internal constant PER_HOLD = 1_500_000; // 1.50
    uint128 internal constant EXPOSURE = 3_000_000; // 3.00
    uint64 internal constant MAX_HOLD = 86_400;
    uint64 internal constant QUOTE_HOLD = 600;

    function setUp() public virtual override {
        super.setUp();
        book = vault.mandates();
        (mOwner, mOwnerKey) = makeAddrAndKey("mandateOwner");
        (agent, agentKey) = makeAddrAndKey("agent");
        (, quoteSignerKey) = makeAddrAndKey("quoteSigner");
        (otherQuoteSigner, otherQuoteSignerKey) = makeAddrAndKey("otherQuoteSigner");
        vm.prank(owner);
        registry.register(
            otherMerchant, "Other Stay", makeAddr("otherPayout"), makeAddr("otherCapture"), otherQuoteSigner
        );
        token.mint(mOwner, 100e6);
        vm.prank(mOwner);
        token.approve(address(vault), type(uint256).max);
    }

    function mandate() internal view returns (MandateBook.Mandate memory m) {
        address[] memory list = new address[](1);
        list[0] = merchant;
        m = MandateBook.Mandate({
            owner: mOwner,
            agent: agent,
            maxPerHold: PER_HOLD,
            maxOpenExposure: EXPOSURE,
            maxHoldSeconds: MAX_HOLD,
            validUntil: uint64(block.timestamp + 7 days),
            merchants: list,
            salt: keccak256("salt-1")
        });
    }

    function signWith(uint256 key, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    /// @dev The owner's EIP-2612 permit letting the vault pull `value`, valid for one hour.
    function permitArgs(uint256 value) internal view returns (MandateBook.PermitArgs memory p) {
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = Signing.signPermit(
            vm,
            mOwnerKey,
            token.DOMAIN_SEPARATOR(),
            mOwner,
            address(vault),
            value,
            token.nonces(mOwner),
            deadline
        );
        p = MandateBook.PermitArgs({value: value, deadline: deadline, v: v, r: r, s: s});
    }

    function register(MandateBook.Mandate memory m) internal returns (bytes32) {
        bytes memory sig = signWith(mOwnerKey, book.mandateIdOf(m));
        vm.prank(relayer);
        return book.registerMandate(m, sig);
    }

    function quote(bytes32 ref, uint128 amount) internal view returns (HoldVault.HoldQuote memory) {
        return HoldVault.HoldQuote({
            merchant: merchant,
            merchantRef: ref,
            amount: amount,
            holdSeconds: QUOTE_HOLD,
            quoteDeadline: uint64(block.timestamp + 5 minutes)
        });
    }

    function quoteSig(HoldVault.HoldQuote memory q, uint256 key) internal view returns (bytes memory) {
        return signWith(key, vault.quoteDigest(vault.quoteHashOf(q)));
    }

    function agentSig(bytes32 mandateId, HoldVault.HoldQuote memory q, uint256 deadline, uint256 key)
        internal
        view
        returns (bytes memory)
    {
        return signWith(key, vault.holdRequestDigest(mandateId, vault.quoteHashOf(q), deadline));
    }

    /// @dev The honest path: merchant signs the quote, the agent signs the request, the relayer submits.
    function agentHold(bytes32 mandateId, HoldVault.HoldQuote memory q) internal returns (bytes32) {
        uint256 deadline = block.timestamp + 5 minutes;
        bytes memory qs = quoteSig(q, quoteSignerKey);
        bytes memory as_ = agentSig(mandateId, q, deadline, agentKey);
        vm.prank(relayer);
        return vault.authorizeByAgent(mandateId, q, qs, deadline, as_);
    }
}
