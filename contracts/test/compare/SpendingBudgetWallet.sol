// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title SpendingBudgetWallet
/// @notice REFERENCE ONLY, never deployed. The common "agent spending budget" pattern, written here so the
///         comparison in BudgetVsMandate.t.sol has something concrete to measure: the owner funds the wallet,
///         and the agent key may send tokens to any address while the total sent in the current period stays
///         within the budget. Lives under contracts/test/ on purpose.
contract SpendingBudgetWallet {
    using SafeERC20 for IERC20;

    IERC20 public immutable token;
    address public immutable owner;
    address public immutable agent;
    uint256 public immutable budgetPerPeriod;
    uint256 public immutable period;

    uint256 public periodStart;
    uint256 public spentInPeriod;

    event Spent(address indexed to, uint256 amount);

    error NotOwner(address caller);
    error NotAgent(address caller);
    error OverBudget(uint256 wouldBe, uint256 budget);

    constructor(IERC20 token_, address owner_, address agent_, uint256 budget_, uint256 period_) {
        token = token_;
        owner = owner_;
        agent = agent_;
        budgetPerPeriod = budget_;
        period = period_;
        periodStart = block.timestamp;
    }

    /// @notice The only limit is the running total in the current period.
    function spend(address to, uint256 amount) external {
        if (msg.sender != agent) revert NotAgent(msg.sender);
        _roll();
        uint256 wouldBe = spentInPeriod + amount;
        if (wouldBe > budgetPerPeriod) revert OverBudget(wouldBe, budgetPerPeriod);
        spentInPeriod = wouldBe;
        emit Spent(to, amount);
        token.safeTransfer(to, amount);
    }

    /// @notice What the agent can still send in this period, capped by what the wallet holds.
    function remaining() external view returns (uint256) {
        uint256 spent = block.timestamp >= periodStart + period ? 0 : spentInPeriod;
        uint256 left = budgetPerPeriod - spent;
        uint256 held = token.balanceOf(address(this));
        return left < held ? left : held;
    }

    function withdraw(uint256 amount) external {
        if (msg.sender != owner) revert NotOwner(msg.sender);
        token.safeTransfer(owner, amount);
    }

    function _roll() private {
        if (block.timestamp >= periodStart + period) {
            periodStart = block.timestamp;
            spentInPeriod = 0;
        }
    }
}
