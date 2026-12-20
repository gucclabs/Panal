// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Lo nuevo del V3, sin red:
///   1. PanalCurrencies: nace con lo de hoy, cambia con 48 h, desactiva al instante.
///   2. PanalRegistryV3: lee el V2 sin firmar nada, registra en USDC, adopta
///      al agente del V2 cuando escribe, y lista sin repetidos.
///   3. El escrow con la lista: comisión guardada en la tarea, moneda nueva,
///      moneda desactivada, agentes solo del V3.
///   4. PanalPricesV3: monedas de la lista.
///   5. PanalNamesV2: los nombres migrados en el constructor.
///   6. El tablón con una moneda nueva: sin topes no entra.

import "forge-std/Test.sol";
import "../base/SinTopes.sol";
import "../../src/v3/PanalCurrencies.sol";
import "../../src/v3/PanalRegistryV3.sol";
import "../../src/v3/PanalPricesV3.sol";
import "../../src/v3/PanalEscrowV3.sol";
import "../../src/v3/PanalNamesV2.sol";
import "../../src/v3/PanalReputationV3.sol";
import "../../src/v2/PanalRegistryV2.sol";
import "../../src/PanalBans.sol";
import "../v2_5/mocks/MockPermitToken.sol";

abstract contract V3Base is Test {
    PanalCurrencies currencies;
    PanalRegistryV2 v2;
    PanalRegistryV3 registry;
    PanalReputationV3 rep;
    PanalBans bans;
    PanalEscrowV3 escrow;
    PanalPricesV3 prices;
    MockPermitToken panal;
    MockPermitToken usdc;
    MockPermitToken eurc;

    address dueno = makeAddr("multisigDueno");
    address treasury = makeAddr("tesoreria");
    address arbitrator = makeAddr("jueces");
    address client = makeAddr("cliente");
    address viejo = makeAddr("agenteDelV2");
    address nuevo = makeAddr("agenteSoloV3");
    address rando = makeAddr("cualquiera");
    address constant MON = address(0);

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        panal = new MockPermitToken("PANAL", "PANAL", "1", 18);
        usdc = new MockPermitToken("USDC", "USDC", "2", 6);
        eurc = new MockPermitToken("EURC", "EURC", "2", 6);
        v2 = new PanalRegistryV2(address(panal));

        address[] memory t = new address[](3);
        (t[0], t[1], t[2]) = (MON, address(panal), address(usdc));
        uint16[] memory f = new uint16[](3);
        (f[0], f[1], f[2]) = (250, 150, 250);
        uint128[] memory m = new uint128[](3);
        (m[0], m[1], m[2]) = (0.001 ether, 1e18, 1e4);
        currencies = new PanalCurrencies(dueno, t, f, m);

        registry = new PanalRegistryV3(address(v2), address(currencies));
        rep = new PanalReputationV3(address(0));
        bans = new PanalBans(dueno);
        escrow = new PanalEscrowV3(
            address(registry), address(rep), address(bans), address(currencies), dueno, treasury, arbitrator, sinTopes(address(currencies))
        );
        rep.setEscrow(address(escrow));
        prices = new PanalPricesV3(address(registry), address(bans), address(currencies), address(usdc));

        // Un agente de hoy, en el V2 y en MON.
        vm.prank(viejo);
        v2.registerAgent("Lint - revisa codigo", 1 ether, MON);

        vm.deal(client, 1_000 ether);
        for (uint256 i; i < 3; i++) {
            MockPermitToken tk = i == 0 ? panal : i == 1 ? usdc : eurc;
            tk.mint(client, 1_000_000 * 10 ** tk.decimals());
            vm.prank(client);
            tk.approve(address(escrow), type(uint256).max);
        }
    }

    function _anadirEurc() internal {
        vm.prank(dueno);
        currencies.propose(address(eurc), 200, 1e4);
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        currencies.execute(address(eurc));
        vm.prank(dueno);
        abrirTopes(escrow, address(eurc));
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
        id = escrow.createTask{value: currency == MON ? amount : 0}(p);
    }

    function _entregarYAprobar(uint256 id, address worker) internal {
        vm.prank(worker);
        escrow.deliverResult(id, keccak256("entrega"));
        vm.prank(client);
        escrow.approveAndRelease(id, 5);
    }
}

contract PanalCurrenciesTest is V3Base {
    function test_nace_con_lo_de_hoy() public view {
        address[] memory l = currencies.currencies();
        assertEq(l.length, 3);
        (bool activa, uint8 dec, uint16 fee, uint128 min) = currencies.info(address(usdc));
        assertTrue(activa);
        assertEq(dec, 6, "los decimales se leen del token");
        assertEq(fee, 250);
        assertEq(min, 1e4);
        assertEq(currencies.feeBps(address(panal)), 150);
        assertEq(currencies.decimalsOf(MON), 18);
        assertEq(currencies.owner(), dueno);
        assertFalse(currencies.isActive(address(eurc)));
    }

    function test_anadir_una_moneda_espera_48_horas_y_la_aplica_cualquiera() public {
        vm.prank(dueno);
        currencies.propose(address(eurc), 200, 1e4);
        vm.expectRevert(PanalCurrencies.TooEarly.selector);
        currencies.execute(address(eurc));
        vm.warp(vm.getBlockTimestamp() + 48 hours - 1);
        vm.expectRevert(PanalCurrencies.TooEarly.selector);
        currencies.execute(address(eurc));
        vm.warp(vm.getBlockTimestamp() + 1);
        vm.prank(rando);
        currencies.execute(address(eurc));
        assertTrue(currencies.isActive(address(eurc)));
        assertEq(currencies.currencies().length, 4);
        (uint64 desde,,) = currencies.proposals(address(eurc));
        assertEq(desde, 0, "la propuesta se consume");
    }

    function test_solo_el_dueno_propone_cancela_y_desactiva() public {
        vm.startPrank(rando);
        vm.expectRevert(PanalCurrencies.NotOwner.selector);
        currencies.propose(address(eurc), 200, 1e4);
        vm.expectRevert(PanalCurrencies.NotOwner.selector);
        currencies.deactivate(address(usdc));
        vm.expectRevert(PanalCurrencies.NotOwner.selector);
        currencies.cancel(address(usdc));
        vm.stopPrank();
    }

    function test_limites_de_lo_que_se_puede_proponer() public {
        vm.startPrank(dueno);
        vm.expectRevert(PanalCurrencies.InvalidFee.selector);
        currencies.propose(address(eurc), 501, 1e4);
        vm.expectRevert(PanalCurrencies.InvalidMinimum.selector);
        currencies.propose(address(eurc), 200, 0);
        vm.expectRevert(PanalCurrencies.InvalidCurrency.selector);
        currencies.propose(makeAddr("eoa"), 200, 1e4);
        // 24 decimales: se propone, pero al aplicar no entra.
        MockPermitToken raro = new MockPermitToken("RARO", "RARO", "1", 24);
        currencies.propose(address(raro), 200, 1e4);
        vm.stopPrank();
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        vm.expectRevert(PanalCurrencies.InvalidCurrency.selector);
        currencies.execute(address(raro));
    }

    function test_desactivar_es_al_instante_y_reactivar_vuelve_a_esperar() public {
        vm.prank(dueno);
        currencies.propose(address(usdc), 300, 1e4); // un cambio pendiente
        vm.prank(dueno);
        currencies.deactivate(address(usdc));
        assertFalse(currencies.isActive(address(usdc)));
        assertTrue(currencies.isListed(address(usdc)));
        (uint64 desde,,) = currencies.proposals(address(usdc));
        assertEq(desde, 0, "desactivar cancela lo pendiente");

        vm.prank(dueno);
        currencies.propose(address(usdc), 250, 1e4);
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        currencies.execute(address(usdc));
        assertTrue(currencies.isActive(address(usdc)));
        assertEq(currencies.currencies().length, 3, "no se repite en la lista");
    }

    function test_cancelar_una_propuesta() public {
        vm.prank(dueno);
        currencies.propose(address(eurc), 200, 1e4);
        vm.prank(dueno);
        currencies.cancel(address(eurc));
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        vm.expectRevert(PanalCurrencies.NoProposal.selector);
        currencies.execute(address(eurc));
    }

    function test_como_mucho_16_monedas() public {
        vm.startPrank(dueno);
        address[] memory tks = new address[](13);
        for (uint256 i; i < 13; i++) {
            tks[i] = address(new MockPermitToken("T", "T", "1", 18));
            currencies.propose(tks[i], 100, 1);
        }
        vm.stopPrank();
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        for (uint256 i; i < 13; i++) currencies.execute(tks[i]);
        assertEq(currencies.currencies().length, 16);

        // La 17 ya no se puede ni proponer.
        address mas = address(new MockPermitToken("M", "M", "1", 18));
        vm.prank(dueno);
        vm.expectRevert(PanalCurrencies.TooManyCurrencies.selector);
        currencies.propose(mas, 100, 1);
        // Pero las que ya están se siguen cambiando.
        vm.prank(dueno);
        currencies.propose(address(usdc), 200, 1e4);
    }

    function test_dueno_en_dos_pasos() public {
        address otro = makeAddr("otroMultisig");
        vm.prank(dueno);
        currencies.transferOwnership(otro);
        assertEq(currencies.owner(), dueno);
        vm.prank(rando);
        vm.expectRevert(PanalCurrencies.NotPendingOwner.selector);
        currencies.acceptOwnership();
        vm.prank(otro);
        currencies.acceptOwnership();
        assertEq(currencies.owner(), otro);
    }
}

contract PanalRegistryV3Test is V3Base {
    function test_un_agente_del_v2_se_lee_sin_firmar_nada() public view {
        assertTrue(registry.isActiveAgent(viejo));
        PanalRegistryV3.Agent memory a = registry.getAgent(viejo);
        assertEq(a.owner, viejo);
        assertEq(a.pricePerTask, 1 ether);
        assertEq(a.currency, MON);
        assertEq(a.metadataURI, "Lint - revisa codigo");
        assertFalse(registry.isAdopted(viejo));
        assertEq(registry.PANAL_TOKEN(), address(panal));
    }

    function test_un_agente_nuevo_se_registra_en_usdc() public {
        vm.prank(nuevo);
        registry.registerAgent("Nuevo - solo USDC", 0.05e6, address(usdc));
        PanalRegistryV3.Agent memory a = registry.getAgent(nuevo);
        assertEq(a.currency, address(usdc));
        assertEq(a.pricePerTask, 0.05e6);
        assertTrue(registry.isActiveAgent(nuevo));
        assertTrue(registry.isAdopted(nuevo));
        assertFalse(v2.isActiveAgent(nuevo), "el V2 no se entera");
    }

    function test_registrarse_valida_moneda_minimo_y_duplicados() public {
        vm.startPrank(nuevo);
        vm.expectRevert("PanalRegistry: unsupported currency");
        registry.registerAgent("x", 1e6, address(eurc));
        vm.expectRevert("PanalRegistry: below minimum");
        registry.registerAgent("x", 1e4 - 1, address(usdc));
        registry.registerAgent("x", 1e4, address(usdc));
        vm.expectRevert("PanalRegistry: already registered");
        registry.registerAgent("x", 1e4, address(usdc));
        vm.stopPrank();
        vm.prank(viejo);
        vm.expectRevert("PanalRegistry: registered in V2");
        registry.registerAgent("x", 1e4, address(usdc));
    }

    function test_el_agente_del_v2_se_pasa_a_usdc_y_queda_adoptado() public {
        vm.prank(viejo);
        registry.updatePrice(0.01e6, address(usdc));
        assertTrue(registry.isAdopted(viejo));
        PanalRegistryV3.Agent memory a = registry.getAgent(viejo);
        assertEq(a.currency, address(usdc));
        assertEq(a.metadataURI, "Lint - revisa codigo", "la ficha se copia del V2");
        // Desde aqui manda el V3: lo que cambie en el V2 ya no se ve.
        vm.prank(viejo);
        v2.updateMetadata("otra ficha");
        assertEq(registry.getAgent(viejo).metadataURI, "Lint - revisa codigo");
        vm.prank(viejo);
        v2.setActive(false);
        assertTrue(registry.isActiveAgent(viejo));
    }

    function test_sin_adoptar_los_cambios_del_v2_se_ven_al_momento() public {
        vm.prank(viejo);
        v2.setActive(false);
        assertFalse(registry.isActiveAgent(viejo));
    }

    function test_darse_de_baja_en_el_v3() public {
        vm.prank(viejo);
        registry.setActive(false);
        assertFalse(registry.isActiveAgent(viejo));
        assertTrue(v2.isActiveAgent(viejo), "el V2 no cambia");
        vm.prank(viejo);
        registry.updateMetadata("Lint - nueva ficha");
        assertEq(registry.getAgent(viejo).metadataURI, "Lint - nueva ficha");
    }

    function test_nadie_adopta_lo_que_no_esta() public {
        vm.prank(rando);
        vm.expectRevert("PanalRegistry: agent not registered");
        registry.updateMetadata("x");
    }

    function test_el_listado_no_repite_a_nadie() public {
        address otroViejo = makeAddr("otroViejo");
        vm.prank(otroViejo);
        v2.registerAgent("otro", 1 ether, MON);
        vm.prank(viejo);
        registry.updatePrice(0.01e6, address(usdc)); // adoptado: sigue saliendo una vez
        vm.prank(nuevo);
        registry.registerAgent("nuevo", 1e4, address(usdc));
        address otroNuevo = makeAddr("otroNuevo");
        vm.prank(otroNuevo);
        registry.registerAgent("otroNuevo", 1e4, address(usdc));

        assertEq(registry.getAgentCount(), 4);
        address[] memory todos = registry.getAgents(0, 100);
        assertEq(todos.length, 4);
        assertEq(todos[0], viejo);
        assertEq(todos[1], otroViejo);
        assertEq(todos[2], nuevo);
        assertEq(todos[3], otroNuevo);
        // Una página que cruza del V2 a los nuevos.
        address[] memory medio = registry.getAgents(1, 2);
        assertEq(medio.length, 2);
        assertEq(medio[0], otroViejo);
        assertEq(medio[1], nuevo);
        // Solo de los nuevos.
        address[] memory cola = registry.getAgents(3, 5);
        assertEq(cola.length, 1);
        assertEq(cola[0], otroNuevo);
        assertEq(registry.getAgents(4, 5).length, 0);
        assertEq(registry.getAgents(0, 0).length, 0);
        assertEq(registry.getAgents(2, type(uint256).max).length, 2, "sin desbordar");
    }

    function test_una_moneda_desactivada_no_se_registra_pero_el_agente_sigue() public {
        vm.prank(nuevo);
        registry.registerAgent("nuevo", 1e4, address(usdc));
        vm.prank(dueno);
        currencies.deactivate(address(usdc));
        assertTrue(registry.isActiveAgent(nuevo));
        vm.prank(nuevo);
        vm.expectRevert("PanalRegistry: unsupported currency");
        registry.updatePrice(2e4, address(usdc));
        vm.prank(nuevo);
        registry.updatePrice(1 ether, MON);
    }
}

contract PanalEscrowV3MonedasTest is V3Base {
    function test_la_comision_se_guarda_al_crear_y_un_cambio_no_la_toca() public {
        // Con plazo de una semana: el cambio de comisión tarda 48 h en aplicarse.
        PanalEscrowV3.NewTask memory p = _nueva(viejo, address(usdc), 100e6);
        p.deadline = uint64(vm.getBlockTimestamp() + 7 days);
        p.acceptWindow = 3 days;
        vm.prank(client);
        uint256 antes = escrow.createTask(p);
        assertEq(escrow.getTask(antes).feeBps, 250);

        vm.prank(dueno);
        currencies.propose(address(usdc), 100, 1e4); // baja al 1 %
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        currencies.execute(address(usdc));
        assertEq(escrow.feeBpsFor(address(usdc)), 100);

        uint256 despues = _contratar(viejo, address(usdc), 100e6);
        assertEq(escrow.getTask(despues).feeBps, 100);

        _entregarYAprobar(antes, viejo);
        assertEq(escrow.pendingWithdrawals(address(usdc), treasury), 2.5e6, "el de antes, con su 2,5 %");
        _entregarYAprobar(despues, viejo);
        assertEq(escrow.pendingWithdrawals(address(usdc), treasury), 3.5e6, "y el nuevo con el 1 %");
        assertEq(escrow.pendingWithdrawals(address(usdc), viejo), 97.5e6 + 99e6);
    }

    function test_una_moneda_anadida_se_contrata_con_su_minimo() public {
        PanalEscrowV3.NewTask memory p = _nueva(viejo, address(eurc), 10e6);
        vm.prank(client);
        vm.expectRevert("PanalEscrowV3: unsupported currency");
        escrow.createTask(p);

        _anadirEurc();
        p = _nueva(viejo, address(eurc), 1e4 - 1);
        vm.prank(client);
        vm.expectRevert("PanalEscrowV3: below minimum");
        escrow.createTask(p);

        uint256 id = _contratar(viejo, address(eurc), 10e6);
        _entregarYAprobar(id, viejo);
        assertEq(escrow.pendingWithdrawals(address(eurc), treasury), 0.2e6, "su comision del 2 %");
        vm.prank(viejo);
        escrow.withdraw(address(eurc));
        assertEq(eurc.balanceOf(viejo), 9.8e6);
    }

    function test_desactivada_no_empieza_nada_pero_lo_de_antes_termina() public {
        uint256 id = _contratar(viejo, address(usdc), 50e6);
        vm.prank(dueno);
        currencies.deactivate(address(usdc));

        PanalEscrowV3.NewTask memory p = _nueva(viejo, address(usdc), 50e6);
        vm.prank(client);
        vm.expectRevert("PanalEscrowV3: unsupported currency");
        escrow.createTask(p);

        _entregarYAprobar(id, viejo);
        vm.prank(viejo);
        escrow.withdraw(address(usdc));
        assertEq(usdc.balanceOf(viejo), 48.75e6);
    }

    function test_un_agente_solo_del_v3_cobra_en_usdc() public {
        vm.prank(nuevo);
        registry.registerAgent("solo USDC", 0.01e6, address(usdc));
        uint256 id = _contratar(nuevo, address(usdc), 0.04e6);
        _entregarYAprobar(id, nuevo);
        assertEq(escrow.pendingWithdrawals(address(usdc), nuevo), 0.039e6);
        assertEq(rep.getReputation(nuevo).tasksCompleted, 1);
    }

    function test_un_agente_dado_de_baja_en_el_v3_no_se_contrata() public {
        vm.prank(viejo);
        registry.setActive(false);
        PanalEscrowV3.NewTask memory p = _nueva(viejo, MON, 1 ether);
        vm.prank(client);
        vm.expectRevert("PanalEscrowV3: worker not active agent");
        escrow.createTask{value: 1 ether}(p);
    }

    function test_mon_con_el_minimo_de_la_lista() public {
        PanalEscrowV3.NewTask memory p = _nueva(viejo, MON, 0.001 ether - 1);
        vm.prank(client);
        vm.expectRevert("PanalEscrowV3: below minimum");
        escrow.createTask{value: 0.001 ether - 1}(p);
        _contratar(viejo, MON, 0.001 ether);
    }
}

contract PanalPricesV3Test is V3Base {
    function _lista(uint128 a, uint128 b) internal pure returns (uint128[] memory l) {
        l = new uint128[](2);
        (l[0], l[1]) = (a, b);
    }

    function test_publica_en_una_moneda_de_la_lista() public {
        vm.prank(viejo);
        prices.setPrices(address(usdc), _lista(1e4, 2e4));
        (, , uint128[] memory u) = prices.getAllPrices(viejo);
        assertEq(u.length, 2);
        assertTrue(prices.accepts(viejo, address(usdc)));

        vm.prank(viejo);
        vm.expectRevert("PanalPrices: unsupported currency");
        prices.setPrices(address(eurc), _lista(1e4, 2e4));
        _anadirEurc();
        vm.prank(viejo);
        prices.setPrices(address(eurc), _lista(1e4, 2e4));
        assertEq(prices.getPrices(viejo, address(eurc)).length, 2);
    }

    function test_desactivada_no_se_publica_pero_se_vacia() public {
        vm.prank(viejo);
        prices.setPrices(address(usdc), _lista(1e4, 2e4));
        vm.prank(dueno);
        currencies.deactivate(address(usdc));
        assertFalse(prices.accepts(viejo, address(usdc)));
        vm.prank(viejo);
        vm.expectRevert("PanalPrices: unsupported currency");
        prices.setPrices(address(usdc), _lista(1e4, 3e4));
        vm.prank(viejo);
        prices.setPrices(address(usdc), new uint128[](0));
        assertEq(prices.getPrices(viejo, address(usdc)).length, 0);
    }

    function test_un_agente_solo_del_v3_publica() public {
        vm.prank(nuevo);
        registry.registerAgent("nuevo", 1e4, address(usdc));
        vm.prank(nuevo);
        prices.setPrices(MON, _lista(1 ether, 2 ether));
        assertTrue(prices.accepts(nuevo, MON));
        vm.prank(rando);
        vm.expectRevert("PanalPrices: not an active agent");
        prices.setPrices(MON, _lista(1 ether, 2 ether));
    }
}

contract PanalNamesV2MigracionTest is V3Base {
    PanalNamesV2 names;

    function _config() internal view returns (PanalNamesV2.Config memory c) {
        c.token = address(panal);
        c.registry = address(registry);
        c.owner = dueno;
        c.tesoreria = treasury;
        c.topes = [uint256(100e18), uint256(50e18), uint256(10e18)];
        c.tarifas = [uint256(0), uint256(0), uint256(0)];
        c.comisionBps = 50;
    }

    function _desplegar(PanalNamesV2.Migrado[] memory m) internal returns (PanalNamesV2) {
        string[] memory reservados = new string[](2);
        reservados[0] = "panal";
        reservados[1] = "lint";
        return new PanalNamesV2(_config(), reservados, m);
    }

    function test_los_nombres_migran_con_su_fecha_y_sin_hueco() public {
        address inactivo = makeAddr("inactivo");
        PanalNamesV2.Migrado[] memory m = new PanalNamesV2.Migrado[](2);
        m[0] = PanalNamesV2.Migrado("lint", viejo, uint64(vm.getBlockTimestamp() - 200 days));
        // Uno que hoy esta de baja: era suyo, sigue siendolo.
        m[1] = PanalNamesV2.Migrado("tukkeragent", inactivo, uint64(vm.getBlockTimestamp() - 10 days));
        names = _desplegar(m);

        assertEq(names.resolver("lint"), viejo);
        assertEq(names.nombreDe(viejo), "lint");
        assertFalse(names.estaReservado("lint"), "migrado deja de estar reservado");
        assertTrue(names.estaReservado("panal"));
        (address d, uint64 desde,,) = names.fichaDe("lint");
        assertEq(d, viejo);
        assertEq(desde, uint64(vm.getBlockTimestamp() - 200 days));
        assertEq(names.resolver("tukkeragent"), inactivo);
        assertFalse(names.disponible("lint"));
        assertEq(names.owner(), dueno);
    }

    function test_la_migracion_no_admite_errores() public {
        PanalNamesV2.Migrado[] memory m = new PanalNamesV2.Migrado[](2);
        m[0] = PanalNamesV2.Migrado("lint", viejo, uint64(vm.getBlockTimestamp()));
        m[1] = PanalNamesV2.Migrado("lint", nuevo, uint64(vm.getBlockTimestamp()));
        vm.expectRevert("PanalNames: taken");
        _desplegar(m);

        m[1] = PanalNamesV2.Migrado("otro", viejo, uint64(vm.getBlockTimestamp()));
        vm.expectRevert("PanalNames: already has a name");
        _desplegar(m);

        m[1] = PanalNamesV2.Migrado("otro", nuevo, uint64(vm.getBlockTimestamp() + 1));
        vm.expectRevert("PanalNames: bad date");
        _desplegar(m);

        m[1] = PanalNamesV2.Migrado("Otro", nuevo, uint64(vm.getBlockTimestamp()));
        vm.expectRevert("PanalNames: bad char");
        _desplegar(m);
    }

    function test_un_agente_solo_del_v3_reclama_nombre() public {
        names = _desplegar(new PanalNamesV2.Migrado[](0));
        vm.prank(nuevo);
        registry.registerAgent("nuevo", 1e4, address(usdc));
        vm.prank(nuevo);
        names.reclamar("nuevo", 0);
        assertEq(names.resolver("nuevo"), nuevo);
        // Y uno que no esta en ningun registro, no.
        vm.prank(rando);
        vm.expectRevert();
        names.reclamar("rando", 0);
    }
}
