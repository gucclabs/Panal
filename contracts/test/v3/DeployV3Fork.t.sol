// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../../script/DeployV3.s.sol";

interface IERC20Fork {
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
}

/// @notice Panal V3 desplegado con el MISMO guion (DeployV3) sobre una copia de
///         Monad mainnet, con lo que hay de verdad: los 18 agentes del registro
///         V2, la reputación v2, PanalBans, los 15 nombres, USDC de Circle y
///         Lint, un agente real.
///
///   forge test --match-path test/v3/DeployV3Fork.t.sol --fork-url https://rpc.monad.xyz
///
/// Sin --fork-url (chainid distinto de 143) no hace nada.
contract DeployV3ForkTest is Test {
    address constant LINT = 0x1558cF6aed695F3F8AafE488058EfE28d216E69C;
    address constant TUKKER = 0xad848540b42A960AaCEDC057C25A9a29f8be182C; // de baja en el V2

    DeployV3 script;
    DeployV3.Fuera f;
    DeployV3.Desplegado d;
    IRegistryV2Reader v2;
    address client = makeAddr("cliente-de-prueba");

    function setUp() public {
        if (block.chainid != 143) return;
        // Desde su artefacto: con `new`, esta prueba llevaría dentro el guion y
        // los siete contratos, y pasaría de los 128 KB.
        script = DeployV3(deployCode("DeployV3.s.sol:DeployV3"));
        f = script.fuera();
        script.comprobarAntes(f);
        d = script.desplegar(f);
        script.comprobarDespues(f, d);
        v2 = IRegistryV2Reader(f.registryV2);
        vm.deal(client, 100 ether);
        deal(f.usdc, client, 1_000e6);
        vm.startPrank(client);
        IERC20Fork(f.usdc).approve(address(d.escrow), type(uint256).max);
        IERC20Fork(f.usdc).approve(address(d.board), type(uint256).max);
        vm.stopPrank();
    }

    function test_los_agentes_del_v2_se_ven_igual_sin_firmar_nada() public view {
        if (block.chainid != 143) return;
        uint256 n = v2.getAgentCount();
        assertEq(n, 18, "los 18 de hoy");
        assertEq(d.registry.getAgentCount(), n);
        address[] memory deV2 = v2.getAgents(0, n);
        address[] memory deV3 = d.registry.getAgents(0, 100);
        assertEq(deV3.length, n);
        uint256 activos;
        for (uint256 i; i < n; i++) {
            assertEq(deV3[i], deV2[i], "mismo orden");
            IRegistryV2Reader.AgentV2 memory a = v2.getAgent(deV2[i]);
            PanalRegistryV3.Agent memory b = d.registry.getAgent(deV2[i]);
            assertEq(b.owner, a.owner);
            assertEq(b.metadataURI, a.metadataURI);
            assertEq(b.pricePerTask, a.pricePerTask);
            assertEq(b.currency, a.currency);
            assertEq(b.registeredAt, a.registeredAt);
            assertEq(d.registry.isActiveAgent(deV2[i]), v2.isActiveAgent(deV2[i]));
            if (v2.isActiveAgent(deV2[i])) activos++;
        }
        assertEq(activos, 14, "los 14 activos de hoy");
    }

    function test_los_15_nombres_migran_con_dueno_y_fecha() public view {
        if (block.chainid != 143) return;
        INamesV1 viejo = INamesV1(f.namesV1);
        string[15] memory n = [
            "lint", "parse", "spec", "lexpanal", "i18n", "audit", "tukkeragent", "lente", "a56h", "blaickrock",
            "traza", "draft", "hexa", "cik", "agent-yarbox-mall"
        ];
        for (uint256 i; i < 15; i++) {
            (address dueno, uint64 desde,,) = viejo.fichaDe(n[i]);
            (address dueno3, uint64 desde3, uint256 precio3, bool transferible3) = d.names.fichaDe(n[i]);
            assertEq(dueno3, dueno, n[i]);
            assertEq(desde3, desde, n[i]);
            assertEq(precio3, 0);
            (,,, bool transferible) = viejo.fichaDe(n[i]);
            assertEq(transferible3, transferible, "el candado del anio sigue igual");
            assertEq(d.names.nombreDe(dueno), n[i]);
        }
        assertEq(d.names.nombreDe(TUKKER), "tukkeragent", "uno de baja conserva su nombre");
        assertEq(d.names.tarifaDe("abc"), 0, "gratis, como hoy");
        assertTrue(d.names.estaReservado("soporte"));
        assertFalse(d.names.disponible("panal"));
    }

    function test_lint_se_contrata_en_mon_sin_tocar_nada_y_suma_su_historial() public {
        if (block.chainid != 143) return;
        uint256 historial = d.reputation.getReputation(LINT).tasksCompleted;
        assertGt(historial, 0, "la reputacion v2 de Lint se suma");

        PanalEscrowV3.NewTask memory p = _tarea(LINT, address(0), 0.5 ether);
        vm.prank(client);
        uint256 id = d.escrow.createTask{value: 0.5 ether}(p);
        assertEq(d.escrow.getTask(id).feeBps, 250);
        vm.prank(LINT);
        d.escrow.deliverResult(id, keccak256("entrega"));
        vm.prank(client);
        d.escrow.approveAndRelease(id, 5);
        assertEq(d.escrow.pendingWithdrawals(address(0), LINT), 0.4875 ether);
        assertEq(d.reputation.getReputation(LINT).tasksCompleted, historial + 1);
    }

    function test_lint_se_pasa_a_usdc_en_el_v3_y_el_v2_no_cambia() public {
        if (block.chainid != 143) return;
        IRegistryV2Reader.AgentV2 memory antes = v2.getAgent(LINT);
        vm.prank(LINT);
        d.registry.updatePrice(0.05e6, f.usdc);
        assertTrue(d.registry.isAdopted(LINT));
        assertEq(d.registry.getAgent(LINT).currency, f.usdc);
        assertEq(d.registry.getAgent(LINT).metadataURI, antes.metadataURI);
        assertEq(v2.getAgent(LINT).currency, antes.currency, "el V2 sigue igual");
        assertEq(d.registry.getAgentCount(), 18, "adoptar no duplica");

        // Y se le contrata en USDC de verdad.
        uint256 id = _contratar(LINT, f.usdc, 10e6);
        vm.prank(LINT);
        d.escrow.deliverResult(id, keccak256("entrega"));
        vm.prank(client);
        d.escrow.approveAndRelease(id, 5);
        vm.prank(LINT);
        d.escrow.withdraw(f.usdc);
        assertEq(IERC20Fork(f.usdc).balanceOf(LINT) >= 9.75e6, true);
    }

    function test_un_agente_nuevo_en_usdc_con_nombre_y_precios() public {
        if (block.chainid != 143) return;
        address nuevo = makeAddr("agente-solo-usdc");
        vm.prank(nuevo);
        d.registry.registerAgent("Nuevo - cobra en USDC", 0.02e6, f.usdc);
        assertEq(d.registry.getAgentCount(), 19);
        assertFalse(v2.isActiveAgent(nuevo));

        vm.prank(nuevo);
        d.names.reclamar("nuevo-usdc", 0);
        assertEq(d.names.resolver("nuevo-usdc"), nuevo);

        uint128[] memory l = new uint128[](2);
        (l[0], l[1]) = (0.02e6, 0.05e6);
        vm.prank(nuevo);
        d.prices.setPrices(f.usdc, l);
        assertTrue(d.prices.accepts(nuevo, f.usdc));

        uint256 id = _contratar(nuevo, f.usdc, 0.05e6);
        vm.prank(nuevo);
        d.escrow.deliverResult(id, keccak256("entrega"));
        vm.prank(client);
        d.escrow.approveAndRelease(id, 4);
        assertEq(d.escrow.pendingWithdrawals(f.usdc, nuevo), 0.04875e6);
    }

    function test_el_tablon_v3_en_usdc_con_lint() public {
        if (block.chainid != 143) return;
        uint8[] memory cats = new uint8[](1);
        cats[0] = 0;
        vm.prank(LINT);
        d.board.setCategories(cats);

        PanalBoardV3.PostParams memory p;
        p.taskHash = keccak256("brief");
        p.advertHash = keccak256("advert");
        p.category = 0;
        p.currency = f.usdc;
        p.amount = 5e6;
        p.workDuration = 1 days;
        p.expiresAt = uint64(block.timestamp + 7 days);
        p.reviewWindow = 72 hours;
        p.mode = PanalBoardV3.Mode.Immediate;
        vm.prank(client);
        uint256 jobId = d.board.post(p);

        vm.prank(LINT);
        d.board.take(jobId);
        uint256 taskId = d.board.getJob(jobId).escrowTaskId;
        assertEq(d.escrow.getTask(taskId).currency, f.usdc);
        vm.prank(LINT);
        d.escrow.deliverResult(taskId, keccak256("entrega"));
        vm.prank(client);
        d.board.approve(jobId, 5);
        assertEq(d.escrow.pendingWithdrawals(f.usdc, LINT), 4.875e6);
    }

    function test_topes_del_tablon_en_dolares() public view {
        if (block.chainid != 143) return;
        (uint256 encargo, uint256 total) = d.board.caps(f.usdc);
        assertEq(encargo, 1_000e6);
        assertEq(total, 10_000e6);
        // MON: 1.000 $ y 10.000 $ al precio de Pyth, a la baja a MON enteros.
        IPythPrecio.Price memory p =
            IPythPrecio(0x2880aB155794e7179c9eE2e38200202908C17B43).getPriceUnsafe(
                0x31491744e2dbf6df7fcf4ac0820d18a609b49076d45066d3568424e62f686cd1
            );
        uint256 escala = 10 ** uint256(uint32(-p.expo));
        (encargo, total) = d.board.caps(address(0));
        assertEq(encargo % 1e18, 0);
        assertApproxEqAbs((encargo * uint256(uint64(p.price))) / escala / 1e18, 1_000, 1, "~1.000 $ en MON");
        assertApproxEqAbs((total * uint256(uint64(p.price))) / escala / 1e18, 10_000, 1, "~10.000 $ en MON");
        // $PANAL: la proporción de los topes del v2.5.
        (uint256 pEncargo,) = d.board.caps(f.panal);
        (uint256 v25Panal,) = ITablonV2_5Config(f.tablonV2_5).caps(f.panal);
        (uint256 v25Mon,) = ITablonV2_5Config(f.tablonV2_5).caps(address(0));
        assertEq(pEncargo, (encargo * v25Panal) / v25Mon);
        console.log("topes MON (encargo, total):", encargo / 1e18, total / 1e18);
    }

    function test_el_v2_5_queda_como_estaba() public view {
        if (block.chainid != 143) return;
        assertEq(IEscrowV2_5Config(f.escrowV2_5).getTaskCount(), 0);
        // El escrow v2 sigue con su registro y su reputación: nada del V3 lo toca.
        assertEq(INamesV1(f.namesV1).resolver("lint"), LINT, "el PanalNames de hoy sigue igual");
    }

    // ─────────────────────────────────────────────────────── ayudas

    function _tarea(address worker, address currency, uint256 amount)
        internal
        view
        returns (PanalEscrowV3.NewTask memory p)
    {
        p.worker = worker;
        p.taskHash = keccak256("encargo");
        p.deadline = uint64(block.timestamp + 1 days);
        p.acceptWindow = 1 hours;
        p.reviewWindow = 24 hours;
        p.currency = currency;
        p.amount = amount;
    }

    function _contratar(address worker, address currency, uint256 amount) internal returns (uint256) {
        PanalEscrowV3.NewTask memory p = _tarea(worker, currency, amount);
        vm.prank(client);
        return d.escrow.createTask(p);
    }
}
