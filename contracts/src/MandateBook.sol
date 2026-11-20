// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title MandateBook
/// @notice Hold mandates for AI agents. An owner signs a mandate that lets one agent place holds on
///         the owner's money, within limits: per hold, total open exposure, hold length, an expiry date
///         and a short list of merchants. An agent can only HOLD. It can never capture, release or move
///         money anywhere else, so a compromised agent can at worst lock funds that later come back.
/// @dev Deployed by the HoldVault in its constructor; only that vault may reserve or settle exposure.
///      Revoking stops new holds at once; holds already open stay until captured, released or expired.
contract MandateBook is EIP712 {
    uint256 public constant MAX_MERCHANTS = 8;

    struct Mandate {
        address owner;
        address agent;
        uint128 maxPerHold;
        uint128 maxOpenExposure;
        uint64 maxHoldSeconds;
        uint64 validUntil;
        address[] merchants;
        bytes32 salt;
    }

    /// @notice EIP-2612 permit for tUSD8, letting the vault pull the owner's funds for agent holds.
    struct PermitArgs {
        uint256 value;
        uint256 deadline;
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    struct Record {
        Mandate mandate;
        bool revoked;
        uint128 openExposure;
    }

    bytes32 public constant MANDATE_TYPEHASH = keccak256(
        "Mandate(address owner,address agent,uint128 maxPerHold,uint128 maxOpenExposure,uint64 maxHoldSeconds,uint64 validUntil,address[] merchants,bytes32 salt)"
    );
    bytes32 public constant REVOKE_TYPEHASH = keccak256("Revoke(bytes32 mandateId,uint256 deadline)");

    IERC20 public immutable token;
    address public immutable vault;

    mapping(bytes32 mandateId => Record) private _records;

    event MandateRegistered(
        bytes32 indexed mandateId,
        address indexed owner,
        address indexed agent,
        uint128 maxPerHold,
        uint128 maxOpenExposure,
        uint64 maxHoldSeconds,
        uint64 validUntil,
        address[] merchants
    );
    event MandateRevokedBy(bytes32 indexed mandateId, address indexed by);
    event ExposureChanged(bytes32 indexed mandateId, uint128 openExposure);

    error MandateRevoked(bytes32 mandateId);
    error MandateExpired(bytes32 mandateId);
    error AgentMismatch(address signer, address agent);
    error MerchantNotAllowed(address merchant);
    error OverPerHoldCap(uint256 amount, uint256 cap);
    error OverExposureCap(uint256 wouldBe, uint256 cap);
    error HoldTooLong(uint256 holdSeconds, uint256 cap);
    error BadAgentSig();
    error BadOwnerSig();
    error MandateExists(bytes32 mandateId);
    error UnknownMandate(bytes32 mandateId);
    error NotMandateOwner(address caller);
    error BadMerchantList(uint256 length);
    error InsufficientAllowance(uint256 allowance, uint256 needed);
    error SignatureExpired();
    error NotVault(address caller);
    error ZeroAddress();

    constructor(IERC20 token_, address vault_) EIP712("Cagar MandateBook", "1") {
        if (address(token_) == address(0) || vault_ == address(0)) revert ZeroAddress();
        token = token_;
        vault = vault_;
    }

    // ---------------------------------------------------------------- register / revoke

    /// @notice Store a mandate the owner signed. Anyone may submit (normally the relayer).
    function registerMandate(Mandate calldata m, bytes calldata ownerSig) public returns (bytes32 mandateId) {
        mandateId = mandateIdOf(m);
        if (m.owner == address(0) || m.agent == address(0)) revert ZeroAddress();
        if (m.merchants.length == 0 || m.merchants.length > MAX_MERCHANTS) {
            revert BadMerchantList(m.merchants.length);
        }
        if (_records[mandateId].mandate.owner != address(0)) revert MandateExists(mandateId);
        if (!_signedBy(mandateId, ownerSig, m.owner)) revert BadOwnerSig();

        Record storage rec = _records[mandateId];
        rec.mandate.owner = m.owner;
        rec.mandate.agent = m.agent;
        rec.mandate.maxPerHold = m.maxPerHold;
        rec.mandate.maxOpenExposure = m.maxOpenExposure;
        rec.mandate.maxHoldSeconds = m.maxHoldSeconds;
        rec.mandate.validUntil = m.validUntil;
        rec.mandate.merchants = m.merchants;
        rec.mandate.salt = m.salt;
        emit MandateRegistered(
            mandateId,
            m.owner,
            m.agent,
            m.maxPerHold,
            m.maxOpenExposure,
            m.maxHoldSeconds,
            m.validUntil,
            m.merchants
        );
    }

    /// @notice One relayed transaction: the owner's tUSD8 permit for the vault, then the mandate.
    /// @dev If someone already submitted the same permit (front-running), the call still succeeds as
    ///      long as the vault's allowance covers `p.value`.
    function permitAndRegister(PermitArgs calldata p, Mandate calldata m, bytes calldata ownerSig)
        external
        returns (bytes32)
    {
        if (m.owner == address(0)) revert ZeroAddress();
        try IERC20Permit(address(token)).permit(m.owner, vault, p.value, p.deadline, p.v, p.r, p.s) {}
        catch {
            uint256 allowance = token.allowance(m.owner, vault);
            if (allowance < p.value) revert InsufficientAllowance(allowance, p.value);
        }
        return registerMandate(m, ownerSig);
    }

    /// @notice The owner stops the mandate for new holds.
    function revoke(bytes32 mandateId) external {
        Record storage rec = _known(mandateId);
        if (msg.sender != rec.mandate.owner) revert NotMandateOwner(msg.sender);
        _revoke(mandateId, rec);
    }

    /// @notice Gasless revoke: anyone submits the owner's signed `Revoke(mandateId, deadline)`.
    function revokeWithSig(bytes32 mandateId, uint256 deadline, bytes calldata ownerSig) external {
        Record storage rec = _known(mandateId);
        if (block.timestamp > deadline) revert SignatureExpired();
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(REVOKE_TYPEHASH, mandateId, deadline)));
        if (!_signedBy(digest, ownerSig, rec.mandate.owner)) revert BadOwnerSig();
        _revoke(mandateId, rec);
    }

    // ---------------------------------------------------------------- vault hooks

    /// @notice Check an agent's hold request against the mandate and add it to the open exposure.
    /// @param requestDigest EIP-712 digest of the agent's `HoldRequest`, computed by the vault.
    /// @return owner Whose money the hold uses.
    function reserve(
        bytes32 mandateId,
        bytes32 requestDigest,
        bytes calldata agentSig,
        address merchant,
        uint128 amount,
        uint64 holdSeconds
    ) external returns (address owner) {
        if (msg.sender != vault) revert NotVault(msg.sender);
        Record storage rec = _known(mandateId);
        Mandate storage m = rec.mandate;
        if (rec.revoked) revert MandateRevoked(mandateId);
        if (block.timestamp > m.validUntil) revert MandateExpired(mandateId);
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(requestDigest, agentSig);
        if (err != ECDSA.RecoverError.NoError) revert BadAgentSig();
        if (signer != m.agent) revert AgentMismatch(signer, m.agent);
        if (!_allows(m.merchants, merchant)) revert MerchantNotAllowed(merchant);
        if (amount > m.maxPerHold) revert OverPerHoldCap(amount, m.maxPerHold);
        if (holdSeconds > m.maxHoldSeconds) revert HoldTooLong(holdSeconds, m.maxHoldSeconds);
        uint256 wouldBe = uint256(rec.openExposure) + amount;
        if (wouldBe > m.maxOpenExposure) revert OverExposureCap(wouldBe, m.maxOpenExposure);

        rec.openExposure = uint128(wouldBe);
        emit ExposureChanged(mandateId, rec.openExposure);
        return m.owner;
    }

    /// @notice Lower the open exposure when part of an agent hold is captured or released.
    function settle(bytes32 mandateId, uint128 amount) external {
        if (msg.sender != vault) revert NotVault(msg.sender);
        Record storage rec = _records[mandateId];
        rec.openExposure -= amount;
        emit ExposureChanged(mandateId, rec.openExposure);
    }

    // ---------------------------------------------------------------- views

    /// @notice A mandate's id is the EIP-712 digest the owner signs.
    function mandateIdOf(Mandate calldata m) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    MANDATE_TYPEHASH,
                    m.owner,
                    m.agent,
                    m.maxPerHold,
                    m.maxOpenExposure,
                    m.maxHoldSeconds,
                    m.validUntil,
                    keccak256(abi.encodePacked(m.merchants)),
                    m.salt
                )
            )
        );
    }

    function mandateOf(bytes32 mandateId) external view returns (Mandate memory) {
        return _records[mandateId].mandate;
    }

    function isRevoked(bytes32 mandateId) external view returns (bool) {
        return _records[mandateId].revoked;
    }

    function openExposure(bytes32 mandateId) external view returns (uint128) {
        return _records[mandateId].openExposure;
    }

    // solhint-disable-next-line func-name-mixedcase
    function DOMAIN_SEPARATOR() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // ---------------------------------------------------------------- internals

    function _known(bytes32 mandateId) private view returns (Record storage rec) {
        rec = _records[mandateId];
        if (rec.mandate.owner == address(0)) revert UnknownMandate(mandateId);
    }

    function _revoke(bytes32 mandateId, Record storage rec) private {
        if (rec.revoked) revert MandateRevoked(mandateId);
        rec.revoked = true;
        emit MandateRevokedBy(mandateId, msg.sender);
    }

    function _signedBy(bytes32 digest, bytes calldata sig, address expected) private pure returns (bool) {
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, sig);
        return err == ECDSA.RecoverError.NoError && signer == expected;
    }

    function _allows(address[] storage list, address merchant) private view returns (bool) {
        for (uint256 i = 0; i < list.length; ++i) {
            if (list[i] == merchant) return true;
        }
        return false;
    }
}
