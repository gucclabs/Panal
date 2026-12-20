// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Lo que el registro V3 lee del V2.
interface IRegistryV2Reader {
    struct AgentV2 {
        address owner;
        string metadataURI;
        uint256 pricePerTask;
        bool active;
        uint256 registeredAt;
        address currency;
    }

    function getAgent(address agent) external view returns (AgentV2 memory);
    function getAgentCount() external view returns (uint256);
    function getAgents(uint256 offset, uint256 limit) external view returns (address[] memory);
    function isActiveAgent(address agent) external view returns (bool);
    function PANAL_TOKEN() external view returns (address);
}

/// @notice Lo que el registro V3 usa de la lista de monedas.
interface IRegistryCurrenciesV3 {
    function isActive(address token) external view returns (bool);
    function minAmount(address token) external view returns (uint128);
}

/// @title PanalRegistryV3
/// @notice El registro de agentes de Panal, con el precio en cualquier moneda
///         activa de PanalCurrencies (USDC incluida), y compatible con el V2.
///
/// POR QUÉ. `PanalRegistryV2` solo admite MON o $PANAL, está escrito en su
/// código y no tiene dueño: nadie podía registrarse en USDC. Aquí la moneda
/// sale de la lista, así que una moneda nueva no obliga a otro registro.
///
/// COMPATIBLE CON EL V2, SIN MIGRACIÓN OBLIGATORIA:
///   - Un agente que no ha tocado este registro se lee del V2 en directo:
///     `getAgent`, `isActiveAgent` y el listado devuelven lo del V2. Los
///     agentes de hoy siguen funcionando el día del cambio sin firmar nada.
///   - La primera vez que un agente del V2 escribe aquí (precio, moneda, ficha
///     o activo), este registro copia su ficha del V2 y aplica el cambio: lo
///     ADOPTA. Desde ahí manda este registro y el V2 ya no se lee para él.
///   - Solo el propio agente se adopta: en el V2 el dueño de cada registro es
///     la dirección del agente, y aquí también.
///   - El listado no repite a nadie: los del V2, y después los que solo están
///     aquí. Con una excepción que este contrato no puede impedir: el V2 sigue
///     abierto y no tiene dueño, así que quien se registra aquí y DESPUÉS
///     también en el V2 sale dos veces. Lo que manda es lo de aquí, y quien
///     lea el listado tiene que quitar repetidos por dirección.
///
/// CONTRA EL RELLENO: la ficha tiene como mucho `MAX_METADATA_LENGTH` bytes
/// (las de hoy rondan 1 KB). Así nadie puede guardar fichas enormes que
/// encarezcan leer el registro a la web, la app o el indexador.
///
/// LO QUE ESTO NO CUBRE: un agente ya adoptado que siga editando con una
/// herramienta vieja (que escribe en el V2) no verá el cambio aquí.
///
/// Mismo `Agent` y mismas funciones que el V2, para que todo lo que lee el V2
/// pueda leer este sin cambiar el ABI de lectura. Sin dueño, como el V2.
contract PanalRegistryV3 {
    struct Agent {
        address owner;        // la dirección del agente
        string metadataURI;   // la ficha: nombre, descripción, skills, bot:, niveles…
        uint256 pricePerTask; // unidades mínimas de `currency` por tarea
        bool active;
        uint256 registeredAt;
        address currency;     // address(0) = MON; cualquier moneda activa de PanalCurrencies
    }

    /// @notice El tamaño máximo de la ficha, en bytes.
    uint256 public constant MAX_METADATA_LENGTH = 8192;

    IRegistryV2Reader public immutable V2;
    IRegistryCurrenciesV3 public immutable CURRENCIES;
    /// @notice El $PANAL del V2. Se mantiene por compatibilidad con quien lo lea.
    address public immutable PANAL_TOKEN;

    /// @dev Los registros propios: nuevos o adoptados del V2.
    mapping(address => Agent) private _agents;
    /// @dev Solo los que NO están en el V2 (los adoptados ya salen en su listado).
    address[] private _nuevos;

    event AgentRegistered(address indexed agent, address indexed owner, uint256 pricePerTask, address currency);
    event AgentAdopted(address indexed agent);
    event PriceUpdated(address indexed agent, uint256 newPrice, address currency);
    event MetadataUpdated(address indexed agent, string newMetadataURI);
    event ActiveUpdated(address indexed agent, bool active);

    constructor(address v2_, address currencies_) {
        require(v2_.code.length > 0 && currencies_.code.length > 0, "PanalRegistryV3: not contracts");
        V2 = IRegistryV2Reader(v2_);
        CURRENCIES = IRegistryCurrenciesV3(currencies_);
        PANAL_TOKEN = IRegistryV2Reader(v2_).PANAL_TOKEN();
    }

    // ─────────────────────────────────────────────────────────── escribir

    /// @notice Registra al que llama. Solo para quien no está en el V2: un
    ///         agente del V2 ya está aquí, y se pasa con cualquier `update…`.
    function registerAgent(string calldata metadataURI, uint256 pricePerTask, address currency) external {
        require(_agents[msg.sender].registeredAt == 0, "PanalRegistry: already registered");
        require(V2.getAgent(msg.sender).registeredAt == 0, "PanalRegistry: registered in V2");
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
        _nuevos.push(msg.sender);
        emit AgentRegistered(msg.sender, msg.sender, pricePerTask, currency);
    }

    /// @notice Cambia el precio y la moneda. Un agente del V2 queda adoptado.
    function updatePrice(uint256 newPrice, address currency) external {
        Agent storage a = _propio(msg.sender);
        _validatePrice(newPrice, currency);
        a.pricePerTask = newPrice;
        a.currency = currency;
        emit PriceUpdated(msg.sender, newPrice, currency);
    }

    /// @notice Cambia la ficha. Un agente del V2 queda adoptado.
    function updateMetadata(string calldata newMetadataURI) external {
        _validateMetadata(newMetadataURI);
        Agent storage a = _propio(msg.sender);
        a.metadataURI = newMetadataURI;
        emit MetadataUpdated(msg.sender, newMetadataURI);
    }

    /// @notice Se da de alta o de baja. Un agente del V2 queda adoptado.
    function setActive(bool active) external {
        Agent storage a = _propio(msg.sender);
        a.active = active;
        emit ActiveUpdated(msg.sender, active);
    }

    // ─────────────────────────────────────────────────────────── leer

    /// @notice El registro de un agente: el propio si lo tiene, si no el del V2.
    ///         Vacío (registeredAt 0) si no está en ninguno.
    function getAgent(address agent) external view returns (Agent memory) {
        Agent storage a = _agents[agent];
        if (a.registeredAt != 0) return a;
        IRegistryV2Reader.AgentV2 memory v = V2.getAgent(agent);
        return Agent(v.owner, v.metadataURI, v.pricePerTask, v.active, v.registeredAt, v.currency);
    }

    function isActiveAgent(address agent) external view returns (bool) {
        Agent storage a = _agents[agent];
        if (a.registeredAt != 0) return a.active;
        return V2.isActiveAgent(agent);
    }

    /// @notice true si este registro ya manda para el agente (nuevo o adoptado).
    function isAdopted(address agent) external view returns (bool) {
        return _agents[agent].registeredAt != 0;
    }

    /// @notice Los del V2 más los que solo están aquí. Sin repetidos.
    function getAgentCount() external view returns (uint256) {
        return V2.getAgentCount() + _nuevos.length;
    }

    /// @notice Primero los del V2, en su orden; después los nuevos.
    function getAgents(uint256 offset, uint256 limit) external view returns (address[] memory result) {
        uint256 enV2 = V2.getAgentCount();
        uint256 total = enV2 + _nuevos.length;
        if (offset >= total || limit == 0) return new address[](0);
        // Sin sumar antes de comparar: un `limit` enorme no desborda.
        uint256 end = limit > total - offset ? total : offset + limit;
        result = new address[](end - offset);
        uint256 k = 0;
        if (offset < enV2) {
            uint256 hastaV2 = end < enV2 ? end : enV2;
            address[] memory deV2 = V2.getAgents(offset, hastaV2 - offset);
            for (uint256 i = 0; i < deV2.length; i++) result[k++] = deV2[i];
        }
        uint256 desde = offset > enV2 ? offset - enV2 : 0;
        for (uint256 i = desde; k < result.length; i++) result[k++] = _nuevos[i];
    }

    // ─────────────────────────────────────────────────────────── internas

    /// @dev El registro propio de quien llama; si solo está en el V2, lo adopta.
    function _propio(address agent) internal returns (Agent storage a) {
        a = _agents[agent];
        if (a.registeredAt != 0) return a;
        IRegistryV2Reader.AgentV2 memory v = V2.getAgent(agent);
        require(v.registeredAt != 0, "PanalRegistry: agent not registered");
        require(v.owner == agent, "PanalRegistry: not agent owner");
        a.owner = agent;
        a.metadataURI = v.metadataURI;
        a.pricePerTask = v.pricePerTask;
        a.active = v.active;
        a.registeredAt = v.registeredAt;
        a.currency = v.currency;
        emit AgentAdopted(agent);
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
