// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC3009} from "./interfaces/IERC3009.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MerchantRegistry} from "./MerchantRegistry.sol";
import {MandateBook} from "./MandateBook.sol";

/// @title HoldVault
/// @notice Card-style pre-authorisation for a stablecoin. A payer locks an amount for a merchant
///         (authorize); the merchant takes some of it, in one or more itemised captures, before the
///         hold expires; whatever is left goes back to the payer, either when the merchant releases
///         the hold or, after expiry, when anyone calls `releaseExpired`.
///         Agents open holds on their owner's money through a mandate (`authorizeByAgent`).
/// @dev No owner, no upgrade, no way for anyone to move held money except the rules below.
///      The vault's token balance always equals the sum of `remaining` over open holds.
contract HoldVault is ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;

    enum Status {
        None,
        Open,
        Closed
    }

    struct Hold {
        address payer;
        uint64 expiresAt;
        address merchant;
        Status status;
        uint128 authorized;
        uint128 captured;
        uint128 released;
        bytes32 mandateId;
    }

    /// @notice What the payer agrees to. Every field is bound into the EIP-3009 nonce the payer signs.
    struct Terms {
        address merchant;
        bytes32 merchantRef;
        address payer;
        uint128 amount;
        uint64 expiresAt;
    }

    /// @notice A merchant's signed offer, needed for an agent hold.
    struct HoldQuote {
        address merchant;
        bytes32 merchantRef;
        uint128 amount;
        uint64 holdSeconds;
        uint64 quoteDeadline;
    }

    bytes32 public constant HOLD_QUOTE_TYPEHASH = keccak256(
        "HoldQuote(address merchant,bytes32 merchantRef,uint128 amount,uint64 holdSeconds,uint64 quoteDeadline)"
    );
    bytes32 public constant HOLD_REQUEST_TYPEHASH =
        keccak256("HoldRequest(bytes32 mandateId,bytes32 quoteHash,uint256 deadline)");

    IERC20 public immutable token;
    MerchantRegistry public immutable registry;
    /// @notice Created by this vault, so only this vault can change mandate exposure.
    MandateBook public immutable mandates;

    mapping(bytes32 holdId => Hold) private _holds;

    event HoldAuthorized(
        bytes32 indexed holdId,
        address indexed payer,
        address indexed merchant,
        bytes32 merchantRef,
        uint256 amount,
        uint64 expiresAt,
        bytes32 mandateId
    );
    event Captured(bytes32 indexed holdId, uint256 amount, bytes32 itemsHash, uint256 totalCaptured);
    event Released(bytes32 indexed holdId, address indexed payer, uint256 amount, bool expired);

    error HoldExists(bytes32 holdId);
    error UnknownMerchant(address merchant);
    error MerchantInactive(address merchant);
    error NotCaptureKey(address caller);
    error HoldExpired(bytes32 holdId);
    error HoldNotExpired(bytes32 holdId);
    error ExceedsRemaining(uint256 amount, uint256 remaining);
    error HoldClosed(bytes32 holdId);
    error BadQuoteSig();
    error BadAgentSig();
    error QuoteExpired();
    error UnknownHold(bytes32 holdId);
    error ZeroAmount();
    error ZeroAddress();

    constructor(IERC20 token_, MerchantRegistry registry_) EIP712("Cagar HoldVault", "1") {
        if (address(token_) == address(0) || address(registry_) == address(0)) revert ZeroAddress();
        token = token_;
        registry = registry_;
        mandates = new MandateBook(token_, address(this));
    }

    // ---------------------------------------------------------------- authorize

    /// @notice Open a hold with the payer's EIP-3009 `ReceiveWithAuthorization` signature.
    /// @dev Anyone may submit (normally the relayer, so the payer needs no gas). The signed message must
    ///      have `to` = this vault, `value` = `terms.amount` and `nonce` = `authorizationNonce(...)`, so a
    ///      submitter cannot change the merchant, reference, amount or expiry the payer agreed to.
    function authorizeWithReceive(
        Terms calldata terms,
        uint256 validAfter,
        uint256 validBefore,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external nonReentrant returns (bytes32 holdId) {
        if (terms.payer == address(0)) revert ZeroAddress();
        holdId = holdIdOf(terms.merchant, terms.merchantRef);
        bytes32 nonce = authorizationNonce(holdId, terms.payer, terms.amount, terms.expiresAt);
        _open(holdId, terms, bytes32(0));
        IERC3009(address(token))
            .receiveWithAuthorization(
                terms.payer, address(this), terms.amount, validAfter, validBefore, nonce, v, r, s
            );
    }

    /// @notice Open a hold on a mandate owner's money, at the agent's request.
    /// @dev Needs the merchant's signed quote and the agent's signed `HoldRequest` for that quote.
    ///      The mandate book checks the agent, merchant list and limits; the funds come from the owner
    ///      through the allowance given with `permitAndRegister`. Anyone may submit (the relayer).
    function authorizeByAgent(
        bytes32 mandateId,
        HoldQuote calldata quote,
        bytes calldata quoteSig,
        uint256 requestDeadline,
        bytes calldata agentSig
    ) external nonReentrant returns (bytes32 holdId) {
        if (block.timestamp > quote.quoteDeadline) revert QuoteExpired();
        if (block.timestamp > requestDeadline) revert BadAgentSig();
        bytes32 quoteHash = quoteHashOf(quote);
        _checkQuoteSig(quote.merchant, quoteHash, quoteSig);

        address owner = _reserve(mandateId, quote, quoteHash, requestDeadline, agentSig);
        holdId = _openForAgent(mandateId, quote, owner);
        token.safeTransferFrom(owner, address(this), quote.amount);
    }

    // ---------------------------------------------------------------- settle

    /// @notice Take `amount` of the hold for the merchant. Can be called several times until the hold
    ///         is used up or expires. `itemsHash` commits to the itemised list shown on the receipt.
    function capture(bytes32 holdId, uint128 amount, bytes32 itemsHash) external nonReentrant {
        Hold storage h = _openHold(holdId);
        MerchantRegistry.Merchant memory m = registry.merchantOf(h.merchant);
        if (msg.sender != m.captureKey) revert NotCaptureKey(msg.sender);
        if (!m.active) revert MerchantInactive(h.merchant);
        if (block.timestamp >= h.expiresAt) revert HoldExpired(holdId);
        if (amount == 0) revert ZeroAmount();
        uint128 left = h.authorized - h.captured;
        if (amount > left) revert ExceedsRemaining(amount, left);

        h.captured += amount;
        if (amount == left) h.status = Status.Closed;
        _onSettled(h.mandateId, amount);
        emit Captured(holdId, amount, itemsHash, h.captured);
        token.safeTransfer(m.payout, amount);
    }

    /// @notice The merchant gives back everything not captured. Allowed at any time, even after expiry
    ///         and even while the merchant is inactive.
    function release(bytes32 holdId) external nonReentrant {
        Hold storage h = _openHold(holdId);
        if (msg.sender != registry.merchantOf(h.merchant).captureKey) revert NotCaptureKey(msg.sender);
        _release(holdId, h, false);
    }

    /// @notice Anyone may return the rest of an expired hold to its payer.
    function releaseExpired(bytes32 holdId) external nonReentrant {
        Hold storage h = _openHold(holdId);
        if (block.timestamp < h.expiresAt) revert HoldNotExpired(holdId);
        _release(holdId, h, true);
    }

    // ---------------------------------------------------------------- views

    /// @notice One hold per (merchant, merchantRef): authorizing the same reference twice fails.
    function holdIdOf(address merchant, bytes32 merchantRef) public pure returns (bytes32) {
        return keccak256(abi.encode(merchant, merchantRef));
    }

    /// @notice The EIP-3009 nonce a payer must sign for `authorizeWithReceive`.
    function authorizationNonce(bytes32 holdId, address payer, uint256 amount, uint64 expiresAt)
        public
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(holdId, payer, amount, expiresAt));
    }

    /// @notice EIP-712 struct hash of a quote; the agent signs it inside its `HoldRequest`.
    function quoteHashOf(HoldQuote calldata q) public pure returns (bytes32) {
        return keccak256(
            abi.encode(
                HOLD_QUOTE_TYPEHASH, q.merchant, q.merchantRef, q.amount, q.holdSeconds, q.quoteDeadline
            )
        );
    }

    /// @notice The digest an agent signs to request a hold for `quoteHash` under `mandateId`.
    function holdRequestDigest(bytes32 mandateId, bytes32 quoteHash, uint256 deadline)
        external
        view
        returns (bytes32)
    {
        return _hashTypedDataV4(keccak256(abi.encode(HOLD_REQUEST_TYPEHASH, mandateId, quoteHash, deadline)));
    }

    /// @notice The digest a merchant's `quoteSigner` signs for a quote.
    function quoteDigest(bytes32 quoteHash) external view returns (bytes32) {
        return _hashTypedDataV4(quoteHash);
    }

    // solhint-disable-next-line func-name-mixedcase
    function DOMAIN_SEPARATOR() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    function holdOf(bytes32 holdId) external view returns (Hold memory) {
        return _holds[holdId];
    }

    /// @notice Amount still locked in the hold (0 once closed).
    function remaining(bytes32 holdId) external view returns (uint256) {
        Hold storage h = _holds[holdId];
        return h.status == Status.Open ? h.authorized - h.captured : 0;
    }

    // ---------------------------------------------------------------- internals

    /// @dev Checks shared by every way of opening a hold, then records it. Funds are pulled by the caller.
    function _open(bytes32 holdId, Terms memory t, bytes32 mandateId) internal {
        if (_holds[holdId].status != Status.None) revert HoldExists(holdId);
        MerchantRegistry.Merchant memory m = registry.merchantOf(t.merchant);
        if (m.payout == address(0)) revert UnknownMerchant(t.merchant);
        if (!m.active) revert MerchantInactive(t.merchant);
        if (t.amount == 0) revert ZeroAmount();
        if (t.expiresAt <= block.timestamp) revert HoldExpired(holdId);
        _holds[holdId] = Hold({
            payer: t.payer,
            expiresAt: t.expiresAt,
            merchant: t.merchant,
            status: Status.Open,
            authorized: t.amount,
            captured: 0,
            released: 0,
            mandateId: mandateId
        });
        emit HoldAuthorized(holdId, t.payer, t.merchant, t.merchantRef, t.amount, t.expiresAt, mandateId);
    }

    function _openHold(bytes32 holdId) private view returns (Hold storage h) {
        h = _holds[holdId];
        if (h.status == Status.None) revert UnknownHold(holdId);
        if (h.status == Status.Closed) revert HoldClosed(holdId);
    }

    function _release(bytes32 holdId, Hold storage h, bool expired) private {
        uint128 left = h.authorized - h.captured;
        h.released = left;
        h.status = Status.Closed;
        _onSettled(h.mandateId, left);
        emit Released(holdId, h.payer, left, expired);
        token.safeTransfer(h.payer, left);
    }

    function _reserve(
        bytes32 mandateId,
        HoldQuote calldata quote,
        bytes32 quoteHash,
        uint256 requestDeadline,
        bytes calldata agentSig
    ) private returns (address) {
        bytes32 requestDigest = _hashTypedDataV4(
            keccak256(abi.encode(HOLD_REQUEST_TYPEHASH, mandateId, quoteHash, requestDeadline))
        );
        return
            mandates.reserve(
                mandateId, requestDigest, agentSig, quote.merchant, quote.amount, quote.holdSeconds
            );
    }

    function _openForAgent(bytes32 mandateId, HoldQuote calldata quote, address owner)
        private
        returns (bytes32 holdId)
    {
        holdId = holdIdOf(quote.merchant, quote.merchantRef);
        _open(
            holdId,
            Terms({
                merchant: quote.merchant,
                merchantRef: quote.merchantRef,
                payer: owner,
                amount: quote.amount,
                expiresAt: uint64(block.timestamp) + quote.holdSeconds
            }),
            mandateId
        );
    }

    function _checkQuoteSig(address merchant, bytes32 quoteHash, bytes calldata sig) private view {
        MerchantRegistry.Merchant memory m = registry.merchantOf(merchant);
        if (m.payout == address(0)) revert UnknownMerchant(merchant);
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(_hashTypedDataV4(quoteHash), sig);
        if (err != ECDSA.RecoverError.NoError || signer != m.quoteSigner) revert BadQuoteSig();
    }

    /// @dev Called whenever `amount` of a hold stops being locked (captured or released).
    ///      Agent holds lower their mandate's open exposure; guest holds have no mandate.
    function _onSettled(bytes32 mandateId, uint128 amount) private {
        if (mandateId != bytes32(0) && amount != 0) mandates.settle(mandateId, amount);
    }
}
