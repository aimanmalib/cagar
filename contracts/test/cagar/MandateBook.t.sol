// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MandateBook} from "../../src/MandateBook.sol";
import {MandateBase} from "./MandateBase.sol";

contract MandateBookTest is MandateBase {
    bytes32 internal constant PERMIT_TYPEHASH =
        keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)");

    function setUp() public override {
        super.setUp();
        vm.prank(mOwner);
        token.approve(address(vault), 0); // permit tests start from no allowance
    }

    function permitArgs(uint256 value) internal view returns (MandateBook.PermitArgs memory p) {
        uint256 deadline = block.timestamp + 1 hours;
        bytes32 structHash = keccak256(
            abi.encode(PERMIT_TYPEHASH, mOwner, address(vault), value, token.nonces(mOwner), deadline)
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(mOwnerKey, digest);
        p = MandateBook.PermitArgs({value: value, deadline: deadline, v: v, r: r, s: s});
    }

    // ---------------------------------------------------------------- register

    function test_register_storesMandate() public {
        MandateBook.Mandate memory m = mandate();
        bytes32 id = register(m);
        MandateBook.Mandate memory stored = book.mandateOf(id);
        assertEq(stored.owner, mOwner);
        assertEq(stored.agent, agent);
        assertEq(stored.maxPerHold, PER_HOLD);
        assertEq(stored.maxOpenExposure, EXPOSURE);
        assertEq(stored.merchants.length, 1);
        assertEq(stored.merchants[0], merchant);
        assertFalse(book.isRevoked(id));
        assertEq(book.openExposure(id), 0);
    }

    function test_register_revertsOnDuplicate() public {
        MandateBook.Mandate memory m = mandate();
        bytes32 id = register(m);
        bytes memory sig = signWith(mOwnerKey, id);
        vm.expectRevert(abi.encodeWithSelector(MandateBook.MandateExists.selector, id));
        book.registerMandate(m, sig);
    }

    function test_register_revertsOnWrongSigner() public {
        MandateBook.Mandate memory m = mandate();
        bytes memory sig = signWith(agentKey, book.mandateIdOf(m));
        vm.expectRevert(MandateBook.BadOwnerSig.selector);
        book.registerMandate(m, sig);
    }

    function test_register_revertsOnTamperedLimits() public {
        MandateBook.Mandate memory m = mandate();
        bytes memory sig = signWith(mOwnerKey, book.mandateIdOf(m));
        m.maxPerHold = 50e6; // relayer raises the cap after the owner signed
        vm.expectRevert(MandateBook.BadOwnerSig.selector);
        book.registerMandate(m, sig);
    }

    function test_register_revertsOnBadMerchantList() public {
        MandateBook.Mandate memory m = mandate();
        m.merchants = new address[](0);
        vm.expectRevert(abi.encodeWithSelector(MandateBook.BadMerchantList.selector, 0));
        book.registerMandate(m, "");
        m.merchants = new address[](9);
        vm.expectRevert(abi.encodeWithSelector(MandateBook.BadMerchantList.selector, 9));
        book.registerMandate(m, "");
    }

    function test_register_acceptsEightMerchants() public {
        MandateBook.Mandate memory m = mandate();
        m.merchants = new address[](8);
        for (uint256 i = 0; i < 8; ++i) {
            m.merchants[i] = address(uint160(i + 1));
        }
        assertEq(book.mandateOf(register(m)).merchants.length, 8);
    }

    function test_register_revertsOnZeroAgent() public {
        MandateBook.Mandate memory m = mandate();
        m.agent = address(0);
        vm.expectRevert(MandateBook.ZeroAddress.selector);
        book.registerMandate(m, "");
    }

    // ---------------------------------------------------------------- permitAndRegister

    function test_permitAndRegister_setsAllowanceAndMandate() public {
        MandateBook.Mandate memory m = mandate();
        MandateBook.PermitArgs memory p = permitArgs(EXPOSURE);
        bytes memory sig = signWith(mOwnerKey, book.mandateIdOf(m));
        vm.prank(relayer);
        bytes32 id = book.permitAndRegister(p, m, sig);
        assertEq(IERC20(address(token)).allowance(mOwner, address(vault)), EXPOSURE);
        assertEq(book.mandateOf(id).owner, mOwner);
    }

    function test_permitAndRegister_survivesFrontRunPermit() public {
        MandateBook.Mandate memory m = mandate();
        MandateBook.PermitArgs memory p = permitArgs(EXPOSURE);
        token.permit(mOwner, address(vault), p.value, p.deadline, p.v, p.r, p.s); // someone submits it first
        bytes memory sig = signWith(mOwnerKey, book.mandateIdOf(m));
        bytes32 id = book.permitAndRegister(p, m, sig);
        assertEq(book.mandateOf(id).owner, mOwner);
    }

    function test_permitAndRegister_revertsWithoutAllowance() public {
        MandateBook.Mandate memory m = mandate();
        MandateBook.PermitArgs memory p = permitArgs(EXPOSURE);
        p.s = bytes32(uint256(p.s) ^ 1); // broken permit
        bytes memory sig = signWith(mOwnerKey, book.mandateIdOf(m));
        vm.expectRevert(abi.encodeWithSelector(MandateBook.InsufficientAllowance.selector, 0, EXPOSURE));
        book.permitAndRegister(p, m, sig);
    }

    // ---------------------------------------------------------------- revoke

    function test_revoke_byOwner() public {
        bytes32 id = register(mandate());
        vm.prank(mOwner);
        book.revoke(id);
        assertTrue(book.isRevoked(id));
    }

    function test_revoke_revertsForOthersAndTwice() public {
        bytes32 id = register(mandate());
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(MandateBook.NotMandateOwner.selector, agent));
        book.revoke(id);
        vm.startPrank(mOwner);
        book.revoke(id);
        vm.expectRevert(abi.encodeWithSelector(MandateBook.MandateRevoked.selector, id));
        book.revoke(id);
        vm.stopPrank();
    }

    function test_revoke_revertsOnUnknown() public {
        vm.expectRevert(abi.encodeWithSelector(MandateBook.UnknownMandate.selector, bytes32(uint256(1))));
        book.revoke(bytes32(uint256(1)));
    }

    function revokeSig(bytes32 id, uint256 deadline, uint256 key) internal view returns (bytes memory) {
        bytes32 structHash = keccak256(abi.encode(book.REVOKE_TYPEHASH(), id, deadline));
        return signWith(key, keccak256(abi.encodePacked("\x19\x01", book.DOMAIN_SEPARATOR(), structHash)));
    }

    function test_revokeWithSig_relayed() public {
        bytes32 id = register(mandate());
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory sig = revokeSig(id, deadline, mOwnerKey);
        vm.prank(relayer);
        book.revokeWithSig(id, deadline, sig);
        assertTrue(book.isRevoked(id));
    }

    function test_revokeWithSig_revertsOnWrongSignerOrExpired() public {
        bytes32 id = register(mandate());
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory bad = revokeSig(id, deadline, agentKey);
        vm.expectRevert(MandateBook.BadOwnerSig.selector);
        book.revokeWithSig(id, deadline, bad);
        bytes memory good = revokeSig(id, deadline, mOwnerKey);
        vm.warp(deadline + 1);
        vm.expectRevert(MandateBook.SignatureExpired.selector);
        book.revokeWithSig(id, deadline, good);
    }

    // ---------------------------------------------------------------- vault-only hooks

    function test_reserveAndSettle_onlyVault() public {
        bytes32 id = register(mandate());
        vm.expectRevert(abi.encodeWithSelector(MandateBook.NotVault.selector, address(this)));
        book.reserve(id, bytes32(0), "", merchant, 1, 1);
        vm.expectRevert(abi.encodeWithSelector(MandateBook.NotVault.selector, address(this)));
        book.settle(id, 1);
    }

    function test_constructor_revertsOnZeroAddress() public {
        vm.expectRevert(MandateBook.ZeroAddress.selector);
        new MandateBook(IERC20(address(0)), address(1));
        vm.expectRevert(MandateBook.ZeroAddress.selector);
        new MandateBook(IERC20(address(token)), address(0));
    }
}
