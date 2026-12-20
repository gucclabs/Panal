// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Los nombres en Base: gratis, cobrando en USDC, con los de Monad ya dados a
/// sus dueños en el constructor. Y los ataques: adelantarse a un nombre de
/// Monad, subir el precio en el mempool, subir la tarifa, homoglifos, un USDC
/// que se niega a pagar al vendedor, acaparar, y el dueño intentando quitarle
/// a alguien su nombre.

import "./PanalAgentRegistry.t.sol";
import "../../src/v3/PanalNamesV2.sol";

contract PanalNamesBaseTest is BaseSetup {
    PanalNamesV2 names;

    address deMonad = makeAddr("dueno de lint en Monad");
    address deMonad2 = makeAddr("dueno de traza en Monad");
    address comprador = makeAddr("comprador");
    address atacante = makeAddr("atacante");
    uint64 desdeLint;

    uint256 constant TOPE_CORTO = 50e6;
    uint256 constant TOPE_MEDIO = 30e6;
    uint256 constant TOPE_LARGO = 10e6;

    function setUp() public override {
        super.setUp();
        desdeLint = uint64(vm.getBlockTimestamp() - 400 days);
        PanalNamesV2.Migrado[] memory m = new PanalNamesV2.Migrado[](2);
        m[0] = PanalNamesV2.Migrado("lint", deMonad, desdeLint);
        m[1] = PanalNamesV2.Migrado("traza", deMonad2, uint64(vm.getBlockTimestamp() - 30 days));
        names = new PanalNamesV2(_config(), _reservados(), m);

        for (uint256 i; i < 4; i++) {
            address a = [agente, comprador, atacante, deMonad][i];
            vm.prank(a);
            registry.registerAgent("ficha", 1e6, address(usdc));
            usdc.mint(a, 10_000e6);
            vm.prank(a);
            usdc.approve(address(names), type(uint256).max);
        }
    }

    function _config() internal view returns (PanalNamesV2.Config memory c) {
        c.token = address(usdc);
        c.registry = address(registry);
        c.owner = dueno;
        c.tesoreria = treasury;
        c.topes = [TOPE_CORTO, TOPE_MEDIO, TOPE_LARGO];
        c.tarifas = [uint256(0), uint256(0), uint256(0)];
        c.comisionBps = 50;
    }

    function _reservados() internal pure returns (string[] memory r) {
        r = new string[](3);
        (r[0], r[1], r[2]) = ("panal", "soporte", "bangzhu");
    }

    // ─────────────────────────────────────────────── cómo sale

    function test_sale_gratis_y_cobra_en_usdc() public {
        assertEq(address(names.TOKEN()), address(usdc));
        assertEq(names.tarifaDe("abc"), 0);
        assertEq(names.tarifaDe("abcd"), 0);
        assertEq(names.tarifaDe("abcde"), 0);
        assertEq(names.TOPE_CORTO(), TOPE_CORTO);
        uint256 antes = usdc.balanceOf(agente);
        vm.prank(agente);
        names.reclamar("mi-agente", 0);
        assertEq(names.resolver("mi-agente"), agente);
        assertEq(usdc.balanceOf(agente), antes, "reclamar no cobra nada");
    }

    function test_los_de_monad_ya_son_de_sus_duenos() public {
        assertEq(names.resolver("lint"), deMonad);
        assertEq(names.nombreDe(deMonad), "lint");
        (, uint64 desde,,) = names.fichaDe("lint");
        assertEq(desde, desdeLint, "con la fecha de Monad");
        // Aunque su dueño aún no se haya dado de alta en Base.
        assertEq(names.resolver("traza"), deMonad2);
        assertFalse(registry.isActiveAgent(deMonad2));
        // Nadie se adelanta: ni reclamarlo ni que el dueño de Base lo reserve.
        vm.prank(atacante);
        vm.expectRevert("PanalNames: taken");
        names.reclamar("lint", 0);
        string[] memory r = new string[](1);
        r[0] = "lint";
        vm.prank(dueno);
        vm.expectRevert("PanalNames: taken");
        names.reservar(r, true);
    }

    function test_los_reservados_no_se_reclaman() public {
        vm.prank(atacante);
        vm.expectRevert("PanalNames: reserved");
        names.reclamar("panal", 0);
        assertTrue(names.estaReservado("bangzhu"));
    }

    function test_reclamar_pide_alta_en_base() public {
        vm.prank(rando);
        vm.expectRevert("PanalNames: not an active agent");
        names.reclamar("cualquiera", 0);
    }

    // ─────────────────────────────────────────────── vender en USDC

    function test_venta_en_usdc_con_su_comision() public {
        // "lint" lleva más de un año desde Monad: se puede vender ya.
        vm.prank(deMonad);
        names.ponerEnVenta(100e6);
        uint256 v0 = usdc.balanceOf(deMonad);
        vm.prank(comprador);
        names.comprar("lint", 100e6);
        assertEq(names.resolver("lint"), comprador);
        assertEq(usdc.balanceOf(treasury), 0.5e6, "0,5 % a la tesoreria");
        assertEq(usdc.balanceOf(deMonad) - v0, 99.5e6);
        assertEq(names.nombreDe(deMonad), "");
        // El candado vuelve a empezar para quien compra.
        vm.prank(comprador);
        vm.expectRevert("PanalNames: locked");
        names.ponerEnVenta(200e6);
    }

    function test_el_ano_cuenta_desde_monad() public {
        // "traza" lleva 30 días en Monad: le faltan 335.
        vm.prank(deMonad2);
        vm.expectRevert("PanalNames: locked");
        names.ponerEnVenta(10e6);
        vm.warp(vm.getBlockTimestamp() + 335 days);
        vm.prank(deMonad2);
        names.ponerEnVenta(10e6);
    }

    function test_ataque_subir_el_precio_en_el_mempool() public {
        vm.prank(deMonad);
        names.ponerEnVenta(100e6);
        // El comprador ve 100; el vendedor lo sube a 9.000 antes de que entre.
        vm.prank(deMonad);
        names.ponerEnVenta(9_000e6);
        uint256 antes = usdc.balanceOf(comprador);
        vm.prank(comprador);
        vm.expectRevert("PanalNames: price above max");
        names.comprar("lint", 100e6);
        assertEq(usdc.balanceOf(comprador), antes);
    }

    function test_ataque_subir_la_tarifa_antes_de_reclamar() public {
        vm.prank(dueno);
        names.fijarTarifas(TOPE_CORTO, TOPE_MEDIO, TOPE_LARGO);
        vm.prank(agente);
        vm.expectRevert("PanalNames: fee above max");
        names.reclamar("abc", 0);
        // Con la tarifa aceptada, se cobra justo eso y va a la tesorería.
        vm.prank(agente);
        names.reclamar("abc", TOPE_CORTO);
        assertEq(usdc.balanceOf(treasury), TOPE_CORTO);
    }

    function test_las_tarifas_y_la_comision_no_pasan_del_tope() public {
        vm.startPrank(dueno);
        vm.expectRevert("PanalNames: over cap");
        names.fijarTarifas(TOPE_CORTO + 1, 0, 0);
        vm.expectRevert("PanalNames: over cap");
        names.fijarComision(201);
        vm.stopPrank();
    }

    function test_reclamar_firmando_el_permiso_de_usdc() public {
        (address firmante, uint256 clave) = makeAddrAndKey("agente con permiso");
        vm.prank(firmante);
        registry.registerAgent("ficha", 1e6, address(usdc));
        usdc.mint(firmante, 100e6);
        vm.prank(dueno);
        names.fijarTarifas(0, 0, 5e6);

        uint256 plazo = vm.getBlockTimestamp() + 1 hours;
        bytes32 h = keccak256(
            abi.encode(usdc.PERMIT_TYPEHASH(), firmante, address(names), uint256(5e6), usdc.nonces(firmante), plazo)
        );
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(clave, keccak256(abi.encodePacked("\x19\x01", usdc.DOMAIN_SEPARATOR(), h)));
        vm.prank(firmante);
        names.reclamarConPermiso("con-permiso", 5e6, 5e6, plazo, v, r, s);
        assertEq(names.resolver("con-permiso"), firmante);
        assertEq(usdc.balanceOf(firmante), 95e6);
    }

    /// USDC puede tener en su lista negra al vendedor. Entonces la compra
    /// revierte entera: ni el nombre cambia de manos ni se cobra nada.
    function test_si_usdc_no_paga_al_vendedor_no_se_vende_nada() public {
        vm.prank(deMonad);
        names.ponerEnVenta(100e6);
        vm.mockCallRevert(
            address(usdc),
            abi.encodeWithSelector(usdc.transferFrom.selector, comprador, deMonad, uint256(99.5e6)),
            "blacklisted"
        );
        uint256 antes = usdc.balanceOf(comprador);
        vm.prank(comprador);
        vm.expectRevert("blacklisted");
        names.comprar("lint", 100e6);
        assertEq(names.resolver("lint"), deMonad);
        assertEq(usdc.balanceOf(comprador), antes);
        assertEq(usdc.balanceOf(treasury), 0);
    }

    // ─────────────────────────────────────────────── el dueño del contrato

    function test_el_dueno_no_puede_quitarle_el_nombre_a_nadie() public {
        string[] memory r = new string[](1);
        r[0] = "traza";
        vm.startPrank(dueno);
        vm.expectRevert("PanalNames: taken");
        names.reservar(r, true);
        vm.expectRevert("PanalNames: not reserved");
        names.asignarReservado("traza", agente);
        vm.stopPrank();
        assertEq(names.resolver("traza"), deMonad2);
    }

    function test_solo_el_dueno_administra() public {
        string[] memory r = new string[](1);
        r[0] = "nuevo";
        vm.startPrank(atacante);
        vm.expectRevert("PanalNames: not owner");
        names.fijarTarifas(0, 0, 0);
        vm.expectRevert("PanalNames: not owner");
        names.reservar(r, true);
        vm.expectRevert("PanalNames: not owner");
        names.pausar(true);
        vm.expectRevert("PanalNames: not owner");
        names.fijarTesoreria(atacante);
        vm.expectRevert("PanalNames: not owner");
        names.transferOwnership(atacante);
        vm.stopPrank();
    }

    function test_pausado_se_puede_soltar_pero_no_cambiar_de_manos() public {
        vm.prank(deMonad);
        names.ponerEnVenta(100e6);
        vm.prank(dueno);
        names.pausar(true);
        vm.prank(agente);
        vm.expectRevert("PanalNames: paused");
        names.reclamar("otro", 0);
        vm.prank(comprador);
        vm.expectRevert("PanalNames: paused");
        names.comprar("lint", 100e6);
        // Retirarlo de la venta y soltarlo, siempre.
        vm.prank(deMonad);
        names.quitarDeVenta();
        vm.prank(deMonad);
        names.liberar();
        assertEq(names.resolver("lint"), address(0));
    }

    // ─────────────────────────────────────────────── nombres engañosos

    function test_homoglifos_mayusculas_y_guiones() public {
        string[6] memory malos = ["Lint", unicode"lіnt", "li nt", "-lint", "lint-", "li--nt"];
        for (uint256 i; i < malos.length; i++) {
            vm.prank(atacante);
            vm.expectRevert();
            names.reclamar(malos[i], 0);
        }
        vm.prank(atacante);
        vm.expectRevert("PanalNames: bad length");
        names.reclamar("ab", 0);
    }

    /// Cualquier texto: o entra con las reglas (a-z, 0-9, guiones sueltos por
    /// dentro, de 3 a 32) o revierte. Nunca otra cosa.
    function testFuzz_solo_entran_los_nombres_validos(bytes memory b) public {
        vm.assume(b.length <= 40);
        bool valido = b.length >= 3 && b.length <= 32 && b[0] != "-" && b[b.length - 1] != "-";
        for (uint256 i; valido && i < b.length; i++) {
            bytes1 c = b[i];
            bool ok = (c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39) || c == 0x2d;
            if (!ok || (c == 0x2d && b[i - 1] == "-")) valido = false;
        }
        bytes32 h = keccak256(b);
        if (h == keccak256("lint") || h == keccak256("traza") || h == keccak256("panal") || h == keccak256("soporte") || h == keccak256("bangzhu")) return;
        vm.prank(atacante);
        if (!valido) vm.expectRevert();
        names.reclamar(string(b), 0);
        if (valido) assertEq(names.resolver(string(b)), atacante);
    }

    // ─────────────────────────────────────────────── acaparar

    /// Gratis, acaparar cuesta una cuenta dada de alta por nombre, y el gas. Se
    /// mide aquí para dar la cifra en dólares (Base a 0,006 gwei y ETH a 1.450 $).
    /// La defensa es poner tarifa (hasta los topes) si pasa.
    function test_ataque_acaparar_lo_que_cuesta() public {
        uint256 gas;
        for (uint256 i; i < 20; i++) {
            address a = address(uint160(0xA000 + i));
            uint256 g = gasleft();
            vm.prank(a);
            registry.registerAgent("x", 1e6, address(usdc));
            vm.prank(a);
            names.reclamar(string.concat("nombre-", vm.toString(i)), 0);
            gas += g - gasleft();
        }
        // Una dirección, un nombre.
        vm.prank(address(uint160(0xA000)));
        vm.expectRevert("PanalNames: already has a name");
        names.reclamar("otro-mas", 0);
        uint256 porNombre = gas / 20;
        // ~ porNombre gas × 0,006 gwei × 1.450 $/ETH
        uint256 microdolares = porNombre * 6e6 * 1450 / 1e12;
        console.log("gas por nombre acaparado:", porNombre);
        console.log("coste por nombre, en millonesimas de dolar:", microdolares);
        assertLt(porNombre, 400_000);
    }
}
