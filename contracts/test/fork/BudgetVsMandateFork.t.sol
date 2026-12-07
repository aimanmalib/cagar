// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {BudgetVsMandateBase} from "../compare/BudgetVsMandateBase.sol";

/// @notice The spending-budget vs hold-mandate table again, with the REAL tUSD8 on a local fork of Aevum testnet.
///         `deal` writes balances into the fork only. Run with: make test-fork
contract BudgetVsMandateForkTest is BudgetVsMandateBase {
    IERC20 constant TUSD8 = IERC20(0x456569838f1d43009A91ebA4263147Afd7233483);

    function setUp() public override {
        assertEq(block.chainid, 44005, "run with --fork-url aevum");
        super.setUp();
    }

    function _deployToken() internal pure override returns (IERC20) {
        return TUSD8;
    }

    function _fund(address to, uint256 amount) internal override {
        deal(address(TUSD8), to, TUSD8.balanceOf(to) + amount);
    }

    function test_realTusd8_table() public {
        (uint256 budgetTotal, uint256 mandateTotal) = runTable();
        assertGt(budgetTotal, 0);
        assertEq(mandateTotal, 0);
    }
}
