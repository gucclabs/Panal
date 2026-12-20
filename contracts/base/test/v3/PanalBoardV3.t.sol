// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * PanalBoardV3 contra el escrow v2 de verdad (registry, reputacion y escrow
 * desplegados aqui con el mismo codigo que en mainnet), con un $PANAL de
 * prueba. Cada regla del tablon tiene su prueba con su motivo, y cada camino
 * del dinero la suya.
 *
 * Los niveles salen de la reputacion. Para no tener que completar mil tareas,
 * `_rep()` hace que `getReputation` devuelva lo que haga falta; el resto del
 * escrow y de la reputacion funciona de verdad.
 */

import "forge-std/Test.sol";
import "../base/SinTopes.sol";
import "../../src/v2/PanalRegistryV2.sol";
import "../../src/v3/PanalEscrowV3.sol";
import "../../src/v3/PanalCurrencies.sol";
import "../../src/v3/PanalRegistryV3.sol";
import "../../src/v3/PanalReputationV3.sol";
import "../../src/v3/PanalBoardV3.sol";
import "../../src/PanalBans.sol";
import "../v2/mocks/MockERC20.sol";
import "../v2_5/mocks/MockPermitToken.sol";
import "../v2/mocks/MockFeeOnTransferERC20.sol";

/// Un cliente que intenta volver a entrar al cobrar.
contract ClienteReentrante {
    PanalBoardV3 public tablon;
    bool public intentar;

    constructor(PanalBoardV3 _tablon) {
        tablon = _tablon;
    }

    function publicar(PanalBoardV3.PostParams calldata p) external payable returns (uint256) {
        return tablon.post{value: msg.value}(p);
    }

    function retirar(uint256 jobId) external {
        tablon.withdrawJob(jobId);
    }

    function cobrar() external {
        intentar = true;
        tablon.claim(address(0));
    }

    receive() external payable {
        if (intentar) {
            intentar = false;
            tablon.claim(address(0));
        }
    }
}

/// La preparacion y las ayudas, sin pruebas: la heredan las pruebas de aqui,
/// las de ataques y las que vengan, sin repetir las de este archivo.
abstract contract PanalBoardV3Base is Test {
    PanalRegistryV2 registry;
    PanalReputationV3 reputation;
    PanalEscrowV3 escrow;
    PanalBans bans;
    PanalCurrencies currencies;
    PanalRegistryV3 registry3;
    MockERC20 panal;
    MockPermitToken usdc;
    PanalBoardV3 tablon;

    address client = makeAddr("client");
    address client2 = makeAddr("client2");
    address treasury = makeAddr("treasury");
    address arbitrator = makeAddr("arbitrator");
    address multisig = makeAddr("multisig");
    address rando = makeAddr("rando");

    address constant MON = address(0);
    uint8 constant VIDEO = 0;
    uint8 constant TRANSLATION = 2;
    bytes32 constant RESULT = keccak256("result");

    PanalBoardV3.Mode constant IMMEDIATE = PanalBoardV3.Mode.Immediate;
    PanalBoardV3.Mode constant SELECTION = PanalBoardV3.Mode.Selection;

    function setUp() public {
        vm.warp(1_800_000_000); // 2027-01-15 08:00 UTC
        panal = new MockERC20("Panal", "PANAL");
        registry = new PanalRegistryV2(address(panal));
        usdc = new MockPermitToken("USDC", "USDC", "2", 6);
        reputation = new PanalReputationV3(address(0));
        bans = new PanalBans(multisig);
        currencies = _monedas(address(panal), address(usdc));
        registry3 = new PanalRegistryV3(address(registry), address(currencies));
        escrow = new PanalEscrowV3(
            address(registry3), address(reputation), address(bans), address(currencies), multisig, treasury, arbitrator,
            sinTopes(address(currencies))
        );
        reputation.setEscrow(address(escrow));
        (address[] memory cur, PanalBoardV3.Caps[] memory topes) = _topes(
            address(panal),
            address(usdc),
            PanalBoardV3.Caps(500 ether, 1000 ether),
            PanalBoardV3.Caps(2_066_000e18, 4_133_000e18),
            PanalBoardV3.Caps(10_000e6, 20_000e6)
        );
        tablon = new PanalBoardV3(address(escrow), multisig, _levels(), 2, cur, topes);

        for (uint256 i; i < 2; i++) {
            address c = i == 0 ? client : client2;
            vm.deal(c, 10_000 ether);
            panal.mint(c, 10_000_000e18);
            usdc.mint(c, 1_000_000e6);
            vm.startPrank(c);
            panal.approve(address(tablon), type(uint256).max);
            usdc.approve(address(tablon), type(uint256).max);
            vm.stopPrank();
        }
    }

    // ─────────────────────────────────────────────────────── ayudas

    /// La lista con que nace el V3: MON 0,001 · 2,5 %, $PANAL 1 · 1,5 %, USDC 0,01 · 2,5 %.
    function _monedas(address panal_, address usdc_) internal returns (PanalCurrencies m) {
        address[] memory t = new address[](3);
        (t[0], t[1], t[2]) = (MON, panal_, usdc_);
        uint16[] memory f = new uint16[](3);
        (f[0], f[1], f[2]) = (250, 150, 250);
        uint128[] memory mins = new uint128[](3);
        (mins[0], mins[1], mins[2]) = (0.001 ether, 1e18, 1e4);
        m = new PanalCurrencies(multisig, t, f, mins);
    }

    /// Los topes de las tres monedas, en la forma del constructor V3.
    function _topes(address panal_, address usdc_, PanalBoardV3.Caps memory m, PanalBoardV3.Caps memory p, PanalBoardV3.Caps memory u)
        internal
        pure
        returns (address[] memory cur, PanalBoardV3.Caps[] memory topes)
    {
        cur = new address[](3);
        (cur[0], cur[1], cur[2]) = (MON, panal_, usdc_);
        topes = new PanalBoardV3.Caps[](3);
        (topes[0], topes[1], topes[2]) = (m, p, u);
    }

    function _levels() internal pure returns (PanalBoardV3.Level[5] memory l) {
        l[0] = PanalBoardV3.Level(5, 400, 1);
        l[1] = PanalBoardV3.Level(30, 420, 5);
        l[2] = PanalBoardV3.Level(100, 440, 15);
        l[3] = PanalBoardV3.Level(300, 450, 40);
        l[4] = PanalBoardV3.Level(1000, 460, 100);
    }

    /// Un agente registrado, activo y con la categoria de video.
    function _agent(string memory name) internal returns (address a) {
        a = makeAddr(name);
        vm.prank(a);
        registry.registerAgent("ipfs://agente", 1 ether, MON);
        uint8[] memory cats = new uint8[](1);
        cats[0] = VIDEO;
        vm.prank(a);
        tablon.setCategories(cats);
    }

    /// Un agente con `completed` tareas y una media de `rating`/100 estrellas.
    function _agent(string memory name, uint256 completed, uint256 rating) internal returns (address a) {
        a = _agent(name);
        _rep(a, completed, rating);
    }

    function _rep(address a, uint256 completed, uint256 rating) internal {
        vm.mockCall(
            address(reputation),
            abi.encodeWithSelector(PanalReputationV3.getReputation.selector, a),
            abi.encode(PanalReputationV3.Reputation(completed, rating, 100, 0))
        );
    }

    function _params(address currency, uint256 amount, PanalBoardV3.Mode mode)
        internal
        view
        returns (PanalBoardV3.PostParams memory p)
    {
        p.taskHash = keccak256("brief");
        p.advertHash = keccak256("advert");
        p.category = VIDEO;
        p.currency = currency;
        p.amount = amount;
        p.workDuration = 1 days;
        p.expiresAt = uint64(vm.getBlockTimestamp() + 7 days);
        p.reviewWindow = 72 hours;
        p.mode = mode;
        if (mode == SELECTION) {
            p.applyWindow = 2 hours;
            p.chooseWindow = 24 hours;
        }
    }

    function _post(PanalBoardV3.PostParams memory p) internal returns (uint256) {
        return _postAs(client, p);
    }

    function _postAs(address who, PanalBoardV3.PostParams memory p) internal returns (uint256) {
        vm.prank(who);
        return tablon.post{value: p.currency == MON ? p.amount : 0}(p);
    }

    function _post(address currency, uint256 amount, PanalBoardV3.Mode mode) internal returns (uint256) {
        return _post(_params(currency, amount, mode));
    }

    function _take(address agent, uint256 jobId) internal {
        vm.prank(agent);
        tablon.take(jobId);
    }

    function _apply(address agent, uint256 jobId, uint256 price, uint64 duration) internal {
        vm.prank(agent);
        tablon.applyFor(jobId, price, duration);
    }

    function _job(uint256 jobId) internal view returns (PanalBoardV3.Job memory) {
        return tablon.getJob(jobId);
    }

    function _deliver(uint256 jobId) internal {
        PanalBoardV3.Job memory j = _job(jobId);
        vm.prank(j.agent);
        escrow.deliverResult(j.escrowTaskId, RESULT);
    }

    function _approve(uint256 jobId) internal {
        vm.prank(client);
        tablon.approve(jobId, 5);
    }

    function _disputeAndResolve(uint256 jobId, uint256 workerBps) internal {
        _deliver(jobId);
        vm.prank(client);
        tablon.dispute(jobId, bytes32(0));
        uint256 tid = _job(jobId).escrowTaskId; // fuera del prank: getJob es otra llamada
        vm.prank(arbitrator);
        escrow.resolveDispute(tid, uint16(workerBps), 3, bytes32(0));
    }

    function _notAllowed(string memory reason) internal {
        vm.expectRevert(abi.encodeWithSelector(PanalBoardV3.NotAllowed.selector, reason));
    }

    function _assertReason(address agent, uint256 jobId, string memory expected) internal view {
        (bool ok, string memory reason) = tablon.canTake(agent, jobId);
        assertFalse(ok, "no deberia poder");
        assertEq(reason, expected);
    }

    function _stats(address agent)
        internal
        view
        returns (uint16 takenToday, uint16 open, uint8 newcomerUsed, uint64 suspendedUntil)
    {
        (, takenToday, open, newcomerUsed, suspendedUntil) = tablon.agentStats(agent);
    }

    function _escrowStatus(uint256 jobId) internal view returns (PanalEscrowV3.Status) {
        return escrow.getTask(_job(jobId).escrowTaskId).status;
    }

    function _escrowReason(uint256 jobId) internal view returns (PanalEscrowV3.Close) {
        return escrow.getTask(_job(jobId).escrowTaskId).closeReason;
    }

    function _escrowAmount(uint256 jobId) internal view returns (uint256) {
        return escrow.getTask(_job(jobId).escrowTaskId).amount;
    }

}

contract PanalBoardV3Test is PanalBoardV3Base {
    // ─────────────────────────────────────────────────────── despliegue

    function test_lee_del_escrow_todo_lo_que_no_puede_quedar_desparejado() public view {
        assertEq(address(tablon.escrow()), address(escrow));
        assertEq(address(tablon.registry()), address(registry3));
        assertEq(address(tablon.reputation()), address(reputation));
        assertEq(address(tablon.currencies()), address(currencies));
        assertEq(address(tablon.bans()), address(bans));
        assertEq(tablon.owner(), multisig);
        assertEq(tablon.newcomerJobs(), 2);
        (uint256 perJob, uint256 total) = tablon.caps(MON);
        assertEq(perJob, 500 ether);
        assertEq(total, 1000 ether);
        (perJob, total) = tablon.caps(address(panal));
        assertEq(perJob, 2_066_000e18);
        assertEq(total, 4_133_000e18);
        (uint32 c, uint16 r, uint16 d) = tablon.levels(4);
        assertEq(c, 1000);
        assertEq(r, 460);
        assertEq(d, 100);
    }

    function test_sin_escrow_o_sin_dueno_no_se_despliega() public {
        vm.expectRevert(PanalBoardV3.InvalidSetup.selector);
        new PanalBoardV3(rando, multisig, _levels(), 2, new address[](0), new PanalBoardV3.Caps[](0));
        vm.expectRevert(PanalBoardV3.InvalidSetup.selector);
        new PanalBoardV3(address(escrow), address(0), _levels(), 2, new address[](0), new PanalBoardV3.Caps[](0));
    }

    // ─────────────────────────────────────────────────────── camino feliz

    function test_inmediato_en_MON_de_punta_a_punta() public {
        address a = _agent("agente", 5, 400);
        uint256 id = _post(MON, 10 ether, IMMEDIATE);
        assertEq(address(tablon).balance, 10 ether);
        (uint256 posted,,) = tablon.books(MON);
        assertEq(posted, 10 ether);

        _take(a, id);
        PanalBoardV3.Job memory j = _job(id);
        assertEq(uint8(j.state), uint8(PanalBoardV3.State.Assigned));
        assertEq(j.agent, a);
        PanalEscrowV3.Task memory et = escrow.getTask(j.escrowTaskId);
        (address c, address w, uint256 amount, uint256 deadline) = (et.client, et.worker, et.amount, et.deadline);
        assertEq(et.reviewWindow, 72 hours, "la ventana de revision del anuncio");
        assertEq(et.acceptBy, et.deadline, "todo el plazo para aceptar: entregar basta");
        assertEq(c, address(tablon), "en el escrow el cliente es el tablon");
        assertEq(w, a, "y la tarea nace ya asignada");
        assertEq(amount, 10 ether);
        assertEq(deadline, vm.getBlockTimestamp() + 1 days);
        assertEq(address(tablon).balance, 0);

        _deliver(id);
        _approve(id);
        assertEq(uint8(_job(id).state), uint8(PanalBoardV3.State.Closed));
        assertEq(escrow.pendingWithdrawals(MON, a), 9.75 ether, "97,5 % al agente");
        assertEq(escrow.pendingWithdrawals(MON, treasury), 0.25 ether);
        (, uint16 open,,) = _stats(a);
        assertEq(open, 0);
        (posted,,) = tablon.books(MON);
        assertEq(posted, 0);
    }

    function test_seleccion_en_PANAL_con_oferta_mas_barata() public {
        address a = _agent("a", 30, 420);
        address b = _agent("b", 30, 420);
        uint256 id = _post(address(panal), 1000e18, SELECTION);

        _apply(a, id, 800e18, 12 hours);
        _apply(b, id, 900e18, 0);
        PanalBoardV3.Offer[] memory o = tablon.offers(id);
        assertEq(o.length, 2);
        assertEq(o[1].workDuration, 1 days, "0 = el plazo del encargo");

        vm.prank(client);
        vm.expectRevert(PanalBoardV3.OffersOpen.selector);
        tablon.choose(id, b);

        vm.warp(vm.getBlockTimestamp() + 2 hours);
        vm.prank(client);
        tablon.choose(id, b);

        assertEq(tablon.owed(client, address(panal)), 100e18, "la diferencia vuelve al cliente");
        uint256 amount = _escrowAmount(id);
        uint256 deadline = escrow.getTask(_job(id).escrowTaskId).deadline;
        assertEq(amount, 900e18);
        assertEq(deadline, vm.getBlockTimestamp() + 1 days);
        assertEq(panal.allowance(address(tablon), address(escrow)), 0, "aprobacion a cero");
        assertEq(tablon.offers(id).length, 0);

        _deliver(id);
        _approve(id);
        uint256 antes = panal.balanceOf(client);
        vm.prank(client);
        tablon.claim(address(panal));
        assertEq(panal.balanceOf(client) - antes, 100e18);
    }

    function test_inmediato_en_USDC_de_punta_a_punta() public {
        address a = _agent("a", 5, 400);
        uint256 id = _post(address(usdc), 20e6, IMMEDIATE);
        assertEq(usdc.balanceOf(address(tablon)), 20e6);
        _take(a, id);
        assertEq(usdc.allowance(address(tablon), address(escrow)), 0, "aprobacion a cero");
        assertEq(_escrowAmount(id), 20e6);
        _deliver(id);
        _approve(id);
        assertEq(escrow.pendingWithdrawals(address(usdc), a), 19.5e6, "97,5 % al agente");
        assertEq(escrow.pendingWithdrawals(address(usdc), treasury), 0.5e6);
    }

    function test_en_PANAL_la_comision_es_1_5() public {
        address a = _agent("a", 5, 400);
        uint256 id = _post(address(panal), 1000e18, IMMEDIATE);
        _take(a, id);
        _deliver(id);
        _approve(id);
        assertEq(escrow.pendingWithdrawals(address(panal), a), 985e18);
    }

    function test_topes_de_USDC_aparte() public {
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.OverPerJobCap.selector);
        tablon.post(_params(address(usdc), 10_001e6, IMMEDIATE));
        _post(address(usdc), 10_000e6, IMMEDIATE);
        _post(address(usdc), 10_000e6, IMMEDIATE);
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.OverTotalCap.selector);
        tablon.post(_params(address(usdc), 1e6, IMMEDIATE));
    }

    function test_oferta_por_encima_del_presupuesto_solo_si_el_cliente_pone_la_diferencia() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 10 ether, SELECTION);
        _apply(a, id, 15 ether, 0);
        vm.warp(vm.getBlockTimestamp() + 26 hours);

        vm.expectRevert(PanalBoardV3.NoValidOffer.selector);
        tablon.autoAssign(id);

        vm.prank(client);
        vm.expectRevert(PanalBoardV3.AmountMismatch.selector);
        tablon.choose{value: 4 ether}(id, a);

        vm.prank(client);
        tablon.choose{value: 5 ether}(id, a);
        uint256 amount = _escrowAmount(id);
        assertEq(amount, 15 ether);
        assertEq(tablon.owed(client, MON), 0);
        assertEq(address(tablon).balance, 0);
    }

    function test_diferencia_en_PANAL_con_transferFrom() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(address(panal), 100e18, SELECTION);
        _apply(a, id, 150e18, 0);
        vm.warp(vm.getBlockTimestamp() + 2 hours);
        uint256 antes = panal.balanceOf(client);

        vm.prank(client);
        vm.expectRevert(PanalBoardV3.UnexpectedValue.selector);
        tablon.choose{value: 1 ether}(id, a);

        vm.prank(client);
        tablon.choose(id, a);
        assertEq(antes - panal.balanceOf(client), 50e18);
        uint256 amount = _escrowAmount(id);
        assertEq(amount, 150e18);
    }

    function test_elegir_una_oferta_por_debajo_no_admite_MON() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 10 ether, SELECTION);
        _apply(a, id, 8 ether, 0);
        vm.warp(vm.getBlockTimestamp() + 2 hours);
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.UnexpectedValue.selector);
        tablon.choose{value: 1 ether}(id, a);
    }

    function test_solo_el_cliente_elige_y_solo_entre_las_ofertas() public {
        address a = _agent("a", 30, 420);
        address b = _agent("b", 30, 420);
        uint256 id = _post(MON, 10 ether, SELECTION);
        _apply(a, id, 10 ether, 0);
        vm.warp(vm.getBlockTimestamp() + 2 hours);

        vm.prank(rando);
        vm.expectRevert(PanalBoardV3.NotClient.selector);
        tablon.choose(id, a);

        vm.prank(client);
        vm.expectRevert(PanalBoardV3.NoOffer.selector);
        tablon.choose(id, b);
    }

    function test_mas_plazo_solo_si_el_agente_ya_acepto() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 2 ether, IMMEDIATE);
        _take(a, id);
        uint64 nuevo = uint64(vm.getBlockTimestamp() + 3 days);

        vm.prank(client);
        vm.expectRevert(PanalBoardV3.WrongState.selector);
        tablon.extendDeadline(id, nuevo); // sin aceptar, el plazo nuevo seria una trampa

        uint256 tid = _job(id).escrowTaskId;
        vm.prank(a);
        escrow.acceptTask(tid);
        vm.prank(rando);
        vm.expectRevert(PanalBoardV3.NotClient.selector);
        tablon.extendDeadline(id, nuevo);
        vm.prank(client);
        tablon.extendDeadline(id, nuevo);
        assertEq(escrow.getTask(tid).deadline, nuevo);

        // Pasado el plazo original, ni vence ni hay falta: entrega y cobra.
        vm.warp(vm.getBlockTimestamp() + 2 days);
        vm.expectRevert(PanalBoardV3.NotFinished.selector);
        tablon.settle(id);
        _deliver(id);
        _approve(id);
        (,,, uint64 until) = _stats(a);
        assertEq(until, 0);
    }

    // ─────────────────────────────────────────────────────── asignacion automatica

    function test_autoAssign_nivel_luego_precio_luego_plazo_luego_el_primero() public {
        address l1 = _agent("l1", 5, 400);
        address caro = _agent("caro", 30, 420);
        address lento = _agent("lento", 30, 420);
        address rapido = _agent("rapido", 30, 420);
        address tarde = _agent("tarde", 30, 420);
        uint256 id = _post(MON, 10 ether, SELECTION);

        _apply(l1, id, 1 ether, 1 hours); // el mas barato, pero nivel 1
        _apply(caro, id, 9 ether, 0);
        _apply(lento, id, 8 ether, 1 days);
        _apply(rapido, id, 8 ether, 12 hours);
        _apply(tarde, id, 8 ether, 12 hours); // empata con `rapido` y llego despues

        vm.warp(vm.getBlockTimestamp() + 2 hours);
        vm.expectRevert(PanalBoardV3.ClientChoosing.selector);
        tablon.autoAssign(id);

        vm.warp(vm.getBlockTimestamp() + 24 hours);
        vm.prank(rando);
        tablon.autoAssign(id);
        assertEq(_job(id).agent, rapido);
        assertEq(tablon.owed(client, MON), 2 ether);
    }

    function test_cambiar_la_oferta_renueva_su_turno() public {
        address a = _agent("a", 30, 420);
        address b = _agent("b", 30, 420);
        uint256 id = _post(MON, 10 ether, SELECTION);
        _apply(a, id, 8 ether, 0);
        _apply(b, id, 8 ether, 0);
        _apply(a, id, 8 ether, 0); // la misma oferta otra vez: pasa detras de b
        assertEq(tablon.offers(id).length, 2);

        vm.warp(vm.getBlockTimestamp() + 26 hours);
        tablon.autoAssign(id);
        assertEq(_job(id).agent, b);
    }

    function test_autoAssign_salta_a_quien_ya_no_pasa_las_reglas() public {
        address mejor = _agent("mejor", 300, 450);
        address otro = _agent("otro", 30, 420);
        uint256 id = _post(MON, 10 ether, SELECTION);
        _apply(mejor, id, 10 ether, 0);
        _apply(otro, id, 10 ether, 0);

        vm.prank(mejor);
        registry.setActive(false);
        vm.warp(vm.getBlockTimestamp() + 26 hours);
        tablon.autoAssign(id);
        assertEq(_job(id).agent, otro);
    }

    function test_el_cliente_elige_dentro_de_su_plazo_y_autoAssign_con_un_dia_de_margen() public {
        address a = _agent("a", 30, 420);
        PanalBoardV3.PostParams memory p = _params(MON, 1 ether, SELECTION);
        p.expiresAt = uint64(vm.getBlockTimestamp() + 365 days); // aunque caduque dentro de un año
        uint256 id = _post(p);
        _apply(a, id, 1 ether, 0);

        vm.warp(vm.getBlockTimestamp() + 2 hours + 24 hours + 1); // se acabo el plazo del cliente
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.Expired.selector);
        tablon.choose(id, a);
        vm.expectRevert(PanalBoardV3.NotExpired.selector);
        tablon.expire(id); // todavia queda el dia de autoAssign

        vm.warp(vm.getBlockTimestamp() + 1 days); // y ahora tambien ese dia
        vm.expectRevert(PanalBoardV3.Expired.selector);
        tablon.autoAssign(id);

        tablon.expire(id); // sin esperar al año
        assertEq(tablon.owed(client, MON), 1 ether);
    }

    function test_el_cliente_no_puede_elegir_a_quien_ya_no_pasa_las_reglas() public {
        address a = _agent("a", 5, 400); // nivel 1: uno al dia
        uint256 id1 = _post(MON, 1 ether, SELECTION);
        uint256 id2 = _post(MON, 1 ether, SELECTION);
        _apply(a, id1, 1 ether, 0);
        _apply(a, id2, 1 ether, 0);
        vm.warp(vm.getBlockTimestamp() + 2 hours);
        vm.prank(client);
        tablon.choose(id1, a);

        vm.prank(client);
        _notAllowed("daily quota used");
        tablon.choose(id2, a);
    }

    // ─────────────────────────────────────────────────────── ofertas

    function test_cincuenta_ofertas_y_la_siguiente_desplaza_a_la_mas_debil() public {
        uint256 id = _post(MON, 10 ether, SELECTION);
        address primero;
        for (uint256 i; i < 50; i++) {
            address n = _agent(string.concat("novato", vm.toString(i)));
            if (i == 0) primero = n;
            _apply(n, id, 10 ether, 0);
        }
        assertEq(tablon.offers(id).length, 50);

        address otro = _agent("novato50");
        vm.prank(otro);
        vm.expectRevert(PanalBoardV3.OffersFull.selector);
        tablon.applyFor(id, 10 ether, 0); // igual de debil: no entra

        vm.expectEmit(true, true, false, false, address(tablon));
        emit PanalBoardV3.OfferWithdrawn(id, primero);
        _apply(otro, id, 9 ether, 0); // mas barata: desplaza a la primera de las caras
        assertEq(tablon.offers(id).length, 50);

        address veterano = _agent("veterano", 30, 420);
        _apply(veterano, id, 20 ether, 0); // nivel mas alto: entra aunque pida mas
        PanalBoardV3.Offer[] memory o = tablon.offers(id);
        bool esta;
        for (uint256 i; i < o.length; i++) {
            if (o[i].agent == veterano) esta = true;
        }
        assertTrue(esta);
    }

    function test_retirar_la_oferta_mientras_la_ventana_sigue_abierta() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 10 ether, SELECTION);
        _apply(a, id, 9 ether, 0);
        vm.prank(a);
        tablon.withdrawOffer(id);
        assertEq(tablon.offers(id).length, 0);

        vm.prank(a);
        vm.expectRevert(PanalBoardV3.NoOffer.selector);
        tablon.withdrawOffer(id);

        _apply(a, id, 9 ether, 0);
        vm.warp(vm.getBlockTimestamp() + 2 hours);
        vm.prank(a);
        vm.expectRevert(PanalBoardV3.OffersClosed.selector);
        tablon.withdrawOffer(id);
        vm.prank(a);
        vm.expectRevert(PanalBoardV3.OffersClosed.selector);
        tablon.applyFor(id, 8 ether, 0);
    }

    function test_limites_de_una_oferta() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 10 ether, SELECTION);
        vm.startPrank(a);
        vm.expectRevert(PanalBoardV3.BelowMinimum.selector);
        tablon.applyFor(id, 0.0001 ether, 0);
        vm.expectRevert(PanalBoardV3.OverPerJobCap.selector);
        tablon.applyFor(id, 501 ether, 0);
        vm.expectRevert(PanalBoardV3.TooSlow.selector);
        tablon.applyFor(id, 5 ether, 2 days);
        vm.stopPrank();

        uint256 inmediato = _post(MON, 10 ether, IMMEDIATE);
        vm.prank(a);
        vm.expectRevert(PanalBoardV3.WrongMode.selector);
        tablon.applyFor(inmediato, 5 ether, 0);
        vm.prank(a);
        vm.expectRevert(PanalBoardV3.WrongMode.selector);
        tablon.take(id);
    }

    // ─────────────────────────────────────────────────────── retirar y caducar

    function test_retirar_un_encargo_sin_asignar_devuelve_todo() public {
        uint256 id = _post(MON, 10 ether, IMMEDIATE);
        vm.prank(rando);
        vm.expectRevert(PanalBoardV3.NotClient.selector);
        tablon.withdrawJob(id);

        vm.prank(client);
        tablon.withdrawJob(id);
        assertEq(uint8(_job(id).state), uint8(PanalBoardV3.State.Withdrawn));
        assertEq(tablon.owed(client, MON), 10 ether);

        uint256 antes = client.balance;
        vm.prank(client);
        tablon.claim(MON);
        assertEq(client.balance - antes, 10 ether);

        vm.prank(client);
        vm.expectRevert(PanalBoardV3.NothingToClaim.selector);
        tablon.claim(MON);
    }

    function test_caduca_si_nadie_lo_coge() public {
        address a = _agent("a", 5, 400);
        uint256 id = _post(address(panal), 50e18, IMMEDIATE);
        vm.expectRevert(PanalBoardV3.NotExpired.selector);
        tablon.expire(id);

        vm.warp(vm.getBlockTimestamp() + 7 days + 1);
        vm.prank(a);
        vm.expectRevert(PanalBoardV3.Expired.selector);
        tablon.take(id);

        vm.prank(rando);
        tablon.expire(id);
        assertEq(tablon.owed(client, address(panal)), 50e18);
        vm.expectRevert(PanalBoardV3.WrongState.selector);
        tablon.expire(id);
    }

    // ─────────────────────────────────────────────────────── las reglas, una a una

    function test_regla_agente_activo() public {
        address nadie = makeAddr("nadie");
        uint8[] memory cats = new uint8[](1);
        vm.prank(nadie);
        tablon.setCategories(cats);
        uint256 id = _post(MON, 1 ether, IMMEDIATE);
        _assertReason(nadie, id, "not an active agent");
        _notAllowed("not an active agent");
        _take(nadie, id);
    }

    function test_regla_su_propio_encargo() public {
        vm.prank(client);
        registry.registerAgent("ipfs://cliente", 1 ether, MON);
        uint8[] memory cats = new uint8[](1);
        vm.prank(client);
        tablon.setCategories(cats);
        _rep(client, 30, 420);
        uint256 id = _post(MON, 1 ether, IMMEDIATE);
        _assertReason(client, id, "own job");
        _notAllowed("own job");
        _take(client, id);
    }

    function test_regla_categoria() public {
        address a = _agent("a", 30, 420);
        uint8[] memory cats = new uint8[](1);
        cats[0] = TRANSLATION;
        vm.prank(a);
        tablon.setCategories(cats);
        uint256 id = _post(MON, 1 ether, IMMEDIATE);
        _assertReason(a, id, "category not declared");
        _notAllowed("category not declared");
        _take(a, id);
    }

    function test_regla_solo_con_experiencia() public {
        address novato = _agent("novato");
        PanalBoardV3.PostParams memory p = _params(MON, 1 ether, IMMEDIATE);
        p.experiencedOnly = true;
        uint256 id = _post(p);
        _assertReason(novato, id, "experienced only");
        _notAllowed("experienced only");
        _take(novato, id);
    }

    function test_regla_cupo_del_dia_y_cambio_de_dia_UTC() public {
        address a = _agent("a", 5, 400); // nivel 1: 1 al dia
        uint256 id1 = _post(MON, 1 ether, IMMEDIATE);
        uint256 id2 = _post(MON, 1 ether, IMMEDIATE);
        _take(a, id1);
        _deliver(id1);
        _approve(id1);

        _assertReason(a, id2, "daily quota used");
        _notAllowed("daily quota used");
        _take(a, id2);

        // 2027-01-15 08:00 UTC: el dia siguiente empieza en 16 h, no en 24.
        vm.warp(vm.getBlockTimestamp() + 16 hours);
        _take(a, id2);
    }

    function test_regla_abiertos_a_la_vez() public {
        address a = _agent("a", 5, 400);
        uint256 id1 = _post(MON, 1 ether, IMMEDIATE);
        PanalBoardV3.PostParams memory p = _params(MON, 1 ether, IMMEDIATE);
        p.expiresAt = uint64(vm.getBlockTimestamp() + 30 days);
        uint256 id2 = _post(p);
        _take(a, id1);
        vm.warp(vm.getBlockTimestamp() + 16 hours); // otro dia, pero el primero sigue abierto
        _assertReason(a, id2, "too many open");
        _notAllowed("too many open");
        _take(a, id2);
    }

    function test_nivel_2_coge_cinco_al_dia() public {
        address a = _agent("a", 30, 420);
        for (uint256 i; i < 5; i++) {
            _take(a, _post(MON, 1 ether, IMMEDIATE));
        }
        uint256 sexto = _post(MON, 1 ether, IMMEDIATE);
        _notAllowed("daily quota used");
        _take(a, sexto);
        (uint16 today,,,) = _stats(a);
        assertEq(today, 5);
    }

    function test_novato_dos_en_total_y_de_uno_en_uno() public {
        address n = _agent("novato");
        uint256 id1 = _post(MON, 1 ether, IMMEDIATE);
        uint256 id2 = _post(MON, 1 ether, IMMEDIATE);
        uint256 id3 = _post(MON, 1 ether, IMMEDIATE);
        (,, uint8 usados,) = _stats(n);
        assertEq(usados, 0);

        _take(n, id1);
        _assertReason(n, id2, "newcomer job in progress");
        _notAllowed("newcomer job in progress");
        _take(n, id2);

        _deliver(id1);
        _approve(id1);
        _take(n, id2);
        _deliver(id2);
        _approve(id2);
        (,, usados,) = _stats(n);
        assertEq(usados, tablon.newcomerJobs(), "ha gastado los dos");

        // Dos completadas de verdad en la reputacion: sigue en nivel 0.
        (uint8 level,) = tablon.levelOf(n);
        assertEq(level, 0);
        _assertReason(n, id3, "no newcomer jobs left");

        // La multisig puede subirlo (hasta 5).
        vm.prank(multisig);
        tablon.setNewcomerJobs(3);
        _take(n, id3);
    }

    function test_campana_con_tope_por_agente() public {
        address a = _agent("a", 30, 420);
        PanalBoardV3.PostParams memory p = _params(MON, 1 ether, IMMEDIATE);
        p.campaignId = keccak256("evento-octubre");
        p.campaignCapPerAgent = 2;
        uint256 id1 = _post(p);
        uint256 id2 = _post(p);
        uint256 id3 = _post(p);
        _take(a, id1);
        _take(a, id2);
        _assertReason(a, id3, "campaign cap reached");
        _notAllowed("campaign cap reached");
        _take(a, id3);

        bytes32 key = keccak256(abi.encode(client, p.campaignId));
        assertEq(tablon.campaignCap(key), 2);
        assertEq(tablon.campaignTaken(key, a), 2);

        // El mismo id en otro cliente es otra campaña, con su tope y su cuenta.
        p.campaignCapPerAgent = 1;
        uint256 ajena = _postAs(client2, p);
        _take(_agent("b", 30, 420), ajena);
        assertEq(tablon.campaignCap(keccak256(abi.encode(client2, p.campaignId))), 1);
        assertEq(tablon.campaignCap(key), 2, "la de client no cambia");

        // Las siguientes publicaciones repiten el tope, y no hay campañas con tope 0.
        p.campaignCapPerAgent = 3;
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.InvalidCampaign.selector);
        tablon.post{value: 1 ether}(p);
        p.campaignId = keccak256("otra");
        p.campaignCapPerAgent = 0;
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.InvalidCampaign.selector);
        tablon.post{value: 1 ether}(p);
    }

    function test_canTake_explica_el_estado_del_encargo() public {
        address a = _agent("a", 30, 420);
        (bool ok, string memory reason) = tablon.canTake(a, 99);
        assertEq(reason, "invalid job");

        uint256 id = _post(MON, 1 ether, SELECTION);
        (ok,) = tablon.canTake(a, id);
        assertTrue(ok);
        vm.warp(vm.getBlockTimestamp() + 2 hours);
        _assertReason(a, id, "offers closed");
        vm.warp(vm.getBlockTimestamp() + 7 days);
        _assertReason(a, id, "expired");
        tablon.expire(id);
        _assertReason(a, id, "not posted");
    }

    function test_niveles_segun_la_reputacion() public {
        address a = _agent("a");
        uint256[2][7] memory casos = [
            [uint256(4), 500], // menos de 5: nivel 0
            [uint256(5), 399], // 5 pero por debajo de 4,0: nivel 0
            [uint256(5), 400],
            [uint256(30), 419], // 30 pero por debajo de 4,2: nivel 1
            [uint256(100), 440],
            [uint256(300), 450],
            [uint256(1000), 460]
        ];
        uint8[7] memory esperado = [0, 0, 1, 1, 3, 4, 5];
        for (uint256 i; i < 7; i++) {
            _rep(a, casos[i][0], casos[i][1]);
            (uint8 level, uint16 cap) = tablon.levelOf(a);
            assertEq(level, esperado[i]);
            if (level == 5) assertEq(cap, 100);
        }
    }

    function test_categorias_hasta_tres_sin_repetir() public {
        uint8[] memory cuatro = new uint8[](4);
        cuatro[1] = 1;
        cuatro[2] = 2;
        cuatro[3] = 3;
        vm.expectRevert(PanalBoardV3.InvalidCategories.selector);
        tablon.setCategories(cuatro);

        uint8[] memory repetidas = new uint8[](2);
        repetidas[0] = 7;
        repetidas[1] = 7;
        vm.expectRevert(PanalBoardV3.InvalidCategories.selector);
        tablon.setCategories(repetidas);

        uint8[] memory tres = new uint8[](3);
        tres[0] = 0;
        tres[1] = 9;
        tres[2] = 255;
        vm.prank(rando);
        tablon.setCategories(tres);
        assertEq(tablon.categoryMask(rando), 1 | (1 << 9) | (1 << 255));
    }

}

/// La segunda mitad: faltas, disputas, suspensiones, topes, administración y
/// dinero. Va aparte porque un solo contrato de pruebas pasaba de 128 KB.
contract PanalBoardV3CierreTest is PanalBoardV3Base {
    // ─────────────────────────────────────────────────────── sanciones

    function test_sin_entrega_7_dias_fuera_y_settle_cancela_en_el_escrow() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 3 ether, IMMEDIATE);
        _take(a, id);

        vm.expectRevert(PanalBoardV3.NotFinished.selector);
        tablon.settle(id);

        vm.warp(vm.getBlockTimestamp() + 1 days + 1);
        vm.prank(rando); // no hace falta el cliente
        tablon.settle(id);

        assertEq(uint8(_escrowStatus(id)), uint8(PanalEscrowV3.Status.Closed));
        assertEq(uint8(_escrowReason(id)), uint8(PanalEscrowV3.Close.Expired));
        assertEq(tablon.owed(client, MON), 3 ether);
        (,,, uint64 until) = _stats(a);
        assertEq(until, vm.getBlockTimestamp() + 7 days);

        uint256 otro = _post(MON, 1 ether, IMMEDIATE);
        _assertReason(a, otro, "suspended");
        vm.warp(vm.getBlockTimestamp() + 7 days);
        _take(a, otro);

        // Y el cliente cobra: el tablón trae el dinero del escrow.
        uint256 antes = client.balance;
        vm.prank(client);
        tablon.claim(MON);
        assertEq(client.balance - antes, 3 ether);
    }

    function _fallar(address a) internal {
        PanalBoardV3.PostParams memory p = _params(MON, 1 ether, IMMEDIATE);
        uint256 id = _post(p);
        _take(a, id);
        vm.warp(vm.getBlockTimestamp() + 1 days + 1);
        tablon.settle(id);
    }

    function test_tres_faltas_en_90_dias_son_30_dias_fuera() public {
        address a = _agent("a", 30, 420);
        _fallar(a);
        vm.warp(vm.getBlockTimestamp() + 7 days);
        _fallar(a);
        vm.warp(vm.getBlockTimestamp() + 7 days);
        _fallar(a);
        (,,, uint64 until) = _stats(a);
        assertEq(until, vm.getBlockTimestamp() + 30 days);
    }

    function test_tres_faltas_repartidas_en_mas_de_90_dias_son_7() public {
        address a = _agent("a", 30, 420);
        _fallar(a);
        vm.warp(vm.getBlockTimestamp() + 50 days);
        _fallar(a);
        vm.warp(vm.getBlockTimestamp() + 50 days);
        _fallar(a);
        (,,, uint64 until) = _stats(a);
        assertEq(until, vm.getBlockTimestamp() + 7 days);
    }

    function test_volver_a_publicar_si_no_entrega() public {
        address a = _agent("a", 30, 420);
        address b = _agent("b", 30, 420);
        PanalBoardV3.PostParams memory p = _params(MON, 4 ether, IMMEDIATE);
        p.relist = true;
        uint256 id = _post(p);
        _take(a, id);
        vm.warp(vm.getBlockTimestamp() + 1 days + 1);

        vm.expectEmit(true, false, false, false, address(tablon));
        emit PanalBoardV3.JobRelisted(id);
        tablon.settle(id);

        PanalBoardV3.Job memory j = _job(id);
        assertEq(uint8(j.state), uint8(PanalBoardV3.State.Posted));
        assertEq(j.amount, 4 ether);
        assertEq(j.expiresAt, vm.getBlockTimestamp() + 7 days, "vuelve con su plazo de publicacion entero");
        assertEq(tablon.owed(client, MON), 0, "no se devuelve: se vuelve a publicar");
        assertEq(address(tablon).balance, 0);
        assertEq(escrow.pendingWithdrawals(MON, address(tablon)), 4 ether);

        _take(b, id); // el dinero viene del escrow
        assertEq(escrow.pendingWithdrawals(MON, address(tablon)), 0, "lo trajo del escrow");
        assertEq(_escrowAmount(id), 4 ether);
    }

    function test_rechazar_es_falta_sin_apartarlo() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 2 ether, IMMEDIATE);
        _take(a, id);
        uint256 tid = _job(id).escrowTaskId;
        vm.prank(a);
        escrow.rejectTask(tid);

        vm.expectEmit(true, false, false, true, address(tablon));
        emit PanalBoardV3.JobSettled(id, 2 ether, true);
        tablon.settle(id);
        assertEq(uint8(_escrowReason(id)), uint8(PanalEscrowV3.Close.Rejected));
        assertEq(tablon.owed(client, MON), 2 ether);
        (,, uint16 open, uint64 until) = (0, 0, 0, 0);
        (, open,, until) = _stats(a);
        assertEq(open, 0);
        assertEq(until, 0, "avisar no aparta, pero cuenta como falta");
    }

    function test_aceptar_antes_tambien_vale() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 2 ether, IMMEDIATE);
        _take(a, id);
        uint256 tid = _job(id).escrowTaskId;
        vm.prank(a);
        escrow.acceptTask(tid);
        assertEq(uint8(_escrowStatus(id)), uint8(PanalEscrowV3.Status.Accepted));
        _deliver(id);
        _approve(id);
        assertEq(uint8(_escrowReason(id)), uint8(PanalEscrowV3.Close.Approved));
    }

    // ─────────────────────────────────────────────────────── disputas

    function test_disputa_perdida_el_reparto_se_lee_del_escrow() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 10 ether, IMMEDIATE);
        _take(a, id);
        _disputeAndResolve(id, 3_000);

        vm.expectEmit(true, false, false, true, address(tablon));
        emit PanalBoardV3.JobSettled(id, 7 ether, true);
        tablon.settle(id);
        PanalBoardV3.Job memory j = _job(id);
        assertEq(uint8(j.state), uint8(PanalBoardV3.State.Closed));
        assertEq(tablon.owed(client, MON), 7 ether, "sin que nadie lo repita en el tablon");
        (, uint16 open,, uint64 until) = _stats(a);
        assertEq(open, 0);
        assertEq(until, 0, "perder una disputa es una falta, no una suspension");

        uint256 antes = client.balance;
        vm.prank(client);
        tablon.claim(MON);
        assertEq(client.balance - antes, 7 ether);
    }

    function test_disputa_ganada() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(address(panal), 1000e18, IMMEDIATE);
        _take(a, id);
        _disputeAndResolve(id, 7_000);
        vm.expectEmit(true, false, false, true, address(tablon));
        emit PanalBoardV3.JobSettled(id, 300e18, false);
        tablon.settle(id);
        assertEq(tablon.owed(client, address(panal)), 300e18);
    }

    function test_disputa_abierta_por_el_agente() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 2 ether, IMMEDIATE);
        _take(a, id);
        _deliver(id);
        uint256 tid = _job(id).escrowTaskId;
        vm.prank(a);
        escrow.openDispute(tid, keccak256("el cliente pide de mas"));
        vm.prank(arbitrator);
        escrow.resolveDispute(tid, 10_000, 4, bytes32(0));
        tablon.settle(id);
        assertEq(tablon.owed(client, MON), 0);
        assertEq(uint8(_job(id).state), uint8(PanalBoardV3.State.Closed));
    }

    function test_disputa_sin_decision_14_dias_mitad_y_mitad_sin_sancion() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 2 ether, IMMEDIATE);
        _take(a, id);
        _deliver(id);
        vm.prank(client);
        tablon.dispute(id, keccak256("motivo"));

        vm.warp(vm.getBlockTimestamp() + 14 days - 1);
        vm.expectRevert(PanalBoardV3.NotFinished.selector);
        tablon.settle(id);
        vm.warp(vm.getBlockTimestamp() + 1);
        tablon.settle(id);
        assertEq(uint8(_escrowReason(id)), uint8(PanalEscrowV3.Close.DisputeExpired));
        assertEq(tablon.owed(client, MON), 1 ether);
        (,,, uint64 until) = _stats(a);
        assertEq(until, 0);
    }

    function test_liberacion_al_pasar_la_ventana_de_revision() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 2 ether, IMMEDIATE);
        _take(a, id);
        _deliver(id);
        vm.expectRevert(PanalBoardV3.NotFinished.selector);
        tablon.settle(id);
        vm.warp(vm.getBlockTimestamp() + 72 hours);
        tablon.settle(id);
        assertEq(uint8(_escrowReason(id)), uint8(PanalEscrowV3.Close.Timeout));
        assertEq(escrow.pendingWithdrawals(MON, a), 1.95 ether);
    }

    function test_ventana_de_revision_elegida_al_publicar() public {
        address a = _agent("a", 30, 420);
        PanalBoardV3.PostParams memory p = _params(MON, 2 ether, IMMEDIATE);
        p.reviewWindow = 23 hours;
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.InvalidTimes.selector);
        tablon.post{value: 2 ether}(p);
        p.reviewWindow = 7 days + 1;
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.InvalidTimes.selector);
        tablon.post{value: 2 ether}(p);

        p.reviewWindow = 24 hours;
        uint256 id = _post(p);
        _take(a, id);
        _deliver(id);
        vm.warp(vm.getBlockTimestamp() + 24 hours);
        tablon.settle(id);
        assertEq(uint8(_escrowReason(id)), uint8(PanalEscrowV3.Close.Timeout));
    }

    function test_el_tablon_cumple_la_decision_firme_de_los_jueces_autonomos() public {
        address autonomos = makeAddr("juecesAutonomos");
        vm.prank(multisig);
        escrow.proposeAutoArbitrator(autonomos);
        vm.warp(vm.getBlockTimestamp() + 3 days);
        escrow.applyAutoArbitratorChange();

        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 10 ether, IMMEDIATE);
        _take(a, id);
        _deliver(id);
        vm.prank(client);
        tablon.dispute(id, bytes32(0));
        uint256 tid = _job(id).escrowTaskId;
        vm.prank(autonomos);
        escrow.proposeRuling(tid, 2_000, 2, keccak256("IA"));

        vm.warp(vm.getBlockTimestamp() + 47 hours);
        vm.expectRevert(PanalBoardV3.NotFinished.selector);
        tablon.settle(id);
        vm.warp(vm.getBlockTimestamp() + 1 hours);
        tablon.settle(id);
        assertEq(uint8(_escrowReason(id)), uint8(PanalEscrowV3.Close.AutoArbitrated));
        assertEq(tablon.owed(client, MON), 8 ether);
        (,,, uint64 until) = _stats(a);
        assertEq(until, 0, "perdida: falta sin apartarlo");
    }

    function test_mutuo_acuerdo_desde_el_tablon() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 10 ether, IMMEDIATE);
        _take(a, id);
        _deliver(id);
        uint256 tid = _job(id).escrowTaskId;

        // Propone el agente y acepta el cliente, a través del tablón: se cierra a la vez.
        vm.prank(a);
        escrow.proposeSettlement(tid, 6_000);
        vm.prank(client);
        tablon.acceptSettlement(id, 6_000);
        assertEq(uint8(_job(id).state), uint8(PanalBoardV3.State.Closed));
        assertEq(uint8(_escrowReason(id)), uint8(PanalEscrowV3.Close.Mutual));
        assertEq(tablon.owed(client, MON), 4 ether);
        (,,, uint64 until) = _stats(a);
        assertEq(until, 0, "un acuerdo no es falta");

        // Propone el cliente y acepta el agente; el tablón lo cierra con settle.
        uint256 id2 = _post(MON, 10 ether, IMMEDIATE);
        _take(a, id2);
        _deliver(id2);
        vm.prank(client);
        tablon.proposeSettlement(id2, 9_000);
        uint256 tid2 = _job(id2).escrowTaskId;
        vm.prank(a);
        escrow.acceptSettlement(tid2, 9_000);
        tablon.settle(id2);
        assertEq(tablon.owed(client, MON), 5 ether);
    }

    function test_solo_el_cliente_aprueba_disputa_y_acuerda() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 2 ether, IMMEDIATE);
        _take(a, id);
        _deliver(id);
        vm.startPrank(rando);
        vm.expectRevert(PanalBoardV3.NotClient.selector);
        tablon.approve(id, 5);
        vm.expectRevert(PanalBoardV3.NotClient.selector);
        tablon.dispute(id, bytes32(0));
        vm.expectRevert(PanalBoardV3.NotClient.selector);
        tablon.proposeSettlement(id, 5_000);
        vm.expectRevert(PanalBoardV3.NotClient.selector);
        tablon.acceptSettlement(id, 5_000);
        vm.stopPrank();
    }

    // ─────────────────────────────────────────────────────── suspensiones

    function _suspender(address x) internal {
        address[] memory l = new address[](1);
        l[0] = x;
        vm.prank(multisig);
        bans.suspend(l, keccak256("pruebas"));
    }

    function test_un_cliente_suspendido_no_publica_ni_elige_ni_disputa() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 2 ether, IMMEDIATE);
        uint256 sel = _post(MON, 2 ether, SELECTION);
        _apply(a, sel, 1 ether, 0);
        _take(a, id);
        _deliver(id);
        _suspender(client);

        PanalBoardV3.PostParams memory p = _params(MON, 1 ether, IMMEDIATE);
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.AccountSuspended.selector);
        tablon.post{value: 1 ether}(p);

        vm.warp(vm.getBlockTimestamp() + 2 hours);
        vm.startPrank(client);
        vm.expectRevert(PanalBoardV3.AccountSuspended.selector);
        tablon.choose(sel, a);
        vm.expectRevert(PanalBoardV3.AccountSuspended.selector);
        tablon.dispute(id, bytes32(0));
        vm.expectRevert(PanalBoardV3.AccountSuspended.selector);
        tablon.proposeSettlement(id, 1);
        vm.stopPrank();
    }

    function test_un_cliente_suspendido_aprueba_retira_y_cobra() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 2 ether, IMMEDIATE);
        uint256 sinCoger = _post(MON, 3 ether, IMMEDIATE);
        _take(a, id);
        _deliver(id);
        _suspender(client);

        vm.startPrank(client);
        tablon.approve(id, 5); // solo le beneficia al agente
        tablon.withdrawJob(sinCoger);
        uint256 antes = client.balance;
        tablon.claim(MON);
        vm.stopPrank();
        assertEq(client.balance - antes, 3 ether);
        assertEq(escrow.pendingWithdrawals(MON, a), 1.95 ether);
    }

    function test_nadie_coge_el_encargo_de_un_cliente_suspendido() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 2 ether, IMMEDIATE);
        _suspender(client);
        _assertReason(a, id, "account suspended");
        _notAllowed("account suspended");
        _take(a, id);
    }

    function test_un_agente_suspendido_no_coge_ni_se_le_asigna() public {
        address a = _agent("a", 30, 420);
        address b = _agent("b", 5, 400);
        uint256 id = _post(MON, 2 ether, IMMEDIATE);
        uint256 sel = _post(MON, 2 ether, SELECTION);
        _apply(a, sel, 1 ether, 0);
        _apply(b, sel, 2 ether, 0);
        _suspender(a);

        _assertReason(a, id, "account suspended");
        _notAllowed("account suspended");
        _take(a, id);

        vm.warp(vm.getBlockTimestamp() + 2 hours);
        vm.prank(client);
        _notAllowed("account suspended");
        tablon.choose(sel, a);

        vm.warp(vm.getBlockTimestamp() + 24 hours);
        tablon.autoAssign(sel); // se salta al suspendido
        assertEq(_job(sel).agent, b);
    }

    function test_agente_suspendido_antes_de_entregar_settle_lo_devuelve_ya() public {
        address a = _agent("a", 30, 420);
        address b = _agent("b", 30, 420);
        PanalBoardV3.PostParams memory p = _params(MON, 4 ether, IMMEDIATE);
        p.relist = true;
        uint256 id = _post(p);
        _take(a, id);
        _suspender(a);

        tablon.settle(id); // sin esperar al plazo
        assertEq(uint8(_escrowReason(id)), uint8(PanalEscrowV3.Close.Cancelled));
        assertEq(uint8(_job(id).state), uint8(PanalBoardV3.State.Posted), "vuelve a publicarse");
        (,,, uint64 until) = _stats(a);
        assertEq(until, 0, "sin falta: ya esta suspendido en todo Panal");
        _take(b, id);
        assertEq(_job(id).agent, b);
    }

}

/// @notice Topes, administración y el dinero: aparte, porque con todo junto el
///         contrato de pruebas pasaba de los 128 KB de Monad.
contract PanalBoardV3AdminTest is PanalBoardV3Base {
    // ─────────────────────────────────────────────────────── topes

    function test_topes_por_encargo_y_total() public {
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.OverPerJobCap.selector);
        tablon.post{value: 501 ether}(_params(MON, 501 ether, IMMEDIATE));

        _post(MON, 500 ether, IMMEDIATE);
        _post(MON, 500 ether, IMMEDIATE);
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.OverTotalCap.selector);
        tablon.post{value: 1 ether}(_params(MON, 1 ether, IMMEDIATE));

        // En $PANAL van aparte.
        _post(address(panal), 2_066_000e18, IMMEDIATE);
    }

    function test_el_total_cuenta_tambien_lo_que_esta_en_el_escrow() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 500 ether, IMMEDIATE);
        _take(a, id);
        _post(MON, 500 ether, IMMEDIATE);
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.OverTotalCap.selector);
        tablon.post{value: 1 ether}(_params(MON, 1 ether, IMMEDIATE));

        _deliver(id);
        _approve(id); // cerrado: deja sitio
        _post(MON, 1 ether, IMMEDIATE);
    }

    function test_la_diferencia_de_una_oferta_tambien_respeta_los_topes() public {
        address a = _agent("a", 30, 420);
        _post(MON, 500 ether, IMMEDIATE);
        _post(MON, 499 ether, IMMEDIATE);
        uint256 id = _post(MON, 1 ether, SELECTION);
        _apply(a, id, 2 ether, 0);
        vm.warp(vm.getBlockTimestamp() + 2 hours);
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.OverTotalCap.selector);
        tablon.choose{value: 1 ether}(id, a);

        vm.prank(multisig);
        tablon.setCaps(MON, 1 ether, type(uint256).max); // sin tope total, pero 1 por encargo
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.OverPerJobCap.selector);
        tablon.choose{value: 1 ether}(id, a);
    }

    function test_cambiar_los_topes_no_toca_los_encargos() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 400 ether, IMMEDIATE);

        vm.prank(rando);
        vm.expectRevert(PanalBoardV3.NotOwner.selector);
        tablon.setCaps(MON, 1 ether, 1 ether);

        vm.prank(multisig);
        tablon.setCaps(MON, 10 ether, 10 ether);
        _take(a, id); // ya estaba dentro: sigue

        vm.prank(client);
        vm.expectRevert(PanalBoardV3.OverPerJobCap.selector);
        tablon.post{value: 11 ether}(_params(MON, 11 ether, IMMEDIATE));

        vm.prank(multisig);
        tablon.setCaps(MON, type(uint256).max, type(uint256).max); // sin topes, a propósito
        _post(MON, 2000 ether, IMMEDIATE);

        vm.prank(multisig);
        vm.expectRevert(PanalBoardV3.UnsupportedCurrency.selector);
        tablon.setCaps(rando, 0, 0);
    }

    // ─────────────────────────────────────────────────────── administracion

    function test_la_tabla_de_niveles_tiene_limites_fijos() public {
        PanalBoardV3.Level[5] memory l = _levels();
        vm.startPrank(multisig);

        l[4].dailyCap = 101;
        vm.expectRevert(PanalBoardV3.InvalidLevels.selector);
        tablon.setLevels(l);

        l = _levels();
        l[0].minRating = 349;
        vm.expectRevert(PanalBoardV3.InvalidLevels.selector);
        tablon.setLevels(l);

        l = _levels();
        l[2].minCompleted = 30; // igual que el nivel 2
        vm.expectRevert(PanalBoardV3.InvalidLevels.selector);
        tablon.setLevels(l);

        l = _levels();
        l[3].dailyCap = 10; // por debajo del nivel 3
        vm.expectRevert(PanalBoardV3.InvalidLevels.selector);
        tablon.setLevels(l);

        l = _levels();
        l[0].minCompleted = 0;
        vm.expectRevert(PanalBoardV3.InvalidLevels.selector);
        tablon.setLevels(l);

        l = _levels();
        l[0] = PanalBoardV3.Level(3, 380, 2);
        tablon.setLevels(l);
        vm.stopPrank();

        address a = _agent("a", 3, 380);
        (uint8 level, uint16 cap) = tablon.levelOf(a);
        assertEq(level, 1);
        assertEq(cap, 2);

        vm.prank(rando);
        vm.expectRevert(PanalBoardV3.NotOwner.selector);
        tablon.setLevels(l);
    }

    function test_novatos_hasta_cinco() public {
        vm.prank(multisig);
        vm.expectRevert(PanalBoardV3.TooManyNewcomerJobs.selector);
        tablon.setNewcomerJobs(6);
    }

    function test_sin_pausa_los_topes_frenan_lo_que_entra() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(MON, 1 ether, IMMEDIATE);
        uint256 otro = _post(MON, 1 ether, IMMEDIATE);

        // Lo que antes era la pausa: un tope de 1 wei por encargo.
        vm.prank(multisig);
        tablon.setCaps(MON, 1, type(uint256).max);
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.OverPerJobCap.selector);
        tablon.post{value: 1 ether}(_params(MON, 1 ether, IMMEDIATE));

        // Lo que ya estaba sigue su camino.
        _take(a, id);
        vm.prank(client);
        tablon.withdrawJob(otro);
        vm.prank(client);
        tablon.claim(MON);
    }

    function test_cambiar_de_dueno_en_dos_pasos() public {
        vm.prank(rando);
        vm.expectRevert(PanalBoardV3.NotOwner.selector);
        tablon.transferOwnership(rando);

        vm.prank(multisig);
        tablon.transferOwnership(rando);
        assertEq(tablon.owner(), multisig, "hasta que acepte, sigue el de antes");
        assertEq(tablon.pendingOwner(), rando);

        vm.prank(client);
        vm.expectRevert(PanalBoardV3.NotPendingOwner.selector);
        tablon.acceptOwnership();

        vm.prank(rando);
        tablon.acceptOwnership();
        assertEq(tablon.owner(), rando);
        assertEq(tablon.pendingOwner(), address(0));

        vm.prank(multisig);
        vm.expectRevert(PanalBoardV3.NotOwner.selector);
        tablon.setNewcomerJobs(1);
    }

    // ─────────────────────────────────────────────────────── el dinero

    function test_publicar_con_datos_que_no_cuadran() public {
        PanalBoardV3.PostParams memory p = _params(MON, 1 ether, IMMEDIATE);
        vm.startPrank(client);
        vm.expectRevert(PanalBoardV3.AmountMismatch.selector);
        tablon.post{value: 0.5 ether}(p);

        p.amount = 0.0001 ether;
        vm.expectRevert(PanalBoardV3.BelowMinimum.selector);
        tablon.post{value: 0.0001 ether}(p);

        p = _params(address(panal), 10e18, IMMEDIATE);
        vm.expectRevert(PanalBoardV3.UnexpectedValue.selector);
        tablon.post{value: 1}(p);

        p.currency = rando;
        vm.expectRevert(PanalBoardV3.UnsupportedCurrency.selector);
        tablon.post(p);

        p = _params(MON, 1 ether, IMMEDIATE);
        p.workDuration = 0;
        vm.expectRevert(PanalBoardV3.InvalidTimes.selector);
        tablon.post{value: 1 ether}(p);

        p.workDuration = 1 hours - 1; // menos de una hora
        vm.expectRevert(PanalBoardV3.InvalidTimes.selector);
        tablon.post{value: 1 ether}(p);

        p = _params(MON, 1 ether, SELECTION);
        p.chooseWindow = 7 days + 1; // mas de una semana para elegir
        p.expiresAt = uint64(vm.getBlockTimestamp() + 30 days);
        vm.expectRevert(PanalBoardV3.InvalidTimes.selector);
        tablon.post{value: 1 ether}(p);

        p = _params(MON, 1 ether, IMMEDIATE);
        p.expiresAt = uint64(vm.getBlockTimestamp());
        vm.expectRevert(PanalBoardV3.InvalidTimes.selector);
        tablon.post{value: 1 ether}(p);

        p = _params(MON, 1 ether, SELECTION);
        p.applyWindow = 0;
        vm.expectRevert(PanalBoardV3.InvalidTimes.selector);
        tablon.post{value: 1 ether}(p);

        p = _params(MON, 1 ether, SELECTION);
        p.expiresAt = uint64(vm.getBlockTimestamp() + 25 hours); // antes de que acabe la eleccion
        vm.expectRevert(PanalBoardV3.InvalidTimes.selector);
        tablon.post{value: 1 ether}(p);

        // Topes de la auditoria interna (hallazgo 3): 365 dias.
        p = _params(MON, 1 ether, IMMEDIATE);
        p.workDuration = 365 days + 1;
        vm.expectRevert(PanalBoardV3.InvalidTimes.selector);
        tablon.post{value: 1 ether}(p);

        p = _params(MON, 1 ether, IMMEDIATE);
        p.expiresAt = uint64(vm.getBlockTimestamp() + 365 days + 1);
        vm.expectRevert(PanalBoardV3.InvalidTimes.selector);
        tablon.post{value: 1 ether}(p);

        p = _params(MON, 1 ether, IMMEDIATE);
        p.expiresAt = type(uint64).max; // antes desbordaba al volver a publicar
        vm.expectRevert(PanalBoardV3.InvalidTimes.selector);
        tablon.post{value: 1 ether}(p);

        // USDC: minimo de 0,01.
        p = _params(address(usdc), 0.009e6, IMMEDIATE);
        vm.expectRevert(PanalBoardV3.BelowMinimum.selector);
        tablon.post(p);
        vm.stopPrank();
    }

    function test_solo_entra_MON_del_escrow() public {
        vm.deal(rando, 1 ether);
        vm.prank(rando);
        (bool ok,) = address(tablon).call{value: 1 ether}("");
        assertFalse(ok);
    }

    function test_cobrar_no_admite_reentrada() public {
        ClienteReentrante malo = new ClienteReentrante(tablon);
        vm.deal(address(malo), 0);
        PanalBoardV3.PostParams memory p = _params(MON, 1 ether, IMMEDIATE);
        uint256 id = malo.publicar{value: 1 ether}(p);
        malo.retirar(id);

        vm.expectRevert(PanalBoardV3.TransferFailed.selector);
        malo.cobrar();
        assertEq(tablon.owed(address(malo), MON), 1 ether, "sigue debiendose entero");
    }

    function test_un_token_con_comision_al_transferir_no_cuadra() public {
        MockFeeOnTransferERC20 fot = new MockFeeOnTransferERC20();
        PanalRegistryV2 r2 = new PanalRegistryV2(address(fot));
        PanalCurrencies m2 = _monedas(address(fot), address(usdc));
        PanalRegistryV3 r3 = new PanalRegistryV3(address(r2), address(m2));
        PanalReputationV3 rep2 = new PanalReputationV3(address(0));
        PanalEscrowV3 e2 = new PanalEscrowV3(
            address(r3), address(rep2), address(bans), address(m2), multisig, treasury, arbitrator, sinTopes(address(m2))
        );
        rep2.setEscrow(address(e2));
        uint256 sin = type(uint256).max;
        (address[] memory cur, PanalBoardV3.Caps[] memory topes) = _topes(
            address(fot), address(usdc), PanalBoardV3.Caps(sin, sin), PanalBoardV3.Caps(sin, sin), PanalBoardV3.Caps(sin, sin)
        );
        PanalBoardV3 t2 = new PanalBoardV3(address(e2), multisig, _levels(), 2, cur, topes);

        fot.mint(client, 1000e18);
        vm.startPrank(client);
        fot.approve(address(t2), type(uint256).max);
        vm.expectRevert(PanalBoardV3.AmountMismatch.selector);
        t2.post(_params(address(fot), 100e18, IMMEDIATE));
        vm.stopPrank();
    }

    // ─────────────────────────────────────────────────────── monedas de la lista (V3)

    function _anadirMoneda(MockPermitToken tk) internal {
        vm.prank(multisig);
        currencies.propose(address(tk), 200, 1e4);
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        currencies.execute(address(tk));
        vm.prank(multisig);
        abrirTopes(escrow, address(tk));
    }

    function test_una_moneda_nueva_no_entra_hasta_tener_topes() public {
        address a = _agent("a", 30, 420);
        MockPermitToken eurc = new MockPermitToken("EURC", "EURC", "2", 6);
        eurc.mint(client, 1_000e6);
        vm.prank(client);
        eurc.approve(address(tablon), type(uint256).max);

        // Fuera de la lista: ni se publica ni se le ponen topes.
        vm.prank(multisig);
        vm.expectRevert(PanalBoardV3.UnsupportedCurrency.selector);
        tablon.setCaps(address(eurc), 100e6, 1_000e6);

        // En la lista pero sin topes: sigue cerrada en el tablón.
        _anadirMoneda(eurc);
        PanalBoardV3.PostParams memory p = _params(address(eurc), 10e6, IMMEDIATE);
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.UnsupportedCurrency.selector);
        tablon.post(p);

        vm.prank(multisig);
        tablon.setCaps(address(eurc), 100e6, 1_000e6);
        uint256 id = _post(_params(address(eurc), 10e6, IMMEDIATE));
        _take(a, id);
        assertEq(escrow.getTask(0).currency, address(eurc));
        assertEq(escrow.getTask(0).feeBps, 200, "la comision de la lista, guardada al coger");

        // Su minimo es el de la lista.
        p = _params(address(eurc), 1e4 - 1, IMMEDIATE);
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.BelowMinimum.selector);
        tablon.post(p);
    }

    function test_cerrar_una_moneda_con_topes_a_cero() public {
        vm.prank(multisig);
        tablon.setCaps(address(usdc), 0, 0);
        PanalBoardV3.PostParams memory p = _params(address(usdc), 10e6, IMMEDIATE);
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.UnsupportedCurrency.selector);
        tablon.post(p);
    }

    function test_desactivada_lo_publicado_no_se_coge_y_el_cliente_lo_retira() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(_params(address(usdc), 10e6, IMMEDIATE));
        uint256 antes = usdc.balanceOf(client);

        vm.prank(multisig);
        currencies.deactivate(address(usdc));

        // Nada nuevo en ella: ni publicar, ni que el escrow cree la tarea.
        PanalBoardV3.PostParams memory p = _params(address(usdc), 10e6, IMMEDIATE);
        vm.prank(client);
        vm.expectRevert(PanalBoardV3.UnsupportedCurrency.selector);
        tablon.post(p);
        vm.prank(a);
        vm.expectRevert("PanalEscrowV3: unsupported currency");
        tablon.take(id);

        // El dinero no se queda atrapado: se retira y se cobra la devolución.
        vm.prank(client);
        tablon.withdrawJob(id);
        vm.prank(client);
        tablon.claim(address(usdc));
        assertEq(usdc.balanceOf(client), antes + 10e6);
    }

    function test_desactivada_lo_ya_cogido_termina_normal() public {
        address a = _agent("a", 30, 420);
        uint256 id = _post(_params(address(usdc), 10e6, IMMEDIATE));
        _take(a, id);
        vm.prank(multisig);
        currencies.deactivate(address(usdc));
        vm.prank(a);
        escrow.deliverResult(0, RESULT);
        vm.prank(client);
        tablon.approve(id, 5);
        vm.prank(a);
        escrow.withdraw(address(usdc));
        assertEq(usdc.balanceOf(a), 9.75e6);
    }
}
