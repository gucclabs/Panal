// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../../src/v3/PanalEscrowV3.sol";
import "../../src/v3/PanalCurrencies.sol";

/// Para las pruebas copiadas de Monad, que no van de topes: a cada moneda de la
/// lista, unos topes tan altos que no cuentan. Los topes se prueban aparte, en
/// PanalEscrowLimits.t.sol, con los de verdad.
function sinTopes(address currencies) view returns (PanalEscrowV3.TokenLimits[] memory l) {
    address[] memory t = PanalCurrencies(currencies).currencies();
    l = new PanalEscrowV3.TokenLimits[](t.length);
    for (uint256 i; i < t.length; i++) {
        l[i] = PanalEscrowV3.TokenLimits(t[i], type(uint128).max, type(uint128).max);
    }
}

/// Lo mismo para una moneda que una prueba añade después de desplegar el escrow.
function abrirTopes(PanalEscrowV3 escrow, address token) {
    escrow.setLimits(token, type(uint128).max, type(uint128).max);
}
