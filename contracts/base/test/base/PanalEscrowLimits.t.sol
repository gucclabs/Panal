// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Los topes del escrow en Base, hasta la auditoría externa:
///   - por encargo: 2.000 USDC (y lo equivalente en ETH);
///   - en total, por moneda: 10.000 USDC bloqueados a la vez en encargos sin cerrar.
/// Cerrado por defecto: una moneda sin topes no se contrata. Cada cierre
/// devuelve su hueco. Y el ataque de llenarlo, con lo que cuesta.
///
/// La hora se lee con `vm.getBlockTimestamp()`: compilado por IR, `block.timestamp`
/// en el código de la prueba puede quedarse con la de antes de un `vm.warp`.

import "forge-std/Test.sol";
import "../../src/v3/PanalCurrencies.sol";
import "../../src/v3/PanalEscrowV3.sol";
import "../../src/v3/PanalReputationV3.sol";
import "../../src/PanalBans.sol";
import "../../src/base/PanalAgentRegistry.sol";
import "../v2_5/mocks/MockPermitToken.sol";
import "../v2/mocks/MockFeeOnTransferERC20.sol";

contract PanalEscrowLimitsTest is Test {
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
    address atacante = makeAddr("atacante");
    address cuentaDelAtacante = makeAddr("agenteDelAtacante");
    address constant ETH = address(0);

    uint128 constant USDC_POR_ENCARGO = 2_000e6;
    uint128 constant USDC_TOTAL = 10_000e6;
    uint128 constant ETH_POR_ENCARGO = 1.35 ether;
    uint128 constant ETH_TOTAL = 6.8 ether;

    function setUp() public {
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
        PanalEscrowV3.TokenLimits[] memory l = new PanalEscrowV3.TokenLimits[](2);
        l[0] = PanalEscrowV3.TokenLimits(address(usdc), USDC_POR_ENCARGO, USDC_TOTAL);
        l[1] = PanalEscrowV3.TokenLimits(ETH, ETH_POR_ENCARGO, ETH_TOTAL);
        escrow = new PanalEscrowV3(
            address(registry), address(rep), address(bans), address(currencies), dueno, treasury, arbitrator, l
        );
        rep.setEscrow(address(escrow));

        for (uint256 i; i < 2; i++) {
            address a = i == 0 ? agente : cuentaDelAtacante;
            vm.prank(a);
            registry.registerAgent("x", 1e4, address(usdc));
        }
        for (uint256 i; i < 2; i++) {
            address c = i == 0 ? client : atacante;
            vm.deal(c, 100 ether);
            usdc.mint(c, 1_000_000e6);
            eurc.mint(c, 1_000_000e6);
            vm.startPrank(c);
            usdc.approve(address(escrow), type(uint256).max);
            eurc.approve(address(escrow), type(uint256).max);
            vm.stopPrank();
        }
    }

    function _nueva(address worker, address currency, uint256 amount) internal view returns (PanalEscrowV3.NewTask memory p) {
        p.worker = worker;
        p.taskHash = keccak256("encargo");
        p.deadline = uint64(vm.getBlockTimestamp() + 2 days);
        p.acceptWindow = 1 hours;
        p.reviewWindow = 24 hours;
        p.currency = currency;
        p.amount = amount;
    }

    function _contratar(address quien, address worker, address currency, uint256 amount) internal returns (uint256 id) {
        PanalEscrowV3.NewTask memory p = _nueva(worker, currency, amount);
        vm.prank(quien);
        id = escrow.createTask{value: currency == ETH ? amount : 0}(p);
    }

    function _falla(address quien, address currency, uint256 amount, string memory motivo) internal {
        PanalEscrowV3.NewTask memory p = _nueva(agente, currency, amount);
        vm.prank(quien);
        vm.expectRevert(bytes(motivo));
        escrow.createTask{value: currency == ETH ? amount : 0}(p);
    }

    function _entregar(uint256 id, address worker) internal {
        vm.prank(worker);
        escrow.deliverResult(id, keccak256("entrega"));
    }

    // ─────────────────────────────────────────────── cómo nace

    function test_nace_con_los_topes_de_base() public view {
        (uint128 porEncargo, uint128 total) = escrow.limits(address(usdc));
        assertEq(porEncargo, USDC_POR_ENCARGO);
        assertEq(total, USDC_TOTAL);
        (porEncargo, total) = escrow.limits(ETH);
        assertEq(porEncargo, ETH_POR_ENCARGO);
        assertEq(total, ETH_TOTAL);
        assertEq(escrow.held(address(usdc)), 0);
    }

    function test_un_tope_por_encargo_mayor_que_el_total_no_se_despliega() public {
        PanalEscrowV3.TokenLimits[] memory l = new PanalEscrowV3.TokenLimits[](1);
        l[0] = PanalEscrowV3.TokenLimits(address(usdc), 2, 1);
        PanalReputationV3 r = new PanalReputationV3(address(0));
        vm.expectRevert("PanalEscrowV3: task limit over total");
        new PanalEscrowV3(address(registry), address(r), address(bans), address(currencies), dueno, treasury, arbitrator, l);
    }

    // ─────────────────────────────────────────────── por encargo

    function test_justo_en_el_tope_entra_y_un_centimo_mas_no() public {
        _contratar(client, agente, address(usdc), USDC_POR_ENCARGO);
        _falla(client, address(usdc), uint256(USDC_POR_ENCARGO) + 1, "PanalEscrowV3: over task limit");
        _contratar(client, agente, ETH, ETH_POR_ENCARGO);
        _falla(client, ETH, uint256(ETH_POR_ENCARGO) + 1, "PanalEscrowV3: over task limit");
    }

    // ─────────────────────────────────────────────── en total

    function test_el_total_se_llena_y_no_entra_ni_un_centimo_mas() public {
        for (uint256 i; i < 5; i++) _contratar(client, agente, address(usdc), USDC_POR_ENCARGO);
        assertEq(escrow.held(address(usdc)), USDC_TOTAL);
        _falla(client, address(usdc), 1e4, "PanalEscrowV3: over total limit");
        // Cada moneda tiene su total: el ETH sigue abierto.
        _contratar(client, agente, ETH, 1 ether);
    }

    function test_cada_cierre_devuelve_su_hueco() public {
        uint256 a = 1_000e6;
        uint256[8] memory ids;
        for (uint256 i; i < 8; i++) ids[i] = _contratar(client, agente, address(usdc), a);
        assertEq(escrow.held(address(usdc)), 8 * a);

        // aprobado
        _entregar(ids[0], agente);
        vm.prank(client);
        escrow.approveAndRelease(ids[0], 5);
        assertEq(escrow.held(address(usdc)), 7 * a, "aprobado");
        // (este lo acepta ya, dentro de su hora, para que venza aceptado y sin entrega)
        vm.prank(agente);
        escrow.acceptTask(ids[6]);
        // rechazado por quien trabaja
        vm.prank(agente);
        escrow.rejectTask(ids[1]);
        assertEq(escrow.held(address(usdc)), 6 * a, "rechazado");
        // reparto de mutuo acuerdo
        _entregar(ids[2], agente);
        vm.prank(client);
        escrow.openDispute(ids[2], keccak256("no me sirve"));
        vm.prank(client);
        escrow.proposeSettlement(ids[2], 5_000);
        vm.prank(agente);
        escrow.acceptSettlement(ids[2], 5_000);
        assertEq(escrow.held(address(usdc)), 5 * a, "acuerdo");
        // resuelto por los jueces
        _entregar(ids[3], agente);
        vm.prank(client);
        escrow.openDispute(ids[3], keccak256("no me sirve"));
        vm.prank(arbitrator);
        escrow.resolveDispute(ids[3], 0, 1, keccak256("decision"));
        assertEq(escrow.held(address(usdc)), 4 * a, "jueces");
        // liberado por tiempo
        _entregar(ids[4], agente);
        // cancelado cuando ya no podía aceptar
        vm.warp(vm.getBlockTimestamp() + 2 hours);
        vm.prank(client);
        escrow.cancelTask(ids[5]);
        assertEq(escrow.held(address(usdc)), 3 * a, "cancelado");
        vm.warp(vm.getBlockTimestamp() + 25 hours);
        uint256[] memory r = new uint256[](1);
        r[0] = ids[4];
        escrow.release(r);
        assertEq(escrow.held(address(usdc)), 2 * a, "por tiempo");
        // vencidos sin entrega (uno aceptado y otro sin aceptar)
        vm.warp(vm.getBlockTimestamp() + 2 days);
        uint256[] memory v = new uint256[](2);
        (v[0], v[1]) = (ids[6], ids[7]);
        assertEq(escrow.refundExpired(v), 2);
        assertEq(escrow.held(address(usdc)), 0, "vencidos");
    }

    function test_disputa_sin_decision_a_los_14_dias_tambien_libera() public {
        uint256 id = _contratar(client, agente, address(usdc), 1_000e6);
        _entregar(id, agente);
        vm.prank(client);
        escrow.openDispute(id, keccak256("x"));
        vm.warp(vm.getBlockTimestamp() + 14 days + 1);
        escrow.resolveExpiredDispute(id);
        assertEq(escrow.held(address(usdc)), 0);
    }

    function test_lo_bloqueado_cuadra_con_el_saldo() public {
        for (uint256 i; i < 3; i++) _contratar(client, agente, address(usdc), 700e6);
        uint256 id = _contratar(client, agente, address(usdc), 300e6);
        _entregar(id, agente);
        vm.prank(client);
        escrow.approveAndRelease(id, 4);
        // Saldo = lo bloqueado en encargos + lo acreditado sin retirar.
        uint256 acreditado = escrow.pendingWithdrawals(address(usdc), agente) + escrow.pendingWithdrawals(address(usdc), treasury);
        assertEq(usdc.balanceOf(address(escrow)), escrow.held(address(usdc)) + acreditado);
        assertEq(escrow.held(address(usdc)), 2_100e6);
    }

    // ─────────────────────────────────────────────── el dueño

    function test_solo_el_dueno_cambia_los_topes() public {
        vm.prank(atacante);
        vm.expectRevert("PanalEscrowV3: not owner");
        escrow.setLimits(address(usdc), type(uint128).max, type(uint128).max);

        vm.expectEmit(true, false, false, true, address(escrow));
        emit PanalEscrowV3.LimitsUpdated(address(usdc), 3_000e6, 20_000e6);
        vm.prank(dueno);
        escrow.setLimits(address(usdc), 3_000e6, 20_000e6);
        _contratar(client, agente, address(usdc), 3_000e6);

        vm.prank(dueno);
        vm.expectRevert("PanalEscrowV3: task limit over total");
        escrow.setLimits(address(usdc), 2, 1);
    }

    function test_bajar_el_tope_no_toca_lo_ya_creado() public {
        uint256 id = _contratar(client, agente, address(usdc), 2_000e6);
        vm.prank(dueno);
        escrow.setLimits(address(usdc), 500e6, 1_000e6);
        _falla(client, address(usdc), 600e6, "PanalEscrowV3: over task limit");
        _falla(client, address(usdc), 500e6, "PanalEscrowV3: over total limit");
        // Lo creado antes termina igual y devuelve su hueco.
        _entregar(id, agente);
        vm.prank(client);
        escrow.approveAndRelease(id, 5);
        assertEq(escrow.held(address(usdc)), 0);
        _contratar(client, agente, address(usdc), 500e6);
    }

    function test_cerrar_una_moneda_con_topes_a_cero() public {
        uint256 id = _contratar(client, agente, address(usdc), 100e6);
        vm.prank(dueno);
        escrow.setLimits(address(usdc), 0, 0);
        _falla(client, address(usdc), 1e4, "PanalEscrowV3: over task limit");
        vm.prank(agente);
        escrow.rejectTask(id);
        vm.prank(client);
        escrow.withdraw(address(usdc));
    }

    function test_una_moneda_nueva_sin_topes_no_se_contrata() public {
        vm.prank(dueno);
        currencies.propose(address(eurc), 250, 1e4);
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        currencies.execute(address(eurc));
        // Activa en la lista, pero sin topes en el escrow: cerrada.
        _falla(client, address(eurc), 10e6, "PanalEscrowV3: over task limit");
        vm.prank(dueno);
        escrow.setLimits(address(eurc), 2_000e6, 10_000e6);
        _contratar(client, agente, address(eurc), 10e6);
    }

    // ─────────────────────────────────────────────── tokens raros

    function test_un_token_que_cobra_al_moverse_cuenta_lo_que_llega() public {
        MockFeeOnTransferERC20 fee = new MockFeeOnTransferERC20();
        vm.prank(dueno);
        currencies.propose(address(fee), 250, 1e18);
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        currencies.execute(address(fee));
        vm.prank(dueno);
        escrow.setLimits(address(fee), 100e18, 100e18);
        fee.mint(client, 1_000e18);
        vm.prank(client);
        fee.approve(address(escrow), type(uint256).max);
        // Manda 100 y llegan 95: cuenta 95, y otro de 5 cabe justo.
        uint256 id = _contratar(client, agente, address(fee), 100e18);
        assertEq(escrow.held(address(fee)), 95e18);
        _contratar(client, agente, address(fee), 5.2e18); // llegan 4,94
        vm.prank(agente);
        escrow.rejectTask(id);
        assertEq(escrow.held(address(fee)), 4.94e18);
    }

    // ─────────────────────────────────────────────── el ataque de llenarlo

    /// Quien tenga 10.000 USDC puede llenar el total con encargos a una cuenta
    /// suya y dejar a los demás sin poder contratar. No pierde nada: su cuenta
    /// rechaza y recupera todo. Lo que cuesta es tener el dinero parado. La
    /// defensa es que el multisig sube el tope (o deja de contratar en esa moneda).
    function test_ataque_llenar_el_total_y_lo_que_cuesta() public {
        uint256 antes = usdc.balanceOf(atacante);
        uint256[] memory suyos = new uint256[](5);
        for (uint256 i; i < 5; i++) suyos[i] = _contratar(atacante, cuentaDelAtacante, address(usdc), USDC_POR_ENCARGO);
        _falla(client, address(usdc), 10e6, "PanalEscrowV3: over total limit");

        vm.prank(dueno);
        escrow.setLimits(address(usdc), USDC_POR_ENCARGO, 20_000e6);
        _contratar(client, agente, address(usdc), 10e6);

        // Lo recupera todo: el ataque solo le costó tener el dinero parado (y el gas).
        for (uint256 i; i < 5; i++) {
            vm.prank(cuentaDelAtacante);
            escrow.rejectTask(suyos[i]);
        }
        vm.prank(atacante);
        escrow.withdraw(address(usdc));
        assertEq(usdc.balanceOf(atacante), antes);
        assertEq(escrow.held(address(usdc)), 10e6);
    }

    /// Partirlo en muchos encargos pequeños no ayuda: cuenta lo bloqueado, no los encargos.
    function test_muchos_pequenos_cuentan_igual() public {
        for (uint256 i; i < 100; i++) _contratar(atacante, cuentaDelAtacante, address(usdc), 100e6);
        assertEq(escrow.held(address(usdc)), USDC_TOTAL);
        _falla(client, address(usdc), 1e4, "PanalEscrowV3: over total limit");
    }

    // ─────────────────────────────────────────────── volumen

    /// 500 encargos de 20 USDC llenan el total justo; se cierran todos y se
    /// vuelve a llenar. La cuenta cuadra y el gas de contratar no crece con el
    /// número de encargos (no hay listas que recorrer).
    function test_volumen_llenar_vaciar_y_volver_a_llenar() public {
        uint256[] memory ids = new uint256[](500);
        uint256 gasPrimero;
        uint256 gasUltimo;
        for (uint256 i; i < 500; i++) {
            uint256 g = gasleft();
            ids[i] = _contratar(client, agente, address(usdc), 20e6);
            g -= gasleft();
            if (i == 0) gasPrimero = g;
            if (i == 499) gasUltimo = g;
        }
        assertEq(escrow.held(address(usdc)), USDC_TOTAL);
        _falla(client, address(usdc), 1e4, "PanalEscrowV3: over total limit");
        // El primero escribe huecos nuevos; a partir de ahí, igual.
        assertLe(gasUltimo, gasPrimero + 5_000, "contratar no se encarece");

        vm.warp(vm.getBlockTimestamp() + 3 days);
        assertEq(escrow.refundExpired(ids), 500);
        assertEq(escrow.held(address(usdc)), 0);
        for (uint256 i; i < 500; i++) _contratar(client, agente, address(usdc), 20e6);
        assertEq(escrow.held(address(usdc)), USDC_TOTAL);
        assertEq(usdc.balanceOf(address(escrow)), USDC_TOTAL + escrow.pendingWithdrawals(address(usdc), client));
    }

    // ─────────────────────────────────────────────── al azar

    /// Encargos y cierres al azar: lo bloqueado es siempre la suma de lo que
    /// sigue abierto, nunca pasa del total y nada revienta por desbordarse.
    function testFuzz_lo_bloqueado_siempre_cuadra(uint256 semilla) public {
        uint256[] memory ids = new uint256[](40);
        uint256[] memory importes = new uint256[](40);
        bool[] memory cerrado = new bool[](40);
        uint256 n;
        for (uint256 paso; paso < 60; paso++) {
            semilla = uint256(keccak256(abi.encode(semilla, paso)));
            if (n < 40 && (n == 0 || semilla % 3 != 0)) {
                uint256 a = bound(semilla >> 8, 1e4, USDC_POR_ENCARGO);
                if (escrow.held(address(usdc)) + a > USDC_TOTAL) {
                    _falla(client, address(usdc), a, "PanalEscrowV3: over total limit");
                    continue;
                }
                ids[n] = _contratar(client, agente, address(usdc), a);
                importes[n] = a;
                n++;
            } else {
                uint256 k = (semilla >> 16) % n;
                if (cerrado[k]) continue;
                vm.prank(agente);
                escrow.rejectTask(ids[k]);
                cerrado[k] = true;
            }
            uint256 abierto;
            for (uint256 i; i < n; i++) if (!cerrado[i]) abierto += importes[i];
            assertEq(escrow.held(address(usdc)), abierto);
            assertLe(escrow.held(address(usdc)), USDC_TOTAL);
        }
    }
}
