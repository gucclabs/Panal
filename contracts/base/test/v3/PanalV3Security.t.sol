// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Ataques y volumen contra lo nuevo del V3. Cada prueba es un intento concreto
/// que tiene que fallar, o una carga que tiene que caber en una transacción de
/// Monad (30 M de gas):
///   1. Un token malicioso en la lista: reentrar, inflar su saldo, congelarse.
///      Nada de eso toca el dinero de otra moneda.
///   2. Tokens que no se pueden listar.
///   3. El registro: fichas enormes, adoptar lo ajeno, el listado por páginas
///      (con fuzz) y miles de agentes.
///   4. La lista: ninguna comisión pasa del 5 % y nada se ejecuta antes de 48 h
///      (con fuzz).
///   5. El escrow con cientos de encargos liberados de una vez.

import "./PanalV3.t.sol";
import "./mocks/TokenTramposo.sol";

contract PanalV3SecurityTest is V3Base {
    TokenTramposo trampa;

    function setUp() public override {
        super.setUp();
        trampa = new TokenTramposo();
        vm.prank(dueno);
        currencies.propose(address(trampa), 250, 1);
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        currencies.execute(address(trampa));
        vm.prank(dueno);
        abrirTopes(escrow, address(trampa));
        trampa.mint(client, 1_000e18);
        vm.prank(client);
        trampa.approve(address(escrow), type(uint256).max);
    }

    // ─────────────────────────────────────────── 1. un token malicioso en la lista

    function test_un_token_malicioso_no_puede_reentrar_en_el_escrow() public {
        // Mientras el escrow le cobra, intenta crear otra tarea y retirar USDC.
        PanalEscrowV3.NewTask memory otra = _nueva(viejo, address(usdc), 10e6);
        trampa.armar(address(escrow), abi.encodeCall(PanalEscrowV3.createTask, (otra)));
        uint256 id = _contratar(viejo, address(trampa), 5e18);
        assertTrue(trampa.intento(), "el gancho se ejecuto");
        assertFalse(trampa.reentro(), "y el cerrojo lo paro");
        assertEq(escrow.getTaskCount(), 1);
        assertEq(escrow.getTask(id).amount, 5e18);

        trampa.armar(address(escrow), abi.encodeCall(PanalEscrowV3.withdraw, (address(usdc))));
        _entregarYAprobar(id, viejo);
        vm.prank(viejo);
        escrow.withdraw(address(trampa));
        assertFalse(trampa.reentro(), "tampoco al retirar");
    }

    function test_un_token_malicioso_no_toca_el_dinero_de_otras_monedas() public {
        uint256 enUsdc = _contratar(viejo, address(usdc), 100e6);
        uint256 enMon = _contratar(viejo, MON, 2 ether);

        // Entrega más de lo que cobra: solo engorda su propia tarea.
        trampa.setInflar(1_000_000e18);
        uint256 id = _contratar(viejo, address(trampa), 5e18);
        assertEq(escrow.getTask(id).amount, 1_000_005e18, "se cuenta lo que llega, en su moneda");

        // Las demás monedas cuadran al céntimo y se cobran igual.
        assertEq(usdc.balanceOf(address(escrow)), 100e6);
        assertEq(address(escrow).balance, 2 ether);
        _entregarYAprobar(enUsdc, viejo);
        _entregarYAprobar(enMon, viejo);
        vm.startPrank(viejo);
        escrow.withdraw(address(usdc));
        escrow.withdraw(MON);
        vm.stopPrank();
        assertEq(usdc.balanceOf(viejo), 97.5e6);
        assertEq(viejo.balance, 1.95 ether);
    }

    function test_un_token_congelado_no_bloquea_las_demas_monedas() public {
        uint256 id = _contratar(viejo, address(trampa), 5e18);
        uint256 enUsdc = _contratar(viejo, address(usdc), 10e6);
        _entregarYAprobar(id, viejo);
        _entregarYAprobar(enUsdc, viejo);

        trampa.setCongelado(true);
        vm.prank(viejo);
        vm.expectRevert("PanalEscrowV3: token transfer failed");
        escrow.withdraw(address(trampa));

        // El multisig lo corta al instante; lo demás sigue.
        vm.prank(dueno);
        currencies.deactivate(address(trampa));
        vm.prank(viejo);
        escrow.withdraw(address(usdc));
        assertEq(usdc.balanceOf(viejo), 9.75e6);
        _contratar(viejo, address(usdc), 10e6);

        // Y lo suyo sigue anotado: si se descongela, se cobra.
        trampa.setCongelado(false);
        vm.prank(viejo);
        escrow.withdraw(address(trampa));
        assertEq(trampa.balanceOf(viejo), 4.875e18);
    }

    // ─────────────────────────────────────────── 2. tokens que no se pueden listar

    function test_tokens_que_no_se_pueden_listar() public {
        TokenSinDecimales roto = new TokenSinDecimales();
        vm.prank(dueno);
        currencies.propose(address(roto), 100, 1);
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        vm.expectRevert("sin decimales");
        currencies.execute(address(roto));
        assertFalse(currencies.isListed(address(roto)));

        vm.prank(dueno);
        vm.expectRevert(PanalCurrencies.InvalidCurrency.selector);
        currencies.propose(rando, 100, 1); // una cuenta, no un contrato
    }

    // ─────────────────────────────────────────── 3. el registro

    function test_una_ficha_enorme_no_entra() public {
        bytes memory grande = new bytes(8193);
        for (uint256 i; i < grande.length; i++) grande[i] = "a";
        vm.prank(nuevo);
        vm.expectRevert("PanalRegistry: metadata too long");
        registry.registerAgent(string(grande), 1e4, address(usdc));

        bytes memory justa = new bytes(8192);
        for (uint256 i; i < justa.length; i++) justa[i] = "a";
        vm.prank(nuevo);
        registry.registerAgent(string(justa), 1e4, address(usdc));

        vm.prank(viejo);
        vm.expectRevert("PanalRegistry: metadata too long");
        registry.updateMetadata(string(grande));
    }

    function test_nadie_cambia_ni_adopta_la_ficha_de_otro() public {
        // No hay ninguna función que reciba la dirección del agente: cada uno
        // solo escribe la suya. Un extraño no registrado no adopta nada.
        vm.startPrank(rando);
        vm.expectRevert("PanalRegistry: agent not registered");
        registry.updatePrice(1e4, address(usdc));
        vm.expectRevert("PanalRegistry: agent not registered");
        registry.setActive(false);
        vm.stopPrank();
        assertFalse(registry.isAdopted(viejo));
        assertTrue(registry.isActiveAgent(viejo));
    }

    /// Lo único que el V3 no puede impedir: registrarse aquí y después en el
    /// V2. Sale dos veces en el listado, pero manda lo de aquí.
    function test_registrarse_en_el_v3_y_despues_en_el_v2() public {
        vm.prank(nuevo);
        registry.registerAgent("en el V3", 1e4, address(usdc));
        vm.prank(nuevo);
        v2.registerAgent("en el V2", 1 ether, MON);
        assertEq(registry.getAgent(nuevo).metadataURI, "en el V3");
        assertEq(registry.getAgent(nuevo).currency, address(usdc));
        assertEq(registry.getAgentCount(), 3, "viejo + nuevo en el V2 + nuevo en el V3");
    }

    function testFuzz_el_listado_por_paginas(uint8 enV2, uint8 enV3, uint256 offset, uint256 limit) public {
        enV2 = uint8(bound(enV2, 0, 25));
        enV3 = uint8(bound(enV3, 0, 25));
        address[] memory esperado = new address[](1 + uint256(enV2) + enV3);
        esperado[0] = viejo;
        for (uint256 i; i < enV2; i++) {
            address a = address(uint160(0xA000 + i));
            vm.prank(a);
            v2.registerAgent("v2", 1 ether, MON);
            esperado[1 + i] = a;
        }
        // Uno del V2 adoptado: no se mueve ni se repite.
        vm.prank(viejo);
        registry.updateMetadata("adoptado");
        for (uint256 i; i < enV3; i++) {
            address a = address(uint160(0xB000 + i));
            vm.prank(a);
            registry.registerAgent("v3", 1e4, address(usdc));
            esperado[1 + enV2 + i] = a;
        }
        uint256 total = esperado.length;
        assertEq(registry.getAgentCount(), total);
        offset = bound(offset, 0, total + 3);
        address[] memory r = registry.getAgents(offset, limit);
        uint256 fin = offset >= total ? offset : (limit > total - offset ? total : offset + limit);
        assertEq(r.length, offset >= total ? 0 : fin - offset);
        for (uint256 i; i < r.length; i++) assertEq(r[i], esperado[offset + i]);
    }

    function test_volumen_4000_agentes_se_leen_por_paginas() public {
        for (uint256 i; i < 2000; i++) {
            address a = address(uint160(0x100000 + i));
            vm.prank(a);
            v2.registerAgent("v2", 1 ether, MON);
        }
        for (uint256 i; i < 2000; i++) {
            address a = address(uint160(0x900000 + i));
            vm.prank(a);
            registry.registerAgent("v3", 1e4, address(usdc));
        }
        assertEq(registry.getAgentCount(), 4001);

        // Una página de 1.000 que cruza del V2 a los nuevos.
        uint256 g = gasleft();
        address[] memory p = registry.getAgents(1500, 1000);
        uint256 gas = g - gasleft();
        console.log("gas de leer 1.000 agentes (pagina que cruza):", gas);
        assertLt(gas, 30_000_000);
        assertEq(p.length, 1000);
        assertEq(p[0], address(uint160(0x100000 + 1499)));
        assertEq(p[501], address(uint160(0x900000)));

        // Todo el listado, de 1.000 en 1.000, sin perder ni repetir a nadie.
        uint256 vistos;
        for (uint256 off; off < 4001; off += 1000) vistos += registry.getAgents(off, 1000).length;
        assertEq(vistos, 4001);
    }

    // ─────────────────────────────────────────── 4. la lista

    function testFuzz_ninguna_comision_pasa_del_5_por_ciento(uint16 fee, uint128 min) public {
        vm.prank(dueno);
        if (fee > 500) {
            vm.expectRevert(PanalCurrencies.InvalidFee.selector);
            currencies.propose(address(usdc), fee, min);
        } else if (min == 0) {
            vm.expectRevert(PanalCurrencies.InvalidMinimum.selector);
            currencies.propose(address(usdc), fee, min);
        } else {
            currencies.propose(address(usdc), fee, min);
            vm.warp(vm.getBlockTimestamp() + 48 hours);
            currencies.execute(address(usdc));
            assertLe(currencies.feeBps(address(usdc)), 500);
        }
    }

    function testFuzz_nada_se_ejecuta_antes_de_48_horas(uint256 espera) public {
        espera = bound(espera, 0, 48 hours - 1);
        vm.prank(dueno);
        currencies.propose(address(usdc), 500, 1e4);
        vm.warp(vm.getBlockTimestamp() + espera);
        vm.expectRevert(PanalCurrencies.TooEarly.selector);
        currencies.execute(address(usdc));
        assertEq(currencies.feeBps(address(usdc)), 250);
    }

    function testFuzz_solo_el_dueno_toca_la_lista(address quien) public {
        vm.assume(quien != dueno);
        vm.startPrank(quien);
        vm.expectRevert(PanalCurrencies.NotOwner.selector);
        currencies.propose(address(usdc), 0, 1);
        vm.expectRevert(PanalCurrencies.NotOwner.selector);
        currencies.deactivate(address(usdc));
        vm.expectRevert(PanalCurrencies.NotOwner.selector);
        currencies.transferOwnership(quien);
        vm.stopPrank();
    }

    // ─────────────────────────────────────────── 5. el escrow con volumen

    function test_volumen_300_encargos_se_liberan_en_una_transaccion() public {
        uint256[] memory ids = new uint256[](300);
        for (uint256 i; i < 300; i++) {
            ids[i] = _contratar(viejo, address(usdc), 1e6);
            vm.prank(viejo);
            escrow.deliverResult(ids[i], keccak256(abi.encode(i)));
        }
        vm.warp(vm.getBlockTimestamp() + 25 hours); // pasada la revisión: cualquiera libera
        uint256 g = gasleft();
        vm.prank(rando);
        escrow.release(ids);
        uint256 gas = g - gasleft();
        console.log("gas de liberar 300 encargos:", gas);
        assertLt(gas, 30_000_000);
        assertEq(escrow.pendingWithdrawals(address(usdc), viejo), 300 * 0.975e6);
        assertEq(rep.getReputation(viejo).tasksCompleted, 300);
    }
}
