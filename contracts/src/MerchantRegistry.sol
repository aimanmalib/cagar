// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title MerchantRegistry
/// @notice Who may receive holds, under which display name, and which keys act for them.
/// @dev The owner (the deployer) registers merchants and can switch them on or off. The owner never
///      touches funds: this contract holds no tokens and the vault has no owner at all.
///      `merchant` is the merchant's identity address. The three other addresses do the work:
///      `payout` receives captured money, `captureKey` captures and releases holds, and
///      `quoteSigner` signs hold quotes for agents.
contract MerchantRegistry is Ownable {
    struct Merchant {
        string displayName;
        address payout;
        address captureKey;
        address quoteSigner;
        bool active;
    }

    mapping(address merchant => Merchant) private _merchants;

    event MerchantRegistered(
        address indexed merchant, string displayName, address payout, address captureKey, address quoteSigner
    );
    event MerchantActiveSet(address indexed merchant, bool active);

    error MerchantExists(address merchant);
    error UnknownMerchant(address merchant);
    error ZeroAddress();
    error EmptyName();

    constructor(address owner_) Ownable(owner_) {}

    /// @notice Register a new merchant. It starts active. A merchant can be registered only once.
    function register(
        address merchant,
        string calldata displayName,
        address payout,
        address captureKey,
        address quoteSigner
    ) external onlyOwner {
        if (merchant == address(0) || payout == address(0) || captureKey == address(0) || quoteSigner == address(0))
        {
            revert ZeroAddress();
        }
        if (bytes(displayName).length == 0) revert EmptyName();
        if (_merchants[merchant].payout != address(0)) revert MerchantExists(merchant);
        _merchants[merchant] = Merchant({
            displayName: displayName,
            payout: payout,
            captureKey: captureKey,
            quoteSigner: quoteSigner,
            active: true
        });
        emit MerchantRegistered(merchant, displayName, payout, captureKey, quoteSigner);
    }

    /// @notice Switch a merchant on or off. An inactive merchant cannot receive new holds or capture.
    function setActive(address merchant, bool active) external onlyOwner {
        if (_merchants[merchant].payout == address(0)) revert UnknownMerchant(merchant);
        _merchants[merchant].active = active;
        emit MerchantActiveSet(merchant, active);
    }

    /// @notice Everything a wallet should show before the payer signs (the payee check).
    function merchantOf(address merchant) external view returns (Merchant memory) {
        return _merchants[merchant];
    }

    function isRegistered(address merchant) public view returns (bool) {
        return _merchants[merchant].payout != address(0);
    }
}
