// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IERC20DecimalsV3 {
    function decimals() external view returns (uint8);
}

/// @title PanalCurrencies
/// @notice Las monedas en que se trabaja en Panal V3: en cuáles se puede
///         contratar, registrar un precio o publicar en el tablón, con su
///         mínimo y su comisión. La leen el registro, el escrow, los precios y
///         el tablón V3.
///
/// POR QUÉ EXISTE. En el V2 y el v2.5 cada contrato llevaba sus monedas
/// escritas en el código: añadir una (GHO, EURC…) obligaba a redesplegar el
/// registro, el escrow, el tablón y los precios. Aquí la lista vive en un solo
/// sitio y la amplía el multisig dueño.
///
/// LAS REGLAS DEL DUEÑO, POR ESCRITO:
///   - Añadir una moneda o cambiar su mínimo o su comisión se PROPONE y se
///     ejecuta pasadas 48 horas, con un evento a la vista de todos. Cualquiera
///     puede ejecutarlo una vez cumplido el plazo.
///   - Desactivar una moneda es al instante: si un emisor congela o el token se
///     rompe, se corta en el acto. Reactivarla vuelve a pasar por las 48 h.
///   - Una moneda desactivada no empieza NADA nuevo, pero todo lo ya bloqueado
///     en ella termina normal: se entrega, se aprueba, se disputa y se retira.
///   - Nada de esta lista toca un encargo ya creado: el escrow guarda la
///     comisión en la tarea al crearla.
///   - La comisión nunca pasa de `MAX_FEE_BPS`, aunque el dueño lo pida.
///
/// LO QUE NO PUEDE COMPROBAR: que el código de un token sea honrado. Eso queda
/// en manos del multisig y de las 48 h de aviso. El escrow sigue con saldos
/// separados por moneda y `nonReentrant`: una moneda rota no toca otra.
contract PanalCurrencies {
    /// @notice El plazo entre proponer un cambio y poder ejecutarlo.
    uint256 public constant DELAY = 48 hours;
    /// @notice La comisión más alta que se puede fijar: 5 %. Hoy son 1,5 y 2,5.
    uint16 public constant MAX_FEE_BPS = 500;
    /// @notice Cuántas monedas puede llegar a tener la lista (acota los recorridos).
    uint256 public constant MAX_CURRENCIES = 16;

    struct Currency {
        bool listed;       // alguna vez entró en la lista (sale en `currencies()`)
        bool active;       // se puede empezar algo nuevo en ella
        uint8 decimals;
        uint16 feeBps;
        uint128 minAmount; // lo mínimo de un encargo, en sus unidades
    }

    struct Proposal {
        uint64 executableAt; // 0 = no hay propuesta
        uint16 feeBps;
        uint128 minAmount;
    }

    mapping(address => Currency) private _currencies;
    mapping(address => Proposal) public proposals;
    address[] private _list;

    address public owner;
    address public pendingOwner;

    event CurrencyProposed(address indexed token, uint16 feeBps, uint128 minAmount, uint64 executableAt);
    event ProposalCancelled(address indexed token);
    event CurrencySet(address indexed token, uint8 decimals, uint16 feeBps, uint128 minAmount);
    event CurrencyDeactivated(address indexed token);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    error NotOwner();
    error NotPendingOwner();
    error InvalidSetup();
    error InvalidCurrency();
    error InvalidFee();
    error InvalidMinimum();
    error NoProposal();
    error TooEarly();
    error TooManyCurrencies();
    error NotListed();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    /// @param owner_ el multisig dueño, desde el primer bloque.
    /// @param tokens las monedas con que nace la lista (address(0) = MON), sin espera.
    /// @param fees su comisión, en puntos básicos.
    /// @param minAmounts su mínimo por encargo, en sus unidades.
    constructor(address owner_, address[] memory tokens, uint16[] memory fees, uint128[] memory minAmounts) {
        if (owner_ == address(0) || tokens.length != fees.length || tokens.length != minAmounts.length) {
            revert InvalidSetup();
        }
        owner = owner_;
        emit OwnershipTransferred(address(0), owner_);
        for (uint256 i = 0; i < tokens.length; i++) {
            _set(tokens[i], fees[i], minAmounts[i]);
        }
    }

    // ─────────────────────────────────────────────────────────── lecturas

    /// @notice Todo lo de una moneda. `active` false si no está o está desactivada.
    function info(address token)
        external
        view
        returns (bool active, uint8 tokenDecimals, uint16 fee, uint128 minimum)
    {
        Currency storage c = _currencies[token];
        return (c.active, c.decimals, c.feeBps, c.minAmount);
    }

    /// @notice Si se puede empezar algo nuevo en esta moneda.
    function isActive(address token) external view returns (bool) {
        return _currencies[token].active;
    }

    /// @notice Si la moneda está o estuvo en la lista (aunque esté desactivada).
    function isListed(address token) external view returns (bool) {
        return _currencies[token].listed;
    }

    function feeBps(address token) external view returns (uint16) {
        return _currencies[token].feeBps;
    }

    function minAmount(address token) external view returns (uint128) {
        return _currencies[token].minAmount;
    }

    function decimalsOf(address token) external view returns (uint8) {
        return _currencies[token].decimals;
    }

    /// @notice Todas las que alguna vez entraron, en su orden. Para saber cuáles
    ///         están activas, `isActive` de cada una.
    function currencies() external view returns (address[] memory) {
        return _list;
    }

    // ─────────────────────────────────────────────────────────── el dueño

    /// @notice Propone añadir una moneda, reactivarla o cambiar su mínimo o su
    ///         comisión. Se ejecuta con `execute` pasadas 48 h. Una propuesta
    ///         nueva para la misma moneda sustituye a la anterior y vuelve a
    ///         empezar el plazo.
    function propose(address token, uint16 feeBps_, uint128 minAmount_) external onlyOwner {
        _check(token, feeBps_, minAmount_);
        if (!_currencies[token].listed && _list.length >= MAX_CURRENCIES) revert TooManyCurrencies();
        uint64 executableAt = uint64(block.timestamp + DELAY);
        proposals[token] = Proposal(executableAt, feeBps_, minAmount_);
        emit CurrencyProposed(token, feeBps_, minAmount_, executableAt);
    }

    /// @notice Retira una propuesta antes de que se ejecute.
    function cancel(address token) external onlyOwner {
        if (proposals[token].executableAt == 0) revert NoProposal();
        delete proposals[token];
        emit ProposalCancelled(token);
    }

    /// @notice Ejecuta una propuesta cumplido su plazo. Lo puede llamar cualquiera.
    function execute(address token) external {
        Proposal memory p = proposals[token];
        if (p.executableAt == 0) revert NoProposal();
        if (block.timestamp < p.executableAt) revert TooEarly();
        delete proposals[token];
        _set(token, p.feeBps, p.minAmount);
    }

    /// @notice Desactiva una moneda al instante: no empieza nada nuevo en ella.
    ///         Lo ya bloqueado termina normal. Cancela cualquier propuesta suya.
    function deactivate(address token) external onlyOwner {
        Currency storage c = _currencies[token];
        if (!c.listed) revert NotListed();
        c.active = false;
        delete proposals[token];
        emit CurrencyDeactivated(token);
    }

    /// @notice Primer paso: el nuevo dueño tiene que aceptar.
    function transferOwnership(address newOwner) external onlyOwner {
        pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    function acceptOwnership() external {
        if (msg.sender != pendingOwner || msg.sender == address(0)) revert NotPendingOwner();
        emit OwnershipTransferred(owner, msg.sender);
        owner = msg.sender;
        pendingOwner = address(0);
    }

    // ─────────────────────────────────────────────────────────── internas

    function _check(address token, uint16 feeBps_, uint128 minAmount_) internal view {
        if (token != address(0) && token.code.length == 0) revert InvalidCurrency();
        if (feeBps_ > MAX_FEE_BPS) revert InvalidFee();
        if (minAmount_ == 0) revert InvalidMinimum();
    }

    function _set(address token, uint16 feeBps_, uint128 minAmount_) internal {
        _check(token, feeBps_, minAmount_);
        uint8 dec = 18;
        if (token != address(0)) {
            dec = IERC20DecimalsV3(token).decimals();
            if (dec > 18) revert InvalidCurrency();
        }
        Currency storage c = _currencies[token];
        if (!c.listed) {
            if (_list.length >= MAX_CURRENCIES) revert TooManyCurrencies();
            c.listed = true;
            _list.push(token);
        }
        c.active = true;
        c.decimals = dec;
        c.feeBps = feeBps_;
        c.minAmount = minAmount_;
        emit CurrencySet(token, dec, feeBps_, minAmount_);
    }
}
