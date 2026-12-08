// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {HoldVault} from "../../src/HoldVault.sol";
import {MerchantRegistry} from "../../src/MerchantRegistry.sol";
import {Signing} from "../Signing.sol";

// Minimal interfaces for contracts that are ALREADY deployed on Aevum testnet. Nothing here is
// deployed by Cagar, and nothing in contracts/src depends on account abstraction.

struct PackedUserOperation {
    address sender;
    uint256 nonce;
    bytes initCode;
    bytes callData;
    bytes32 accountGasLimits;
    uint256 preVerificationGas;
    bytes32 gasFees;
    bytes paymasterAndData;
    bytes signature;
}

/// ERC-4337 EntryPoint v0.7.
interface IEntryPointV07 {
    error FailedOp(uint256 opIndex, string reason);

    function handleOps(PackedUserOperation[] calldata ops, address payable beneficiary) external;
    function getUserOpHash(PackedUserOperation calldata op) external view returns (bytes32);
    function getNonce(address sender, uint192 key) external view returns (uint256);
}

/// Kernel v3.1 account factory.
interface IKernelFactory {
    function createAccount(bytes calldata data, bytes32 salt) external payable returns (address);
    function getAddress(bytes calldata data, bytes32 salt) external view returns (address);
}

/// Kernel v3.1 account: initializer and ERC-7579 execute.
interface IKernel {
    function initialize(
        bytes21 rootValidator,
        address hook,
        bytes calldata validatorData,
        bytes calldata hookData,
        bytes[] calldata initConfig
    ) external;
    function execute(bytes32 mode, bytes calldata executionCalldata) external payable;
}

/// One call in an ERC-7579 batch.
struct Execution {
    address target;
    uint256 value;
    bytes callData;
}

interface ITUSD8 is IERC20 {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
}

/// @notice A merchant's capture key can be a Kernel v3.1 smart account instead of a plain key.
///         On a local fork of Aevum testnet, the account is created through the EntryPoint v0.7 and
///         Kernel factory already on chain, registered as the capture key, and one UserOperation
///         charges and releases a real tUSD8 guest hold. A UserOperation signed by another key is
///         refused and the hold stays as it was. This is a test, not a live feature: the demo site
///         still captures from plain keys. Run with: make test-fork
contract KernelMerchantForkTest is Test {
    ITUSD8 constant TUSD8 = ITUSD8(0x456569838f1d43009A91ebA4263147Afd7233483);
    IEntryPointV07 constant ENTRY_POINT = IEntryPointV07(0x0000000071727De22E5E9d8BAf0edAc6f37da032);
    IKernelFactory constant KERNEL_FACTORY = IKernelFactory(0xaac5D4240AF87249B3f71BC8E4A2cae074A3E419);
    address constant ECDSA_VALIDATOR = 0x845ADb2C711129d4f3966735eD98a9F09fC4cE57;

    /// ERC-7579 execution mode: batch (call type 0x01), default exec type.
    bytes32 constant MODE_BATCH = bytes32(uint256(0x01) << 248);

    MerchantRegistry internal registry;
    HoldVault internal vault;

    address internal merchant = makeAddr("merchant");
    address internal payout = makeAddr("payout");
    address internal bundler = makeAddr("bundler");
    address internal relayer = makeAddr("relayer");
    address internal ownerKeyAddr;
    uint256 internal ownerKey;

    address internal account;
    bytes internal initCode;

    function setUp() public {
        assertEq(block.chainid, 44005, "run with --fork-url aevum");
        (ownerKeyAddr, ownerKey) = makeAddrAndKey("kernelOwner");

        // Root validator = the ECDSA validator owned by ownerKey (validation type 0x01 + validator address).
        bytes21 root = bytes21(abi.encodePacked(bytes1(0x01), ECDSA_VALIDATOR));
        bytes memory init = abi.encodeCall(
            IKernel.initialize, (root, address(0), abi.encodePacked(ownerKeyAddr), "", new bytes[](0))
        );
        bytes32 salt = keccak256("cagar-merchant-capture");
        account = KERNEL_FACTORY.getAddress(init, salt);
        initCode = abi.encodePacked(
            address(KERNEL_FACTORY), abi.encodeCall(IKernelFactory.createAccount, (init, salt))
        );
        assertEq(account.code.length, 0, "account is counterfactual before the first UserOperation");

        registry = new MerchantRegistry(address(this));
        // The smart account's address is the merchant's capture key.
        registry.register(merchant, "Kernel Homestay", payout, account, makeAddr("quoteSigner"));
        vault = new HoldVault(TUSD8, registry);
        vm.deal(account, 1 ether); // gas prefund for the EntryPoint, fork only
    }

    /// One UserOperation deploys the account and runs capture + release on a real tUSD8 hold.
    function test_kernelAccount_capturesAndReleasesRealHold() public {
        (address guest, bytes32 holdId) = _guestHold(2e6);

        PackedUserOperation memory op = _captureAndReleaseOp(holdId, 350_000);
        op.signature = _sign(ownerKey, op);
        _handle(op);

        assertGt(account.code.length, 0, "account deployed by the EntryPoint");
        assertEq(TUSD8.balanceOf(payout), 350_000, "merchant payout received the charge");
        assertEq(TUSD8.balanceOf(guest), 10e6 - 350_000, "guest got the rest back");
        assertEq(TUSD8.balanceOf(address(vault)), 0, "nothing left in the vault");
        assertEq(uint8(vault.holdOf(holdId).status), uint8(HoldVault.Status.Closed));
        assertEq(ENTRY_POINT.getNonce(account, 0), 1);
    }

    /// Control: the same UserOperation signed by another key is refused (AA24) and the hold is unchanged.
    function test_kernelAccount_wrongSignerRefused() public {
        (address guest, bytes32 holdId) = _guestHold(2e6);
        (, uint256 otherKey) = makeAddrAndKey("notTheOwner");

        PackedUserOperation memory op = _captureAndReleaseOp(holdId, 350_000);
        op.signature = _sign(otherKey, op);
        vm.expectRevert(abi.encodeWithSelector(IEntryPointV07.FailedOp.selector, 0, "AA24 signature error"));
        _handle(op);

        HoldVault.Hold memory h = vault.holdOf(holdId);
        assertEq(uint8(h.status), uint8(HoldVault.Status.Open), "hold still active");
        assertEq(h.captured, 0, "nothing captured");
        assertEq(TUSD8.balanceOf(address(vault)), 2e6, "full hold still in the vault");
        assertEq(TUSD8.balanceOf(payout), 0);
        assertEq(TUSD8.balanceOf(guest), 10e6 - 2e6);
    }

    /// Control: the smart account is the only capture key, so the guest key cannot charge the hold itself.
    function test_kernelAccount_plainKeyCannotCapture() public {
        (address guest, bytes32 holdId) = _guestHold(2e6);
        vm.prank(guest);
        vm.expectRevert();
        vault.capture(holdId, 1, keccak256("not allowed"));
        assertEq(TUSD8.balanceOf(address(vault)), 2e6);
    }

    // ---------------------------------------------------------------- helpers

    function _captureAndReleaseOp(bytes32 holdId, uint128 amount)
        internal
        view
        returns (PackedUserOperation memory op)
    {
        Execution[] memory calls = new Execution[](2);
        calls[0] = Execution(
            address(vault),
            0,
            abi.encodeCall(HoldVault.capture, (holdId, amount, keccak256("Late check-out")))
        );
        calls[1] = Execution(address(vault), 0, abi.encodeCall(HoldVault.release, (holdId)));
        op = PackedUserOperation({
            sender: account,
            nonce: ENTRY_POINT.getNonce(account, 0), // key 0 = root validator
            initCode: initCode,
            callData: abi.encodeCall(IKernel.execute, (MODE_BATCH, abi.encode(calls))),
            accountGasLimits: bytes32((uint256(1_000_000) << 128) | 1_000_000),
            preVerificationGas: 100_000,
            gasFees: bytes32((uint256(1 gwei) << 128) | 1 gwei),
            paymasterAndData: "",
            signature: ""
        });
    }

    function _sign(uint256 key, PackedUserOperation memory op) internal view returns (bytes memory) {
        bytes32 digest =
            keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", ENTRY_POINT.getUserOpHash(op)));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function _handle(PackedUserOperation memory op) internal {
        PackedUserOperation[] memory ops = new PackedUserOperation[](1);
        ops[0] = op;
        vm.prank(bundler, bundler);
        ENTRY_POINT.handleOps(ops, payable(bundler));
    }

    /// A real tUSD8 guest hold through EIP-3009 `receiveWithAuthorization`, as the relayer submits it.
    function _guestHold(uint128 amount) internal returns (address guest, bytes32 holdId) {
        uint256 key;
        (guest, key) = makeAddrAndKey("guest");
        deal(address(TUSD8), guest, 10e6);
        HoldVault.Terms memory t = HoldVault.Terms({
            merchant: merchant,
            merchantRef: keccak256("kernel-stay-1"),
            payer: guest,
            amount: amount,
            expiresAt: uint64(block.timestamp + 1 days)
        });
        bytes32 nonce =
            vault.authorizationNonce(vault.holdIdOf(merchant, t.merchantRef), guest, amount, t.expiresAt);
        Signing.Auth memory auth = Signing.Auth({
            from: guest,
            to: address(vault),
            value: amount,
            validAfter: 0,
            validBefore: block.timestamp + 1 hours,
            nonce: nonce
        });
        (uint8 v, bytes32 r, bytes32 s) = Signing.signReceive(vm, key, TUSD8.DOMAIN_SEPARATOR(), auth);
        vm.prank(relayer);
        holdId = vault.authorizeWithReceive(t, 0, block.timestamp + 1 hours, v, r, s);
        assertEq(TUSD8.balanceOf(address(vault)), amount);
    }
}
