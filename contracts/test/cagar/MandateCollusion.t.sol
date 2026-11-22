// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {HoldVault} from "../../src/HoldVault.sol";
import {MandateBase} from "./MandateBase.sol";

/// @dev docs/SECURITY.md, threat 2: a listed merchant colluding with a compromised agent. Open exposure counts only
///      money still locked, so "hold, capture in full, hold again" is not capped by `maxOpenExposure`; the owner's
///      allowance to the vault is what caps the total, and releases do not give allowance back.
contract MandateCollusionTest is MandateBase {
    bytes32 internal mandateId;

    function setUp() public override {
        super.setUp();
        mandateId = register(mandate());
    }

    function holdAndCaptureAll(bytes32 ref) internal {
        bytes32 id = agentHold(mandateId, quote(ref, PER_HOLD));
        vm.prank(captureKey);
        vault.capture(id, PER_HOLD, keccak256("full"));
    }

    /// The residual risk the threat model states: with an unlimited allowance the loop goes past `maxOpenExposure`.
    function test_unlimitedAllowance_collusionPassesExposureCap() public {
        for (uint256 i; i < 3; ++i) {
            holdAndCaptureAll(keccak256(abi.encode("loop", i)));
        }
        assertEq(book.openExposure(mandateId), 0);
        assertGt(token.balanceOf(payout), EXPOSURE);
    }

    /// The mitigation the console uses: allowance = `maxOpenExposure` caps everything a mandate can ever pull.
    function test_allowanceEqualToExposure_capsTotalPulled() public {
        vm.prank(mOwner);
        token.approve(address(vault), EXPOSURE);

        holdAndCaptureAll(keccak256("a"));
        holdAndCaptureAll(keccak256("b"));
        assertEq(token.balanceOf(payout), EXPOSURE);
        assertEq(book.openExposure(mandateId), 0);

        HoldVault.HoldQuote memory q = quote(keccak256("c"), 1);
        uint256 deadline = block.timestamp + 5 minutes;
        bytes memory qs = quoteSig(q, quoteSignerKey);
        bytes memory as_ = agentSig(mandateId, q, deadline, agentKey);
        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, address(vault), 0, uint256(1))
        );
        vault.authorizeByAgent(mandateId, q, qs, deadline, as_);
    }

    /// A release returns the money to the owner but not the allowance it used.
    function test_releaseDoesNotRestoreAllowance() public {
        vm.prank(mOwner);
        token.approve(address(vault), EXPOSURE);
        bytes32 id = agentHold(mandateId, quote(keccak256("r"), PER_HOLD));
        vm.prank(captureKey);
        vault.release(id);
        assertEq(token.allowance(mOwner, address(vault)), EXPOSURE - PER_HOLD);
        assertEq(token.balanceOf(mOwner), 100e6);
    }
}
