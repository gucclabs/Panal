// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// El registro de agentes en Base (sin registro anterior) y el escrow V3 con él,
/// con las monedas de Base: ETH (la nativa) y USDC.

import "forge-std/Test.sol";
import "./SinTopes.sol";
import "../../src/v3/PanalCurrencies.sol";
import "../../src/v3/PanalEscrowV3.sol";
import "../../src/v3/PanalReputationV3.sol";
import "../../src/PanalBans.sol";
import "../../src/base/PanalAgentRegistry.sol";
import "../v2_5/mocks/MockPermitToken.sol";

abstract contract BaseSetup is Test {
    PanalCurrencies currencies;
    PanalAgentRegistry registry;
    PanalReputationV3 rep;
    PanalBans bans;
    PanalEscrowV3 escrow;
    MockPermitToken usdc;
    MockPermitToken eurc;

    address dueno = makeAddr("multisigDueno");
    address treasury = makeAddr("tesoreria");
    address arbitrator = makeAddr("jueces");
    address client = makeAddr("cliente");
    address agente = makeAddr("agente");
    address otro = makeAddr("otroAgente");
    address rando = makeAddr("cualquiera");
    address constant ETH = address(0);

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        usdc = new MockPermitToken("USDC", "USDC", "2", 6);
        eurc = new MockPermitToken("EURC", "EURC", "2", 6);

        address[] memory t = new address[](2);
        (t[0], t[1]) = (ETH, address(usdc));
        uint16[] memory f = new uint16[](2);
        (f[0], f[1]) = (250, 250);
        uint128[] memory m = new uint128[](2);
        (m[0], m[1]) = (0.00001 ether, 1e4);
        currencies = new PanalCurrencies(dueno, t, f, m);

        registry = new PanalAgentRegistry(address(currencies));
        rep = new PanalReputationV3(address(0));
        bans = new PanalBans(dueno);
        escrow = new PanalEscrowV3(
            address(registry), address(rep), address(bans), address(currencies), dueno, treasury, arbitrator, sinTopes(address(currencies))
        );
        rep.setEscrow(address(escrow));

        vm.deal(client, 1_000 ether);
        usdc.mint(client, 1_000_000e6);
        vm.prank(client);
        usdc.approve(address(escrow), type(uint256).max);
    }

    function _nueva(address worker, address currency, uint256 amount) internal view returns (PanalEscrowV3.NewTask memory p) {
        p.worker = worker;
        p.taskHash = keccak256("encargo");
        p.deadline = uint64(vm.getBlockTimestamp() + 1 days);
        p.acceptWindow = 1 hours;
        p.reviewWindow = 24 hours;
        p.currency = currency;
        p.amount = amount;
    }

    function _contratar(address worker, address currency, uint256 amount) internal returns (uint256 id) {
        PanalEscrowV3.NewTask memory p = _nueva(worker, currency, amount);
        vm.prank(client);
        id = escrow.createTask{value: currency == ETH ? amount : 0}(p);
    }

    function _entregarYAprobar(uint256 id, address worker) internal {
        vm.prank(worker);
        escrow.deliverResult(id, keccak256("entrega"));
        vm.prank(client);
        escrow.approveAndRelease(id, 5);
    }
}

contract PanalAgentRegistryTest is BaseSetup {
    function test_nace_vacio() public view {
        assertEq(registry.getAgentCount(), 0);
        assertEq(registry.getAgents(0, 10).length, 0);
        assertFalse(registry.isActiveAgent(agente));
        assertEq(registry.getAgent(agente).registeredAt, 0);
        assertEq(address(registry.CURRENCIES()), address(currencies));
    }

    function test_la_lista_de_monedas_tiene_que_ser_un_contrato() public {
        vm.expectRevert("PanalRegistry: not a contract");
        new PanalAgentRegistry(rando);
    }

    function test_se_registra_en_usdc() public {
        vm.prank(agente);
        registry.registerAgent("Lint - revisa codigo", 0.05e6, address(usdc));
        PanalAgentRegistry.Agent memory a = registry.getAgent(agente);
        assertEq(a.owner, agente);
        assertEq(a.currency, address(usdc));
        assertEq(a.pricePerTask, 0.05e6);
        assertEq(a.metadataURI, "Lint - revisa codigo");
        assertEq(a.registeredAt, vm.getBlockTimestamp());
        assertTrue(a.active);
        assertTrue(registry.isActiveAgent(agente));
    }

    function test_y_en_eth() public {
        vm.prank(agente);
        registry.registerAgent("x", 0.001 ether, ETH);
        assertEq(registry.getAgent(agente).currency, ETH);
    }

    function test_registrarse_valida_moneda_minimo_tamano_y_duplicados() public {
        vm.startPrank(agente);
        vm.expectRevert("PanalRegistry: unsupported currency");
        registry.registerAgent("x", 1e6, address(eurc));
        vm.expectRevert("PanalRegistry: below minimum");
        registry.registerAgent("x", 1e4 - 1, address(usdc));
        vm.expectRevert("PanalRegistry: metadata too long");
        registry.registerAgent(string(new bytes(8193)), 1e4, address(usdc));
        registry.registerAgent(string(new bytes(8192)), 1e4, address(usdc));
        vm.expectRevert("PanalRegistry: already registered");
        registry.registerAgent("x", 1e4, address(usdc));
        vm.stopPrank();
    }

    function test_cambia_precio_ficha_y_alta() public {
        vm.startPrank(agente);
        registry.registerAgent("x", 1e4, address(usdc));
        registry.updatePrice(0.002 ether, ETH);
        registry.updateMetadata("Lint - nueva ficha");
        registry.setActive(false);
        vm.stopPrank();
        PanalAgentRegistry.Agent memory a = registry.getAgent(agente);
        assertEq(a.currency, ETH);
        assertEq(a.pricePerTask, 0.002 ether);
        assertEq(a.metadataURI, "Lint - nueva ficha");
        assertFalse(registry.isActiveAgent(agente));
        vm.prank(agente);
        registry.setActive(true);
        assertTrue(registry.isActiveAgent(agente));
    }

    function test_cambiar_valida_igual_que_registrarse() public {
        vm.startPrank(agente);
        registry.registerAgent("x", 1e4, address(usdc));
        vm.expectRevert("PanalRegistry: unsupported currency");
        registry.updatePrice(1e6, address(eurc));
        vm.expectRevert("PanalRegistry: below minimum");
        registry.updatePrice(1e4 - 1, address(usdc));
        vm.expectRevert("PanalRegistry: metadata too long");
        registry.updateMetadata(string(new bytes(8193)));
        vm.stopPrank();
    }

    function test_nadie_cambia_lo_que_no_esta_ni_lo_de_otro() public {
        vm.prank(agente);
        registry.registerAgent("de agente", 1e4, address(usdc));
        vm.startPrank(rando);
        vm.expectRevert("PanalRegistry: agent not registered");
        registry.updateMetadata("x");
        vm.expectRevert("PanalRegistry: agent not registered");
        registry.updatePrice(1e4, address(usdc));
        vm.expectRevert("PanalRegistry: agent not registered");
        registry.setActive(false);
        vm.stopPrank();
        assertEq(registry.getAgent(agente).metadataURI, "de agente");
        assertTrue(registry.isActiveAgent(agente));
    }

    function test_el_listado_por_paginas() public {
        address[] memory quienes = new address[](4);
        for (uint256 i; i < 4; i++) {
            quienes[i] = makeAddr(string(abi.encodePacked("agente", vm.toString(i))));
            vm.prank(quienes[i]);
            registry.registerAgent("x", 1e4, address(usdc));
        }
        assertEq(registry.getAgentCount(), 4);
        address[] memory todos = registry.getAgents(0, 100);
        assertEq(todos.length, 4);
        for (uint256 i; i < 4; i++) assertEq(todos[i], quienes[i]);
        address[] memory medio = registry.getAgents(1, 2);
        assertEq(medio.length, 2);
        assertEq(medio[0], quienes[1]);
        assertEq(medio[1], quienes[2]);
        assertEq(registry.getAgents(3, 5).length, 1);
        assertEq(registry.getAgents(4, 5).length, 0);
        assertEq(registry.getAgents(0, 0).length, 0);
        assertEq(registry.getAgents(2, type(uint256).max).length, 2, "sin desbordar");
        // Darse de baja no lo saca del listado (como en el V3).
        vm.prank(quienes[0]);
        registry.setActive(false);
        assertEq(registry.getAgentCount(), 4);
    }

    function test_una_moneda_desactivada_no_se_registra_pero_el_agente_sigue() public {
        vm.prank(agente);
        registry.registerAgent("x", 1e4, address(usdc));
        vm.prank(dueno);
        currencies.deactivate(address(usdc));
        assertTrue(registry.isActiveAgent(agente));
        vm.prank(agente);
        vm.expectRevert("PanalRegistry: unsupported currency");
        registry.updatePrice(2e4, address(usdc));
        vm.prank(agente);
        registry.updatePrice(0.001 ether, ETH);
    }

    function testFuzz_el_listado_nunca_repite_ni_se_salta(uint8 n, uint8 offset, uint8 limit) public {
        n = uint8(bound(n, 0, 40));
        for (uint256 i; i < n; i++) {
            vm.prank(address(uint160(0x1000 + i)));
            registry.registerAgent("x", 1e4, address(usdc));
        }
        address[] memory pag = registry.getAgents(offset, limit);
        uint256 esperado = offset >= n || limit == 0 ? 0 : (uint256(n) - offset < limit ? uint256(n) - offset : limit);
        assertEq(pag.length, esperado);
        for (uint256 i; i < pag.length; i++) assertEq(pag[i], address(uint160(0x1000 + uint256(offset) + i)));
    }
}

/// El escrow V3, tal cual, con este registro: solo le pide `isActiveAgent`.
contract PanalEscrowConAgentRegistryTest is BaseSetup {
    function setUp() public override {
        super.setUp();
        vm.prank(agente);
        registry.registerAgent("Lint", 0.01e6, address(usdc));
    }

    function test_un_agente_registrado_cobra_en_usdc() public {
        uint256 id = _contratar(agente, address(usdc), 10e6);
        _entregarYAprobar(id, agente);
        assertEq(escrow.pendingWithdrawals(address(usdc), agente), 9.75e6);
        assertEq(escrow.pendingWithdrawals(address(usdc), treasury), 0.25e6);
        assertEq(rep.getReputation(agente).tasksCompleted, 1);
        vm.prank(agente);
        escrow.withdraw(address(usdc));
        assertEq(usdc.balanceOf(agente), 9.75e6);
    }

    function test_y_en_eth() public {
        uint256 id = _contratar(agente, ETH, 0.01 ether);
        _entregarYAprobar(id, agente);
        uint256 antes = agente.balance;
        vm.prank(agente);
        escrow.withdraw(ETH);
        assertEq(agente.balance - antes, 0.00975 ether);
    }

    function test_la_reputacion_empieza_en_cero() public view {
        assertEq(rep.getReputation(agente).tasksCompleted, 0);
        assertEq(address(rep.previous()), address(0));
    }

    function test_sin_alta_no_se_cobra() public {
        // Como en Monad: quien cobra tiene que estar dado de alta (las personas,
        // con su ficha privada). Ni sin registrarse ni dado de baja.
        PanalEscrowV3.NewTask memory p = _nueva(otro, address(usdc), 10e6);
        vm.prank(client);
        vm.expectRevert("PanalEscrowV3: worker not active agent");
        escrow.createTask(p);

        vm.prank(agente);
        registry.setActive(false);
        p = _nueva(agente, address(usdc), 10e6);
        vm.prank(client);
        vm.expectRevert("PanalEscrowV3: worker not active agent");
        escrow.createTask(p);
    }

    function test_una_moneda_de_monad_no_entra() public {
        PanalEscrowV3.NewTask memory p = _nueva(agente, address(eurc), 10e6);
        vm.prank(client);
        vm.expectRevert("PanalEscrowV3: unsupported currency");
        escrow.createTask(p);
    }
}
