import assert from 'node:assert/strict';
import { test } from 'node:test';
import { centavosDe, importe, calcularTotales, normalizarProductos } from '../src/datos/calculo-compras.js';

test('calcula centavos exactos sin depender de floats', () => {
  assert.equal(centavosDe('2399.99'), 239999);
  assert.equal(centavosDe('0.05'), 5);
  assert.equal(importe(105), '1.05');
});

test('rechaza precios con más de dos decimales o importes fuera de rango', () => {
  assert.throws(() => centavosDe('9.999'));
  assert.throws(() => centavosDe('-2.00'));
  assert.throws(() => importe(10000000000));
});

test('valida y ordena productos para mantener bloqueo consistente', () => {
  assert.deepEqual(normalizarProductos({ items: [
    { productId: 7, quantity: 2 }, { productId: 1, quantity: 1 },
  ] }), [{ id: 1, cantidad: 1 }, { id: 7, cantidad: 2 }]);
});

test('acepta nombres en español para el contrato nuevo', () => {
  assert.deepEqual(normalizarProductos({ productos: [{ productoId: 3, cantidad: 2 }] }), [{ id: 3, cantidad: 2 }]);
});

test('rechaza cantidades negativas, duplicados y pedidos vacíos', () => {
  assert.throws(() => normalizarProductos({ items: [] }));
  assert.throws(() => normalizarProductos({ items: [{ productId: 1, quantity: -1 }] }));
  assert.throws(() => normalizarProductos({ items: [{ productId: 1, quantity: 1 }, { productId: 1, quantity: 2 }] }));
});

test('calcula importes sin confiar en totales del navegador', () => {
  assert.deepEqual(calcularTotales([{ precio: '12.50', cantidad: 2 }]), {
    subtotal: '25.00', envio: '149.00', descuento: '0.00', total: '174.00',
  });
});

test('envío gratuito solo cuando subtotal supera 999', () => {
  assert.equal(calcularTotales([{ precio: '999.00', cantidad: 1 }]).envio, '149.00');
  assert.equal(calcularTotales([{ precio: '999.01', cantidad: 1 }]).envio, '0.00');
});
