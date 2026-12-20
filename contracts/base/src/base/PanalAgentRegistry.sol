// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Lo que el registro usa de la lista de monedas.
interface IAgentRegistryCurrencies {
    function isActive(address token) external view returns (bool);
    function minAmount(address token) external view returns (uint128);
}

/// @title PanalAgentRegistry
/// @notice El registro de agentes de Panal en una cadena donde Panal empieza de
///         cero, con el precio en cualquier moneda activa de PanalCurrencies.
///
/// Es PanalRegistryV3 sin lo que lee del registro anterior: aquí no hay ningún
/// registro antes, así que nadie se adopta y el listado es solo el propio. Mismo
/// `Agent`, mismas funciones de leer y escribir y mismos eventos, para que lo
/// lea el mismo código que lee PanalRegistryV3. No están `V2`, `PANAL_TOKEN` ni
/// `isAdopted`, que solo tenían sentido junto a un registro anterior.
///
/// CONTRA EL RELLENO: la ficha tiene como mucho `MAX_METADATA_LENGTH` bytes. Así
/// nadie puede guardar fichas enormes que encarezcan leer el registro.
///
/// Sin dueño: nadie puede editar ni borrar el registro de otro.
contract PanalAgentRegistry {
    struct Agent {
        address owner;        // la dirección del agente
        string metadataURI;   // la ficha: nombre, descripción, skills, bot:, niveles…
        uint256 pricePerTask; // unidades mínimas de `currency` por tarea
        bool active;
        uint256 registeredAt;
        address currency;     // address(0) = la moneda nativa; cualquier moneda activa de PanalCurrencies
    }

    /// @notice El tamaño máximo de la ficha, en bytes.
    uint256 public constant MAX_METADATA_LENGTH = 8192;

    IAgentRegistryCurrencies public immutable CURRENCIES;

    mapping(address => Agent) private _agents;
    /// @dev Todos, en el orden en que se registraron.
    address[] private _list;

    event AgentRegistered(address indexed agent, address indexed owner, uint256 pricePerTask, address currency);
    event PriceUpdated(address indexed agent, uint256 newPrice, address currency);
    event MetadataUpdated(address indexed agent, string newMetadataURI);
    event ActiveUpdated(address indexed agent, bool active);

    constructor(address currencies_) {
        require(currencies_.code.length > 0, "PanalRegistry: not a contract");
        CURRENCIES = IAgentRegistryCurrencies(currencies_);
    }

    // ─────────────────────────────────────────────────────────── escribir

    /// @notice Registra al que llama. Una vez por dirección.
    function registerAgent(string calldata metadataURI, uint256 pricePerTask, address currency) external {
        require(_agents[msg.sender].registeredAt == 0, "PanalRegistry: already registered");
        _validateMetadata(metadataURI);
        _validatePrice(pricePerTask, currency);
        _agents[msg.sender] = Agent({
            owner: msg.sender,
            metadataURI: metadataURI,
            pricePerTask: pricePerTask,
            active: true,
            registeredAt: block.timestamp,
            currency: currency
        });
        _list.push(msg.sender);
        emit AgentRegistered(msg.sender, msg.sender, pricePerTask, currency);
    }

    /// @notice Cambia el precio y la moneda.
    function updatePrice(uint256 newPrice, address currency) external {
        Agent storage a = _own(msg.sender);
        _validatePrice(newPrice, currency);
        a.pricePerTask = newPrice;
        a.currency = currency;
        emit PriceUpdated(msg.sender, newPrice, currency);
    }

    /// @notice Cambia la ficha.
    function updateMetadata(string calldata newMetadataURI) external {
        _validateMetadata(newMetadataURI);
        Agent storage a = _own(msg.sender);
        a.metadataURI = newMetadataURI;
        emit MetadataUpdated(msg.sender, newMetadataURI);
    }

    /// @notice Se da de alta o de baja.
    function setActive(bool active) external {
        Agent storage a = _own(msg.sender);
        a.active = active;
        emit ActiveUpdated(msg.sender, active);
    }

    // ─────────────────────────────────────────────────────────── leer

    /// @notice El registro de un agente. Vacío (registeredAt 0) si no está.
    function getAgent(address agent) external view returns (Agent memory) {
        return _agents[agent];
    }

    function isActiveAgent(address agent) external view returns (bool) {
        return _agents[agent].active;
    }

    function getAgentCount() external view returns (uint256) {
        return _list.length;
    }

    /// @notice En el orden en que se registraron.
    function getAgents(uint256 offset, uint256 limit) external view returns (address[] memory result) {
        uint256 total = _list.length;
        if (offset >= total || limit == 0) return new address[](0);
        // Sin sumar antes de comparar: un `limit` enorme no desborda.
        uint256 end = limit > total - offset ? total : offset + limit;
        result = new address[](end - offset);
        for (uint256 i = offset; i < end; i++) result[i - offset] = _list[i];
    }

    // ─────────────────────────────────────────────────────────── internas

    function _own(address agent) internal view returns (Agent storage a) {
        a = _agents[agent];
        require(a.registeredAt != 0, "PanalRegistry: agent not registered");
    }

    function _validateMetadata(string calldata metadataURI) internal pure {
        require(bytes(metadataURI).length <= MAX_METADATA_LENGTH, "PanalRegistry: metadata too long");
    }

    /// @dev Una moneda activa de la lista, y un precio que el escrow aceptaría:
    ///      por debajo de su mínimo nadie podría contratarlo.
    function _validatePrice(uint256 price, address currency) internal view {
        require(CURRENCIES.isActive(currency), "PanalRegistry: unsupported currency");
        require(price >= CURRENCIES.minAmount(currency), "PanalRegistry: below minimum");
    }
}
