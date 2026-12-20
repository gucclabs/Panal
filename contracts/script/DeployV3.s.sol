// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "../src/v3/PanalCurrencies.sol";
import "../src/v3/PanalRegistryV3.sol";
import "../src/v3/PanalEscrowV3.sol";
import "../src/v3/PanalBoardV3.sol";
import "../src/v3/PanalPricesV3.sol";
import "../src/v3/PanalNamesV2.sol";
import "../src/v3/PanalReputationV3.sol";

/// @notice Lo que se copia del escrow v2.5 de mainnet: mínimos y comisiones.
interface IEscrowV2_5Config {
    function MIN_AMOUNT_NATIVE() external view returns (uint256);
    function MIN_AMOUNT_PANAL() external view returns (uint256);
    function MIN_AMOUNT_USDC() external view returns (uint256);
    function FEE_BPS() external view returns (uint256);
    function FEE_BPS_PANAL() external view returns (uint256);
    function PANAL_TOKEN() external view returns (address);
    function USDC_TOKEN() external view returns (address);
    function getTaskCount() external view returns (uint256);
}

/// @notice Lo que se copia del tablón v2.5 de mainnet: niveles, novatos y topes.
interface ITablonV2_5Config {
    function levels(uint256 i) external view returns (uint32 minCompleted, uint16 minRating, uint16 dailyCap);
    function newcomerJobs() external view returns (uint8);
    function caps(address currency) external view returns (uint256 perJob, uint256 total);
    function jobCount() external view returns (uint256);
}

/// @notice Lo que se lee del PanalNames de hoy: su configuración y cada nombre.
interface INamesV1 {
    function PANAL() external view returns (address);
    function TOPE_CORTO() external view returns (uint256);
    function TOPE_MEDIO() external view returns (uint256);
    function TOPE_LARGO() external view returns (uint256);
    function tarifaCorto() external view returns (uint256);
    function tarifaMedio() external view returns (uint256);
    function tarifaLargo() external view returns (uint256);
    function comisionBps() external view returns (uint256);
    function fichaDe(string calldata nombre)
        external
        view
        returns (address dueno, uint64 desde, uint256 precio, bool transferible);
    function resolver(string calldata nombre) external view returns (address);
}

/// @notice El precio de MON/USD de Pyth en Monad (el mismo que usa el SDK).
interface IPythPrecio {
    struct Price {
        int64 price;
        uint64 conf;
        int32 expo;
        uint256 publishTime;
    }

    function getPriceUnsafe(bytes32 id) external view returns (Price memory);
}

interface IBansOwner {
    function owner() external view returns (address);
}

/// @notice Despliega Panal V3 en este orden:
///
///   1. PanalCurrencies: MON, $PANAL y USDC con los mínimos y comisiones del
///      escrow v2.5 de mainnet. Dueño: el multisig dueño.
///   2. PanalRegistryV3, que lee el registro V2.
///   3. PanalReputationV3 (instancia nueva), que suma la reputación v2.
///   4. PanalEscrowV3: dueño y tesorería el multisig dueño, árbitro los jueces,
///      PanalBans de siempre y sin jueces autónomos (se añaden con 3 días).
///   5. reputation.setEscrow(escrow): la reputación queda cerrada para siempre.
///   6. PanalPricesV3.
///   7. PanalBoardV3 con los niveles y novatos del tablón v2.5, y topes de
///      1.000 $ por encargo y 10.000 $ en total en las tres monedas.
///   8. PanalNamesV2 con la configuración del PanalNames de hoy, el multisig
///      dueño como dueño y tesorería, los 27 reservados de siempre y los
///      nombres de hoy MIGRADOS con su dueño y su fecha.
///
/// Comprueba antes que el v2.5 siga vacío (si no, se para) y que ningún nombre
/// esté en venta. Quien despliega no se queda con ningún poder.
///
///   forge script script/DeployV3.s.sol --rpc-url https://rpc.monad.xyz \
///     --account panal-desplegador --password-file <archivo> --disable-code-size-limit [--broadcast]
///
/// Sin --broadcast solo simula. Los valores por defecto son los de Monad mainnet,
/// comprobados el 24-nov-2026; cada uno se puede cambiar con su variable.
contract DeployV3 is Script {
    address constant PYTH = 0x2880aB155794e7179c9eE2e38200202908C17B43;
    bytes32 constant PYTH_MON_USD = 0x31491744e2dbf6df7fcf4ac0820d18a609b49076d45066d3568424e62f686cd1;
    uint256 constant PRECIO_MAX_EDAD = 1 hours;
    /// @notice Los topes del tablón en dólares (decidido el 25-nov-2026): con el
    ///         tope total del v2.5 (~12 $), bloquear las publicaciones nuevas de
    ///         una moneda llenándolo costaba casi nada.
    uint256 constant USD_POR_ENCARGO = 1_000;
    uint256 constant USD_TOTAL = 10_000;

    struct Fuera {
        address registryV2;
        address reputationV2;
        address bans;
        address owner;
        address treasury;
        address arbitrator;
        address panal;
        address usdc;
        address escrowV2_5;
        address tablonV2_5;
        address namesV1;
    }

    struct Desplegado {
        PanalCurrencies currencies;
        PanalRegistryV3 registry;
        PanalReputationV3 reputation;
        PanalEscrowV3 escrow;
        PanalPricesV3 prices;
        PanalBoardV3 board;
        PanalNamesV2 names;
    }

    struct TablonConfig {
        PanalBoardV3.Level[5] levels;
        uint8 newcomerJobs;
        address[] currencies;
        PanalBoardV3.Caps[] caps;
    }

    function fuera() public view returns (Fuera memory f) {
        f.registryV2 = vm.envOr("REGISTRY_V2", 0x89a812BFb1c35fc814ef25a3E6Ca75068B16Ac51);
        f.reputationV2 = vm.envOr("REPUTATION_V2", 0xAa15923A93B7A2261D051F9F4302ca05e9a16701);
        f.bans = vm.envOr("BANS", 0xdA315187aA8bE2266a3bFfe6cdD876A1250A4638);
        f.owner = vm.envOr("OWNER", 0xd1AA9e0b6c4215740d464847210e5CCfDce7d7A1); // PanalMultisigV2
        f.treasury = vm.envOr("TREASURY", f.owner);
        f.arbitrator = vm.envOr("ARBITRATOR", 0xc384C1F5D6716571DA84329BeAaE6F064C6b1Fe0); // jueces
        f.panal = vm.envOr("PANAL_TOKEN", 0x2E2e44E7FA6178822D4397299F719e89d1a67777);
        f.usdc = vm.envOr("USDC_TOKEN", 0x754704Bc059F8C67012fEd69BC8A327a5aafb603);
        f.escrowV2_5 = vm.envOr("ESCROW_V2_5", 0x1800225eac5cEF7798e2A926AE243F2a4a42D440);
        f.tablonV2_5 = vm.envOr("TABLON_V2_5", 0x10aF8A30591Fcee56127692d7346476bc68CD656);
        f.namesV1 = vm.envOr("NAMES_V1", 0xc94a8107C87859cAd2E472e71BbE25c15cdD614A);
    }

    /// @dev Lo que tiene que ser cierto antes de gastar nada.
    function comprobarAntes(Fuera memory f) public view {
        require(f.owner.code.length > 0, "OWNER no es un contrato");
        (bool ok, bytes memory r) = f.owner.staticcall(abi.encodeWithSignature("REQUIRED()"));
        require(ok && r.length == 32 && abi.decode(r, (uint8)) == 2, "OWNER no es un multisig 2 de 3");
        require(IBansOwner(f.bans).owner() == f.owner, "PanalBans no es del multisig duenio");
        IEscrowV2_5Config e = IEscrowV2_5Config(f.escrowV2_5);
        require(e.PANAL_TOKEN() == f.panal && e.USDC_TOKEN() == f.usdc, "monedas distintas a las del v2.5");
        require(IRegistryV2Reader(f.registryV2).PANAL_TOKEN() == f.panal, "el registro V2 usa otro $PANAL");
        require(INamesV1(f.namesV1).PANAL() == f.panal, "los nombres usan otro $PANAL");
        // El V3 reemplaza al v2.5 porque está vacío: si ya no lo está, se piensa otra vez.
        require(e.getTaskCount() == 0, "el escrow v2.5 ya tiene tareas");
        require(ITablonV2_5Config(f.tablonV2_5).jobCount() == 0, "el tablon v2.5 ya tiene encargos");
    }

    /// @dev MON, $PANAL y USDC con los mínimos y comisiones del escrow v2.5.
    function _monedas(Fuera memory f)
        internal
        view
        returns (address[] memory t, uint16[] memory fees, uint128[] memory mins)
    {
        IEscrowV2_5Config e = IEscrowV2_5Config(f.escrowV2_5);
        t = new address[](3);
        (t[0], t[1], t[2]) = (address(0), f.panal, f.usdc);
        fees = new uint16[](3);
        (fees[0], fees[1], fees[2]) = (uint16(e.FEE_BPS()), uint16(e.FEE_BPS_PANAL()), uint16(e.FEE_BPS()));
        mins = new uint128[](3);
        (mins[0], mins[1], mins[2]) =
            (uint128(e.MIN_AMOUNT_NATIVE()), uint128(e.MIN_AMOUNT_PANAL()), uint128(e.MIN_AMOUNT_USDC()));
    }

    /// @dev Niveles y novatos del tablón v2.5. Topes de 1.000 $ por encargo y
    ///      10.000 $ en total (cambiables con TABLON_USD_POR_ENCARGO y
    ///      TABLON_USD_TOTAL): USDC exactos, MON al precio de Pyth de ese momento
    ///      (redondeado a la baja a MON enteros) y $PANAL con la misma proporción
    ///      $PANAL/MON que los topes del v2.5, porque $PANAL no tiene oráculo.
    function _tablonConfig(Fuera memory f) public view returns (TablonConfig memory c) {
        ITablonV2_5Config v = ITablonV2_5Config(f.tablonV2_5);
        for (uint256 i; i < 5; i++) {
            (uint32 completed, uint16 rating, uint16 daily) = v.levels(i);
            c.levels[i] = PanalBoardV3.Level(completed, rating, daily);
        }
        c.newcomerJobs = v.newcomerJobs();
        c.currencies = new address[](3);
        (c.currencies[0], c.currencies[1], c.currencies[2]) = (address(0), f.panal, f.usdc);
        c.caps = new PanalBoardV3.Caps[](3);
        uint256 usdEncargo = vm.envOr("TABLON_USD_POR_ENCARGO", USD_POR_ENCARGO);
        uint256 usdTotal = vm.envOr("TABLON_USD_TOTAL", USD_TOTAL);
        require(usdEncargo > 0 && usdTotal >= usdEncargo, "topes en dolares sin sentido");
        c.caps[2] = PanalBoardV3.Caps(usdEncargo * 1e6, usdTotal * 1e6);
        IPythPrecio.Price memory p = _precioMon();
        c.caps[0] = PanalBoardV3.Caps(_enMon(usdEncargo, p), _enMon(usdTotal, p));
        (uint256 panalEncargo, uint256 panalTotal) = v.caps(f.panal);
        (uint256 monEncargo, uint256 monTotal) = v.caps(address(0));
        require(monEncargo > 0 && monTotal > 0, "el v2.5 sin topes en MON");
        c.caps[1] = PanalBoardV3.Caps(
            (c.caps[0].perJob * panalEncargo) / monEncargo, (c.caps[0].total * panalTotal) / monTotal
        );
        for (uint256 i; i < 3; i++) {
            require(c.caps[i].perJob > 0 && c.caps[i].total >= c.caps[i].perJob, "topes sin sentido");
        }
    }

    /// @dev El precio de MON/USD de Pyth, si es reciente y preciso; si no, se para.
    function _precioMon() internal view returns (IPythPrecio.Price memory p) {
        p = IPythPrecio(vm.envOr("PYTH", PYTH)).getPriceUnsafe(PYTH_MON_USD);
        require(p.price > 0 && p.expo < 0 && p.expo >= -18, "precio de Pyth raro");
        require(p.publishTime + PRECIO_MAX_EDAD >= block.timestamp, "precio de Pyth de hace mas de 1 h");
        require(uint256(p.conf) * 100 <= uint256(uint64(p.price)), "precio de Pyth con mas de 1 % de margen");
    }

    /// @dev Dólares a MON (18 decimales), a la baja a MON enteros.
    function _enMon(uint256 usd, IPythPrecio.Price memory p) internal pure returns (uint256 v) {
        v = (usd * 1e18 * 10 ** uint256(uint32(-p.expo))) / uint256(uint64(p.price));
        v -= v % 1e18;
    }

    /// @dev Los nombres reclamados en el PanalNames de hoy (los 15 eventos
    ///      `Reclamado` hasta el 24-nov-2026; ninguno vendido, traspasado ni
    ///      liberado). Dueño y fecha se leen en el momento del despliegue.
    function _nombresDeHoy() internal pure returns (string[] memory n) {
        n = new string[](15);
        n[0] = "lint";
        n[1] = "parse";
        n[2] = "spec";
        n[3] = "lexpanal";
        n[4] = "i18n";
        n[5] = "audit";
        n[6] = "tukkeragent";
        n[7] = "lente";
        n[8] = "a56h";
        n[9] = "blaickrock";
        n[10] = "traza";
        n[11] = "draft";
        n[12] = "hexa";
        n[13] = "cik";
        n[14] = "agent-yarbox-mall";
    }

    function _migrados(Fuera memory f) internal view returns (PanalNamesV2.Migrado[] memory m) {
        string[] memory n = _nombresDeHoy();
        m = new PanalNamesV2.Migrado[](n.length);
        for (uint256 i; i < n.length; i++) {
            (address dueno, uint64 desde, uint256 precio,) = INamesV1(f.namesV1).fichaDe(n[i]);
            require(dueno != address(0), string.concat("nombre sin duenio: ", n[i]));
            // Migrar uno en venta lo sacaría de la venta sin avisar: mejor pararse.
            require(precio == 0, string.concat("nombre en venta: ", n[i]));
            m[i] = PanalNamesV2.Migrado(n[i], dueno, desde);
        }
    }

    function _namesConfig(Fuera memory f, address registry) internal view returns (PanalNamesV2.Config memory c) {
        INamesV1 v = INamesV1(f.namesV1);
        c.panal = f.panal;
        c.registry = registry;
        c.owner = f.owner;
        c.tesoreria = f.treasury;
        c.topes = [v.TOPE_CORTO(), v.TOPE_MEDIO(), v.TOPE_LARGO()];
        c.tarifas = [v.tarifaCorto(), v.tarifaMedio(), v.tarifaLargo()];
        c.comisionBps = v.comisionBps();
    }

    /// @dev Los 27 reservados del PanalNames de hoy, los mismos y en el mismo orden.
    function _reservados() internal pure returns (string[] memory r) {
        r = new string[](27);
        r[0] = "panal";
        r[1] = "panal-lat";
        r[2] = "soporte";
        r[3] = "suporte";
        r[4] = "support";
        r[5] = "podderzhka";
        r[6] = "sahayata";
        r[7] = "daam";
        r[8] = "zhichi";
        r[9] = "madad";
        r[10] = "oficial";
        r[11] = "official";
        r[12] = "officiel";
        r[13] = "ofitsialnyy";
        r[14] = "adhikarik";
        r[15] = "rasmi";
        r[16] = "ofisiyal";
        r[17] = "guanfang";
        r[18] = "sarkari";
        r[19] = "ayuda";
        r[20] = "ajuda";
        r[21] = "help";
        r[22] = "aide";
        r[23] = "pomoshch";
        r[24] = "musaada";
        r[25] = "sahajjo";
        r[26] = "bangzhu";
    }

    /// @notice Despliega con las direcciones de `f`. Público para que la prueba
    ///         contra el fork lo ejecute igual que el script.
    function desplegar(Fuera memory f) public returns (Desplegado memory d) {
        (address[] memory t, uint16[] memory fees, uint128[] memory mins) = _monedas(f);
        TablonConfig memory tc = _tablonConfig(f);
        PanalNamesV2.Migrado[] memory migrados = _migrados(f);

        d.currencies = new PanalCurrencies(f.owner, t, fees, mins);
        d.registry = new PanalRegistryV3(f.registryV2, address(d.currencies));
        d.reputation = new PanalReputationV3(f.reputationV2);
        d.escrow = new PanalEscrowV3(
            address(d.registry), address(d.reputation), f.bans, address(d.currencies), f.owner, f.treasury, f.arbitrator
        );
        d.reputation.setEscrow(address(d.escrow));
        d.prices = new PanalPricesV3(address(d.registry), f.bans, address(d.currencies), f.panal, f.usdc);
        d.board = new PanalBoardV3(address(d.escrow), f.owner, tc.levels, tc.newcomerJobs, tc.currencies, tc.caps);
        d.names = new PanalNamesV2(_namesConfig(f, address(d.registry)), _reservados(), migrados);
    }

    /// @dev Lo que tiene que ser cierto después.
    function comprobarDespues(Fuera memory f, Desplegado memory d) public view {
        require(d.currencies.owner() == f.owner && d.currencies.currencies().length == 3, "monedas mal");
        require(d.currencies.isActive(address(0)) && d.currencies.isActive(f.panal) && d.currencies.isActive(f.usdc), "monedas inactivas");
        require(d.currencies.decimalsOf(f.usdc) == 6, "USDC sin 6 decimales");
        require(address(d.registry.V2()) == f.registryV2, "registro sin V2");
        require(d.registry.getAgentCount() == IRegistryV2Reader(f.registryV2).getAgentCount(), "registro descuadrado");
        require(d.reputation.escrow() == address(d.escrow), "reputacion sin enlazar");
        require(address(d.reputation.previous()) == f.reputationV2, "reputacion sin la v2");
        require(d.escrow.owner() == f.owner && d.escrow.treasury() == f.treasury, "roles inesperados");
        require(d.escrow.arbitrator() == f.arbitrator && d.escrow.autoArbitrator() == address(0), "jueces inesperados");
        require(address(d.escrow.bans()) == f.bans && address(d.escrow.currencies()) == address(d.currencies), "escrow mal");
        require(address(d.escrow.registry()) == address(d.registry), "escrow sin el registro V3");
        require(d.board.owner() == f.owner && address(d.board.escrow()) == address(d.escrow), "tablon sin enlazar");
        require(address(d.board.currencies()) == address(d.currencies), "tablon sin la lista");
        (uint256 usdcEncargo, uint256 usdcTotal) = d.board.caps(f.usdc);
        require(usdcEncargo == vm.envOr("TABLON_USD_POR_ENCARGO", USD_POR_ENCARGO) * 1e6, "tope USDC por encargo");
        require(usdcTotal == vm.envOr("TABLON_USD_TOTAL", USD_TOTAL) * 1e6, "tope USDC total");
        require(address(d.prices.REGISTRY()) == address(d.registry), "precios sin el registro V3");
        require(d.names.owner() == f.owner && address(d.names.REGISTRY()) == address(d.registry), "nombres mal");
        string[] memory n = _nombresDeHoy();
        for (uint256 i; i < n.length; i++) {
            require(d.names.resolver(n[i]) == INamesV1(f.namesV1).resolver(n[i]), string.concat("nombre sin migrar: ", n[i]));
        }
        require(d.names.estaReservado("panal") && d.names.estaReservado("bangzhu"), "reservados mal");
    }

    function run() external {
        Fuera memory f = fuera();
        comprobarAntes(f);

        uint256 clave = vm.envOr("PRIVATE_KEY", uint256(0));
        if (clave != 0) vm.startBroadcast(clave);
        else vm.startBroadcast();
        Desplegado memory d = desplegar(f);
        vm.stopBroadcast();

        comprobarDespues(f, d);

        console.log("PanalCurrencies:     ", address(d.currencies));
        console.log("PanalRegistryV3:     ", address(d.registry));
        console.log("PanalReputationV3:   ", address(d.reputation));
        console.log("PanalEscrowV3:       ", address(d.escrow));
        console.log("PanalPricesV3:       ", address(d.prices));
        console.log("PanalBoardV3:        ", address(d.board));
        console.log("PanalNamesV2:        ", address(d.names));
        (uint256 topeEncargo, uint256 topeTotal) = d.board.caps(address(0));
        console.log("Topes MON (encargo, total, en MON):  ", topeEncargo / 1e18, topeTotal / 1e18);
        (topeEncargo, topeTotal) = d.board.caps(f.panal);
        console.log("Topes $PANAL (encargo, total):       ", topeEncargo / 1e18, topeTotal / 1e18);
        (topeEncargo, topeTotal) = d.board.caps(f.usdc);
        console.log("Topes USDC (encargo, total):         ", topeEncargo / 1e6, topeTotal / 1e6);
        console.log("owner / treasury:    ", f.owner);
        console.log("arbitrator:          ", f.arbitrator);
    }
}
