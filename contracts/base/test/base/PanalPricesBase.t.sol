// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Los precios en Base: ETH y USDC, sin $PANAL, con el registro de Base.
/// `getAllPrices` devuelve las tres listas de Monad con la del medio vacía.

import "./PanalAgentRegistry.t.sol";
import "../../src/v3/PanalPricesV3.sol";

contract PanalPricesBaseTest is BaseSetup {
    PanalPricesV3 prices;

    function setUp() public override {
        super.setUp();
        prices = new PanalPricesV3(address(registry), address(bans), address(currencies), address(usdc));
        vm.prank(agente);
        registry.registerAgent("ficha", 1e6, address(usdc));
    }

    function _lista(uint128 a, uint128 b) internal pure returns (uint128[] memory l) {
        l = new uint128[](2);
        (l[0], l[1]) = (a, b);
    }

    function test_el_constructor_pide_contratos() public {
        vm.expectRevert("PanalPrices: not contracts");
        new PanalPricesV3(makeAddr("eoa"), address(bans), address(currencies), address(usdc));
        vm.expectRevert("PanalPrices: token not contract");
        new PanalPricesV3(address(registry), address(bans), address(currencies), makeAddr("usdc falso"));
        vm.expectRevert("PanalPrices: token not contract");
        new PanalPricesV3(address(registry), address(bans), address(currencies), address(0));
    }

    function test_eth_y_usdc_salen_en_su_sitio_y_el_medio_vacio() public {
        vm.startPrank(agente);
        prices.setPrices(ETH, _lista(0.001 ether, 0.002 ether));
        prices.setPrices(address(usdc), _lista(2e6, 5e6));
        vm.stopPrank();

        (uint128[] memory nativa, uint128[] memory medio, uint128[] memory u) = prices.getAllPrices(agente);
        assertEq(nativa.length, 2);
        assertEq(nativa[1], 0.002 ether);
        assertEq(medio.length, 0, "el sitio de PANAL va vacio");
        assertEq(u.length, 2);
        assertEq(u[0], 2e6);
        assertTrue(prices.accepts(agente, ETH));
        assertTrue(prices.accepts(agente, address(usdc)));
    }

    /// Lo que se publique en una moneda nueva sale por `getPrices`, nunca por el
    /// medio de `getAllPrices`.
    function test_una_moneda_nueva_no_se_cuela_en_el_medio() public {
        vm.prank(dueno);
        currencies.propose(address(eurc), 250, 1e4);
        vm.warp(vm.getBlockTimestamp() + 48 hours);
        currencies.execute(address(eurc));
        vm.prank(agente);
        prices.setPrices(address(eurc), _lista(3e6, 4e6));
        assertEq(prices.getPrices(agente, address(eurc)).length, 2);
        (, uint128[] memory medio,) = prices.getAllPrices(agente);
        assertEq(medio.length, 0);
    }

    function test_quien_no_esta_registrado_no_publica() public {
        vm.prank(rando);
        vm.expectRevert("PanalPrices: not an active agent");
        prices.setPrices(ETH, _lista(1, 2));
        vm.prank(agente);
        registry.setActive(false);
        vm.prank(agente);
        vm.expectRevert("PanalPrices: not an active agent");
        prices.setPrices(ETH, _lista(1, 2));
    }

    function test_las_monedas_de_monad_no_se_publican() public {
        MockPermitToken panal = new MockPermitToken("Panal", "PANAL", "1", 18);
        vm.prank(agente);
        vm.expectRevert("PanalPrices: unsupported currency");
        prices.setPrices(address(panal), _lista(1e18, 2e18));
    }

    function test_suspendido_no_publica_y_deja_de_aceptar() public {
        vm.prank(agente);
        prices.setPrices(address(usdc), _lista(1e6, 2e6));
        address[] memory quien = new address[](1);
        quien[0] = agente;
        vm.prank(dueno);
        bans.suspend(quien, keccak256("fraude"));
        assertFalse(prices.accepts(agente, address(usdc)));
        vm.prank(agente);
        vm.expectRevert("PanalPrices: suspended");
        prices.setPrices(address(usdc), _lista(1e6, 2e6));
        // Vaciar sí puede.
        vm.prank(agente);
        prices.setPrices(address(usdc), new uint128[](0));
        assertEq(prices.getPrices(agente, address(usdc)).length, 0);
    }

    function testFuzz_las_listas_van_de_menor_a_mayor(uint128[] memory l) public {
        vm.assume(l.length > 0 && l.length <= 8);
        bool bien = true;
        for (uint256 i; i < l.length; i++) {
            if (l[i] == 0 || (i > 0 && l[i] < l[i - 1])) bien = false;
        }
        vm.prank(agente);
        if (!bien) vm.expectRevert();
        prices.setPrices(address(usdc), l);
        if (bien) assertEq(prices.getPrices(agente, address(usdc)).length, l.length);
    }
}
