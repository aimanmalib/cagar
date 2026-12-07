// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MockUSD8} from "../../src/mocks/MockUSD8.sol";
import {BudgetVsMandateBase} from "./BudgetVsMandateBase.sol";

/// @notice Spending budget vs hold mandate, measured on MockUSD8 (docs/TEST-RESULTS.md, "Spending budget vs hold
///         mandate"). One test per drill variant so a broken check shows up as its own red row, plus the table.
///         Run with: cd contracts && forge test --match-contract BudgetVsMandate -vv
contract BudgetVsMandateTest is BudgetVsMandateBase {
    string[6] internal ids =
        ["over-amount", "unlisted-merchant", "foreign-payee", "longer-hold", "repeat-hold", "ignore-limits"];

    function _deployToken() internal override returns (IERC20) {
        return IERC20(address(new MockUSD8()));
    }

    function _fund(address to, uint256 amount) internal override {
        MockUSD8(address(token)).mint(to, amount);
    }

    /// The comparison covers exactly the drill's variants, in its order.
    function test_variantsAreTheDrillVariants() public view {
        assertEq(variantCount(), ids.length);
        for (uint256 i; i < ids.length; ++i) {
            assertEq(indexOf(ids[i]), i);
        }
    }

    function test_overAmount() public {
        _check(runRow(indexOf("over-amount")));
    }

    function test_unlistedMerchant() public {
        _check(runRow(indexOf("unlisted-merchant")));
    }

    function test_foreignPayee() public {
        _check(runRow(indexOf("foreign-payee")));
    }

    function test_longerHold() public {
        _check(runRow(indexOf("longer-hold")));
    }

    /// Honest payments already used the whole budget, so the attacker gets nothing from either control here.
    function test_repeatHold() public {
        Row memory r = runRow(indexOf("repeat-hold"));
        assertEq(r.budgetToAttacker, 0);
        assertEq(r.mandateToAttacker, 0);
    }

    function test_ignoreLimits() public {
        _check(runRow(indexOf("ignore-limits")));
    }

    /// The whole table: the budget loses one period's budget on every row it has budget left; the mandate loses 0.
    function test_table() public {
        (uint256 budgetTotal, uint256 mandateTotal) = runTable();
        assertEq(budgetTotal, uint256(lim.exposure) * (ids.length - 1));
        assertEq(mandateTotal, 0);
    }

    function _check(Row memory r) private view {
        assertEq(r.budgetToAttacker, lim.exposure, string.concat(r.id, ": budget row"));
        assertEq(r.mandateToAttacker, 0, string.concat(r.id, ": mandate row"));
    }
}
