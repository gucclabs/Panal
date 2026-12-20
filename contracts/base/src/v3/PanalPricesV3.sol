// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Lo que se usa del registro de agentes.
interface IPricesRegistryV3 {
    function isActiveAgent(address agent) external view returns (bool);
}

/// @notice Lo que se usa de la lista de suspendidos (PanalBans).
interface IPricesBansV3 {
    function isBanned(address account) external view returns (bool);
}

/// @notice Lo que se usa de la lista de monedas (PanalCurrencies).
interface IPricesCurrenciesV3 {
    function isActive(address token) external view returns (bool);
}

/// @title PanalPricesV3
/// @notice Lo que cobra cada agente en cada moneda de PanalCurrencies, además de
///         la de su registro.
///
/// ES PanalPrices (v2.5) CON DOS CAMBIOS:
///   - Las monedas salen de PanalCurrencies, no del código: una moneda nueva se
///     puede publicar en cuanto entra en la lista.
///   - Quién está activo lo dice el registro de agentes.
///
/// EN BASE, SIN $PANAL: las monedas son la nativa (ETH) y las de la lista.
/// `getAllPrices` devuelve las mismas tres listas que en Monad para que quien ya
/// las lee no cambie, pero la del medio va siempre vacía.
///
/// QUÉ GUARDA. Por agente y por moneda, una lista de hasta 8 precios, de menor a
/// mayor, en unidades enteras del token (USDC tiene 6 decimales: 2,50 USDC son
/// 2_500_000).
///   - Si el agente publica niveles en su ficha, el precio i es el de su nivel
///     i, en el orden en que el SDK los lee (de menor a mayor). Si el número de
///     precios no coincide con el de niveles, quien lee no debe usar la lista.
///   - Si no tiene niveles, la lista lleva un solo precio.
///   - Una lista vacía significa que no acepta esa moneda.
///
/// ES INFORMATIVO. El escrow no lo lee: el importe lo fija el cliente al
/// contratar. Tampoco comprueba los mínimos (están en PanalCurrencies y pueden
/// cambiar); eso lo avisa la interfaz.
///
/// SUSPENDIDOS Y CURRENCIES DESACTIVADAS. Una dirección suspendida no publica
/// precios, y en una moneda desactivada no se publica; en los dos casos se
/// puede vaciar la lista. `accepts` devuelve false en los dos.
///
/// SIN DUEÑO.
contract PanalPricesV3 {
    /// @notice Precios por moneda, como máximo. El mismo tope de niveles que lee el SDK.
    uint256 public constant MAX_PRICES = 8;

    IPricesRegistryV3 public immutable REGISTRY;
    IPricesBansV3 public immutable BANS;
    IPricesCurrenciesV3 public immutable CURRENCIES;
    /// @notice La moneda que devuelve `getAllPrices` además de la nativa. Se
    ///         mantiene por compatibilidad con quien ya lee las tres de golpe;
    ///         para cualquier otra, `getPrices`.
    address public immutable USDC_TOKEN;

    /// @dev agente => moneda => precios, de menor a mayor.
    mapping(address => mapping(address => uint128[])) private _prices;
    /// @notice Cuándo cambió por última vez cada lista.
    mapping(address => mapping(address => uint64)) public updatedAt;

    event PricesSet(address indexed agent, address indexed currency, uint128[] amounts);

    constructor(address registry_, address bans_, address currencies_, address usdcToken_) {
        require(
            registry_.code.length > 0 && bans_.code.length > 0 && currencies_.code.length > 0,
            "PanalPrices: not contracts"
        );
        require(usdcToken_.code.length > 0, "PanalPrices: token not contract");
        REGISTRY = IPricesRegistryV3(registry_);
        BANS = IPricesBansV3(bans_);
        CURRENCIES = IPricesCurrenciesV3(currencies_);
        USDC_TOKEN = usdcToken_;
    }

    /// @notice Publica (o vacía) la lista de precios del que llama en una moneda.
    function setPrices(address currency, uint128[] calldata amounts) external {
        require(amounts.length <= MAX_PRICES, "PanalPrices: too many prices");
        if (amounts.length > 0) {
            require(CURRENCIES.isActive(currency), "PanalPrices: unsupported currency");
            require(REGISTRY.isActiveAgent(msg.sender), "PanalPrices: not an active agent");
            require(!BANS.isBanned(msg.sender), "PanalPrices: suspended");
            for (uint256 i = 0; i < amounts.length; i++) {
                require(amounts[i] > 0, "PanalPrices: zero price");
                require(i == 0 || amounts[i] >= amounts[i - 1], "PanalPrices: not ascending");
            }
        }
        _prices[msg.sender][currency] = amounts;
        updatedAt[msg.sender][currency] = uint64(block.timestamp);
        emit PricesSet(msg.sender, currency, amounts);
    }

    function getPrices(address agent, address currency) external view returns (uint128[] memory) {
        return _prices[agent][currency];
    }

    /// @notice La moneda nativa, una lista vacía (el sitio de $PANAL en Monad) y
    ///         USDC, de una vez, como en Monad.
    function getAllPrices(address agent)
        external
        view
        returns (uint128[] memory native, uint128[] memory panal, uint128[] memory usdc)
    {
        return (_prices[agent][address(0)], panal, _prices[agent][USDC_TOKEN]);
    }

    /// @notice true si el agente publica precios en esa moneda, la moneda está
    ///         activa, el agente está activo y no está suspendido.
    function accepts(address agent, address currency) external view returns (bool) {
        return _prices[agent][currency].length > 0 && CURRENCIES.isActive(currency) && REGISTRY.isActiveAgent(agent)
            && !BANS.isBanned(agent);
    }
}
