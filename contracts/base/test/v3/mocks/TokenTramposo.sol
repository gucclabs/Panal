// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Un token con trampas, para cuando el multisig liste uno que resulte malo:
/// llama a quien se le diga en cada transferencia (reentrada), puede entregar
/// más de lo que cobra (inflar) y puede congelarse.
contract TokenTramposo {
    string public name = "Trampa";
    string public symbol = "TRAP";
    uint8 public decimals = 18;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    address public objetivo;
    bytes public datos;
    bool public intento;
    bool public reentro;
    uint256 public inflar;
    bool public congelado;

    function mint(address a, uint256 v) external {
        balanceOf[a] += v;
    }

    function approve(address s, uint256 v) external returns (bool) {
        allowance[msg.sender][s] = v;
        return true;
    }

    function armar(address o, bytes calldata d) external {
        objetivo = o;
        datos = d;
    }

    function setInflar(uint256 v) external {
        inflar = v;
    }

    function setCongelado(bool c) external {
        congelado = c;
    }

    function _gancho() internal {
        if (objetivo == address(0)) return;
        intento = true;
        (bool ok,) = objetivo.call(datos);
        if (ok) reentro = true;
    }

    function transfer(address to, uint256 v) external returns (bool) {
        require(!congelado, "congelado");
        balanceOf[msg.sender] -= v;
        balanceOf[to] += v;
        _gancho();
        return true;
    }

    function transferFrom(address f, address to, uint256 v) external returns (bool) {
        require(!congelado, "congelado");
        allowance[f][msg.sender] -= v;
        balanceOf[f] -= v;
        balanceOf[to] += v + inflar;
        _gancho();
        return true;
    }
}

contract TokenSinDecimales {
    function decimals() external pure returns (uint8) {
        revert("sin decimales");
    }
}
