// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {HoldVault} from "../../src/HoldVault.sol";
import {MerchantRegistry} from "../../src/MerchantRegistry.sol";
import {MockUSD8} from "../../src/mocks/MockUSD8.sol";
import {Signing} from "../Signing.sol";

/// @dev Shared fixture: MockUSD8, a registry with one active merchant, a vault and a funded payer.
abstract contract VaultBase is Test {
    MockUSD8 internal token;
    MerchantRegistry internal registry;
    HoldVault internal vault;

    address internal owner = makeAddr("registryOwner");
    address internal merchant = makeAddr("merchant");
    address internal payout = makeAddr("payout");
    address internal captureKey = makeAddr("captureKey");
    address internal quoteSigner = makeAddr("quoteSigner");
    address internal relayer = makeAddr("relayer");
    address internal payer;
    uint256 internal payerKey;

    bytes32 internal constant REF = keccak256("booking-1");
    uint128 internal constant AMOUNT = 1e6; // 1.00 tUSD8
    uint64 internal constant HOLD_SECONDS = 600;

    function setUp() public virtual {
        (payer, payerKey) = makeAddrAndKey("payer");
        token = new MockUSD8();
        registry = new MerchantRegistry(owner);
        vault = new HoldVault(IERC20(address(token)), registry);
        vm.prank(owner);
        registry.register(merchant, "Demo Homestay", payout, captureKey, quoteSigner);
        token.mint(payer, 100e6);
    }

    function terms(bytes32 ref, uint128 amount) internal view returns (HoldVault.Terms memory) {
        return HoldVault.Terms({
            merchant: merchant,
            merchantRef: ref,
            payer: payer,
            amount: amount,
            expiresAt: uint64(block.timestamp) + HOLD_SECONDS
        });
    }

    /// @dev Signs the EIP-3009 authorisation the way a wallet would, with the nonce the vault expects.
    function sign(HoldVault.Terms memory t) internal view returns (uint8 v, bytes32 r, bytes32 s) {
        bytes32 holdId = vault.holdIdOf(t.merchant, t.merchantRef);
        return signRaw(t, vault.authorizationNonce(holdId, t.payer, t.amount, t.expiresAt));
    }

    function signRaw(HoldVault.Terms memory t, bytes32 nonce) internal view returns (uint8, bytes32, bytes32) {
        return Signing.signReceive(
            vm,
            payerKey,
            token.DOMAIN_SEPARATOR(),
            Signing.Auth({
                from: t.payer,
                to: address(vault),
                value: t.amount,
                validAfter: 0,
                validBefore: block.timestamp + 1 hours,
                nonce: nonce
            })
        );
    }

    function submit(HoldVault.Terms memory t, uint8 v, bytes32 r, bytes32 s) internal returns (bytes32) {
        vm.prank(relayer);
        return vault.authorizeWithReceive(t, 0, block.timestamp + 1 hours, v, r, s);
    }

    function openHold(bytes32 ref, uint128 amount) internal returns (bytes32) {
        HoldVault.Terms memory t = terms(ref, amount);
        (uint8 v, bytes32 r, bytes32 s) = sign(t);
        return submit(t, v, r, s);
    }

    function openHold() internal returns (bytes32) {
        return openHold(REF, AMOUNT);
    }
}
