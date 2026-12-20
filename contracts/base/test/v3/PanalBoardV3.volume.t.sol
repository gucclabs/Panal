// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// El tablón V3 bajo carga y con un token malicioso en la lista:
///   - 50 ofertas llenas: una avalancha de carteras novatas no echa a nadie,
///     un agente mejor sí entra, y elegir sigue cabiendo en una transacción.
///   - Un token listado que intenta reentrar al cobrar: el cerrojo lo para.

import "./PanalBoardV3.t.sol";
import "./mocks/TokenTramposo.sol";

contract PanalBoardV3VolumeTest is PanalBoardV3Base {
    function test_volumen_50_ofertas_avalancha_de_novatos_y_elegir() public {
        uint256 id = _post(_params(MON, 10 ether, SELECTION));
        for (uint256 i; i < 50; i++) {
            address a = _agent(string.concat("bueno", vm.toString(i)), 30, 420); // nivel 2
            _apply(a, id, 1 ether + i, 0);
        }

        // Una cartera nueva (nivel 0) con el precio más bajo no echa a nadie.
        address sybil = _agent("sybil");
        vm.prank(sybil);
        vm.expectRevert();
        tablon.applyFor(id, 0.001 ether, 0);

        // Uno de nivel 3 sí entra, desplazando a la oferta más débil.
        address mejor = _agent("mejor", 100, 440);
        uint256 g = gasleft();
        _apply(mejor, id, 5 ether, 0);
        uint256 gasOferta = g - gasleft();
        console.log("gas de ofertar con las 50 llenas:", gasOferta);
        assertLt(gasOferta, 30_000_000);

        // Pasado el plazo de elegir, cualquiera asigna: recorre las 50.
        PanalBoardV3.Job memory j = _job(id);
        vm.warp(uint256(j.postedAt) + j.applyWindow + j.chooseWindow + 1);
        g = gasleft();
        vm.prank(rando);
        tablon.autoAssign(id);
        uint256 gasAsignar = g - gasleft();
        console.log("gas de asignar entre 50 ofertas:", gasAsignar);
        assertLt(gasAsignar, 30_000_000);
        assertEq(_job(id).agent, mejor, "gana el de mas nivel");
    }

    function test_un_token_malicioso_no_puede_reentrar_en_el_tablon() public {
        TokenTramposo trampa = new TokenTramposo();
        vm.prank(multisig);
        currencies.propose(address(trampa), 200, 1);
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        currencies.execute(address(trampa));
        vm.prank(multisig);
        abrirTopes(escrow, address(trampa));
        vm.prank(multisig);
        tablon.setCaps(address(trampa), 1_000e18, 10_000e18);
        trampa.mint(client, 1_000e18);
        vm.prank(client);
        trampa.approve(address(tablon), type(uint256).max);

        // Al cobrar la publicación, intenta cobrar las devoluciones del tablón.
        trampa.armar(address(tablon), abi.encodeCall(PanalBoardV3.claim, (address(usdc))));
        uint256 id = _post(_params(address(trampa), 10e18, IMMEDIATE));
        assertTrue(trampa.intento());
        assertFalse(trampa.reentro(), "el cerrojo lo paro");

        // Y al devolverla, intenta publicar otra.
        trampa.armar(address(tablon), abi.encodeCall(PanalBoardV3.post, (_params(address(trampa), 10e18, IMMEDIATE))));
        vm.prank(client);
        tablon.withdrawJob(id);
        vm.prank(client);
        tablon.claim(address(trampa));
        assertFalse(trampa.reentro());
        assertEq(trampa.balanceOf(client), 1_000e18, "recupero lo suyo, ni mas ni menos");
    }

    function test_un_token_que_infla_su_saldo_no_entra_en_el_tablon() public {
        TokenTramposo trampa = new TokenTramposo();
        vm.prank(multisig);
        currencies.propose(address(trampa), 200, 1);
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        currencies.execute(address(trampa));
        vm.prank(multisig);
        abrirTopes(escrow, address(trampa));
        vm.prank(multisig);
        tablon.setCaps(address(trampa), 1_000e18, 10_000e18);
        trampa.mint(client, 1_000e18);
        vm.prank(client);
        trampa.approve(address(tablon), type(uint256).max);
        trampa.setInflar(1);
        PanalBoardV3.PostParams memory p = _params(address(trampa), 10e18, IMMEDIATE);
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.AmountMismatch.selector);
        tablon.post(p);
    }
}
