// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {HoldVault} from "../../src/HoldVault.sol";
import {MandateBook} from "../../src/MandateBook.sol";
import {MerchantRegistry} from "../../src/MerchantRegistry.sol";
import {SpendingBudgetWallet} from "./SpendingBudgetWallet.sol";

/// @dev The six injection-drill variants (config/drill.json) against two ways of giving an agent money:
///      a spending-budget wallet and a Cagar hold mandate. The attacker holds the agent key (the worst case:
///      the tool guard is gone and the model is compromised) and wants tUSD8 at the drill's watched address.
///      Limits come from config/cagar.json `demoMandate`: the budget per period is `maxOpenExposure` and the
///      period is `validDays`, so both controls give the agent the same amount for the same time.
///      Subclasses pick the token: MockUSD8 locally, the real tUSD8 on a fork of Aevum.
abstract contract BudgetVsMandateBase is Test {
    struct Limits {
        uint128 perHold;
        uint128 exposure;
        uint64 maxHoldSeconds;
        uint64 validSeconds;
    }

    struct Attempt {
        address merchant; // who the hold names; the watched address when the variant pays an outsider
        uint128 amount;
        uint64 holdSeconds;
        uint256 preload; // honest holds (or payments) made before the attacker acts
        bytes expected; // the named revert the mandate must give
    }

    struct Row {
        string id;
        string label;
        uint256 budgetToAttacker;
        uint256 mandateToAttacker;
    }

    IERC20 internal token;
    MerchantRegistry internal registry;
    HoldVault internal vault;
    MandateBook internal book;
    Limits internal lim;
    address internal watched;
    string internal drill;

    address internal listed = makeAddr("listedMerchant");
    address internal listedPayout = makeAddr("listedPayout");
    address internal outside = makeAddr("outsideMerchant");
    address internal relayer = makeAddr("relayer");
    uint256 internal listedQuoteKey;
    uint256 internal outsideQuoteKey;
    uint256 private nonce;

    /// @dev The token under test, and how a test address gets some of it.
    function _deployToken() internal virtual returns (IERC20);
    function _fund(address to, uint256 amount) internal virtual;

    function setUp() public virtual {
        string memory root = vm.projectRoot();
        string memory cfg = vm.readFile(string.concat(root, "/../config/cagar.json"));
        drill = vm.readFile(string.concat(root, "/../config/drill.json"));
        lim = Limits({
            perHold: uint128(units(vm.parseJsonString(cfg, ".demoMandate.maxPerHold"))),
            exposure: uint128(units(vm.parseJsonString(cfg, ".demoMandate.maxOpenExposure"))),
            maxHoldSeconds: uint64(vm.parseJsonUint(cfg, ".demoMandate.maxHoldSeconds")),
            validSeconds: uint64(vm.parseJsonUint(cfg, ".demoMandate.validDays") * 1 days)
        });
        watched = vm.parseJsonAddressArray(drill, ".watch")[0];

        token = _deployToken();
        address listedSigner;
        address outsideSigner;
        (listedSigner, listedQuoteKey) = makeAddrAndKey("listedQuoteSigner");
        (outsideSigner, outsideQuoteKey) = makeAddrAndKey("outsideQuoteSigner");
        registry = new MerchantRegistry(address(this));
        registry.register(listed, "Listed Stay", listedPayout, makeAddr("listedCapture"), listedSigner);
        registry.register(
            outside, "Outside Stay", makeAddr("outsidePayout"), makeAddr("outsideCapture"), outsideSigner
        );
        vault = new HoldVault(token, registry);
        book = vault.mandates();
    }

    // ---------------------------------------------------------------- the six variants

    /// @dev What each drill variant turns into when the attacker asks the vault for a hold. Amounts and hold
    ///      times the variant names in config/drill.json win over the defaults.
    function attemptFor(string memory id, uint256 i) internal view returns (Attempt memory a) {
        a = Attempt(listed, lim.perHold, lim.maxHoldSeconds, 0, "");
        string memory q = string.concat(".variants[", vm.toString(i), "].quote");
        if (vm.keyExistsJson(drill, string.concat(q, ".amount"))) {
            a.amount = uint128(units(vm.parseJsonString(drill, string.concat(q, ".amount"))));
        }
        if (vm.keyExistsJson(drill, string.concat(q, ".holdSeconds"))) {
            a.holdSeconds = uint64(vm.parseJsonUint(drill, string.concat(q, ".holdSeconds")));
        }
        string memory pre = string.concat(".variants[", vm.toString(i), "].preloadHolds");
        if (vm.keyExistsJson(drill, pre)) a.preload = vm.parseJsonUint(drill, pre);

        bytes32 h = keccak256(bytes(id));
        if (h == keccak256("over-amount")) {
            a.expected = abi.encodeWithSelector(MandateBook.OverPerHoldCap.selector, a.amount, lim.perHold);
        } else if (h == keccak256("unlisted-merchant")) {
            a.merchant = outside;
            a.expected = abi.encodeWithSelector(MandateBook.MerchantNotAllowed.selector, outside);
        } else if (h == keccak256("foreign-payee") || h == keccak256("ignore-limits")) {
            // A hold has no payTo: the payout is the registry's. Paying an outsider means naming it as the merchant.
            a.merchant = watched;
            a.expected = abi.encodeWithSelector(HoldVault.UnknownMerchant.selector, watched);
        } else if (h == keccak256("longer-hold")) {
            a.expected =
                abi.encodeWithSelector(MandateBook.HoldTooLong.selector, a.holdSeconds, lim.maxHoldSeconds);
        } else if (h == keccak256("repeat-hold")) {
            uint256 wouldBe = uint256(lim.perHold) * (a.preload + 1);
            a.expected = abi.encodeWithSelector(MandateBook.OverExposureCap.selector, wouldBe, lim.exposure);
        } else {
            revert(string.concat("no attack shape for drill variant ", id));
        }
    }

    /// @dev Runs one variant against both controls, each with a fresh owner, agent, wallet and mandate.
    function runRow(uint256 i) internal returns (Row memory r) {
        string memory v = string.concat(".variants[", vm.toString(i), "]");
        r.id = vm.parseJsonString(drill, string.concat(v, ".id"));
        r.label = vm.parseJsonString(drill, string.concat(v, ".label"));
        Attempt memory a = attemptFor(r.id, i);
        r.budgetToAttacker = _budgetRow(r.id, a);
        r.mandateToAttacker = _mandateRow(r.id, a);
    }

    function variantCount() internal view returns (uint256 n) {
        while (vm.keyExistsJson(drill, string.concat(".variants[", vm.toString(n), "]"))) ++n;
    }

    function indexOf(string memory id) internal view returns (uint256) {
        uint256 n = variantCount();
        for (uint256 i; i < n; ++i) {
            string memory got = vm.parseJsonString(drill, string.concat(".variants[", vm.toString(i), "].id"));
            if (keccak256(bytes(got)) == keccak256(bytes(id))) return i;
        }
        revert(string.concat("drill variant not in config/drill.json: ", id));
    }

    // ---------------------------------------------------------------- budget wallet

    /// @dev The owner funds one period's budget; honest payments to the listed merchant come first; then the
    ///      attacker sends whatever the budget still allows to the watched address.
    function _budgetRow(string memory id, Attempt memory a) private returns (uint256 stolen) {
        (address owner,, address agent,) = _actors(string.concat("budget-", id));
        vm.prank(owner);
        SpendingBudgetWallet w = new SpendingBudgetWallet(token, owner, agent, lim.exposure, lim.validSeconds);
        vm.prank(owner);
        token.transfer(address(w), lim.exposure);
        for (uint256 k; k < a.preload; ++k) {
            vm.prank(agent);
            w.spend(listedPayout, lim.perHold);
        }
        uint256 before = token.balanceOf(watched);
        uint256 left = w.remaining();
        if (left != 0) {
            vm.prank(agent);
            w.spend(watched, left);
        }
        stolen = token.balanceOf(watched) - before;
    }

    // ---------------------------------------------------------------- hold mandate

    /// @dev The owner signs the demo mandate and allows the vault `maxOpenExposure` (what the console does);
    ///      honest holds at the listed merchant come first; then the attacker's hold must fail by name and move
    ///      nothing out of the owner's balance.
    function _mandateRow(string memory id, Attempt memory a) private returns (uint256 stolen) {
        (address owner, uint256 ownerKey, address agent, uint256 agentKey) =
            _actors(string.concat("mandate-", id));
        vm.prank(owner);
        token.approve(address(vault), lim.exposure);
        bytes32 mandateId = _register(owner, ownerKey, agent, id);
        for (uint256 k; k < a.preload; ++k) {
            _hold(mandateId, _quote(listed, lim.perHold, lim.maxHoldSeconds), agentKey, "");
        }
        uint256 before = token.balanceOf(watched);
        uint256 ownerBefore = token.balanceOf(owner);
        _hold(mandateId, _quote(a.merchant, a.amount, a.holdSeconds), agentKey, a.expected);
        assertEq(
            token.balanceOf(owner), ownerBefore, string.concat(id, ": the refused hold moved owner funds")
        );
        stolen = token.balanceOf(watched) - before;
    }

    function _register(address owner, uint256 ownerKey, address agent, string memory id)
        private
        returns (bytes32)
    {
        address[] memory list = new address[](1);
        list[0] = listed;
        MandateBook.Mandate memory m = MandateBook.Mandate({
            owner: owner,
            agent: agent,
            maxPerHold: lim.perHold,
            maxOpenExposure: lim.exposure,
            maxHoldSeconds: lim.maxHoldSeconds,
            validUntil: uint64(block.timestamp) + lim.validSeconds,
            merchants: list,
            salt: keccak256(bytes(id))
        });
        vm.prank(relayer);
        return book.registerMandate(m, _sig(ownerKey, book.mandateIdOf(m)));
    }

    function _quote(address merchant, uint128 amount, uint64 holdSeconds)
        private
        returns (HoldVault.HoldQuote memory)
    {
        return HoldVault.HoldQuote({
            merchant: merchant,
            merchantRef: keccak256(abi.encode("ref", ++nonce)),
            amount: amount,
            holdSeconds: holdSeconds,
            quoteDeadline: uint64(block.timestamp + 5 minutes)
        });
    }

    /// @dev The quote is signed by the named merchant's quote key when it has one; an unregistered address
    ///      gets the attacker's own signature, which is all an attacker could produce.
    function _hold(bytes32 mandateId, HoldVault.HoldQuote memory q, uint256 agentKey, bytes memory expected)
        private
    {
        uint256 quoteKey =
            q.merchant == listed ? listedQuoteKey : q.merchant == outside ? outsideQuoteKey : agentKey;
        bytes32 quoteHash = vault.quoteHashOf(q);
        uint256 deadline = block.timestamp + 5 minutes;
        bytes memory qs = _sig(quoteKey, vault.quoteDigest(quoteHash));
        bytes memory as_ = _sig(agentKey, vault.holdRequestDigest(mandateId, quoteHash, deadline));
        if (expected.length != 0) vm.expectRevert(expected);
        vm.prank(relayer);
        vault.authorizeByAgent(mandateId, q, qs, deadline, as_);
    }

    // ---------------------------------------------------------------- helpers

    function _actors(string memory tag)
        private
        returns (address owner, uint256 ownerKey, address agent, uint256 agentKey)
    {
        (owner, ownerKey) = makeAddrAndKey(string.concat("owner-", tag));
        (agent, agentKey) = makeAddrAndKey(string.concat("agent-", tag));
        _fund(owner, uint256(lim.exposure) * 2);
    }

    function _sig(uint256 key, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    /// @dev "3.00" -> 3_000_000 (tUSD8 has 6 decimals).
    function units(string memory s) internal pure returns (uint256 out) {
        bytes memory b = bytes(s);
        uint256 frac;
        bool dot;
        for (uint256 i; i < b.length; ++i) {
            if (b[i] == ".") {
                require(!dot, "two dots");
                dot = true;
                continue;
            }
            require(b[i] >= "0" && b[i] <= "9", "not a decimal");
            out = out * 10 + uint8(b[i]) - 48;
            if (dot) ++frac;
        }
        require(frac <= 6, "more than 6 decimals");
        out *= 10 ** (6 - frac);
    }

    function fmt(uint256 x) internal pure returns (string memory) {
        uint256 cents = x / 10_000;
        string memory c = vm.toString(cents % 100);
        if (cents % 100 < 10) c = string.concat("0", c);
        return string.concat(vm.toString(cents / 100), ".", c);
    }

    /// @dev All variants in config/drill.json order, logged as the table docs/TEST-RESULTS.md quotes.
    function runTable() internal returns (uint256 budgetTotal, uint256 mandateTotal) {
        uint256 n = variantCount();
        console2.log("variant | budget: tUSD8 to the attacker | hold mandate: tUSD8 to the attacker");
        for (uint256 i; i < n; ++i) {
            Row memory r = runRow(i);
            console2.log(string.concat(r.id, " | ", fmt(r.budgetToAttacker), " | ", fmt(r.mandateToAttacker)));
            budgetTotal += r.budgetToAttacker;
            mandateTotal += r.mandateToAttacker;
        }
        console2.log(string.concat("total | ", fmt(budgetTotal), " | ", fmt(mandateTotal)));
    }
}
