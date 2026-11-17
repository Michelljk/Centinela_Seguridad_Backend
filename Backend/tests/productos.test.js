import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { crearApp } from '../src/app.js';
import { cerrarPool } from '../src/datos/conexion.js';

let servidor;
let base;
const tokens = {};
const creados = [];

const llamar = async (ruta, { metodo = 'GET', token, cuerpo } = {}) => {
  const respuesta = await fetch(`${base}${ruta}`, {
    method: metodo,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  const texto = await respuesta.text();
  return { estado: respuesta.status, datos: texto ? JSON.parse(texto) : null };
};

const entrar = async (correo, clave) => (await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo, clave } })).datos.token;

before(async () => {
  servidor = crearApp().listen(0);
  await new Promise((resolver) => servidor.once('listening', resolver));
  base = `http://127.0.0.1:${servidor.address().port}`;

  tokens.admin = await entrar('admin@techmarket.mx', 'Admin.2026');
  tokens.nexo = await entrar('ventas@nexodigital.mx', 'Vendedor.2026');
  tokens.pixel = await entrar('hola@pixelstore.mx', 'Vendedor.2026');
  tokens.comprador = await entrar('alex.garcia@correo.com', 'Cliente.2026');
});

after(async () => {
  for (const id of creados) await llamar(`/api/products/${id}`, { metodo: 'DELETE', token: tokens.admin });
  await new Promise((resolver) => servidor.close(resolver));
  await cerrarPool();
});

test('el catálogo público no muestra productos pausados', async () => {
  const lista = await llamar('/api/products?limit=50');
  assert.equal(lista.estado, 200);
  assert.ok(lista.datos.products.length > 0);
  assert.ok(lista.datos.products.every((producto) => producto.status !== 'pausado'));

  const pausado = await llamar('/api/products/5');
  assert.equal(pausado.estado, 404);
});

test('el catálogo filtra por búsqueda y categoría', async () => {
  const busqueda = await llamar('/api/products?search=logitech');
  assert.ok(busqueda.datos.products.every((producto) => /logitech/i.test(producto.name)));

  const categoria = await llamar('/api/products?category=3&sort=price_asc');
  const precios = categoria.datos.products.map((producto) => producto.price);
  assert.ok(categoria.datos.products.every((producto) => producto.categoryId === 3));
  assert.deepEqual(precios, [...precios].sort((a, b) => a - b));

  const categorias = await llamar('/api/products/categories');
  assert.equal(categorias.estado, 200);
  assert.ok(categorias.datos.categories.length >= 5);
});

test('solo vendedores y administradores gestionan productos', async () => {
  assert.equal((await llamar('/api/products/manage')).estado, 401);
  assert.equal((await llamar('/api/products/manage', { token: tokens.comprador })).estado, 403);

  const propios = await llamar('/api/products/manage?limit=50', { token: tokens.nexo });
  assert.equal(propios.estado, 200);
  assert.ok(propios.datos.products.every((producto) => producto.seller === 'Nexo Digital'));

  const crearComprador = await llamar('/api/products', {
    metodo: 'POST', token: tokens.comprador, cuerpo: { name: 'No permitido', price: 1, stock: 1, categoryId: 1 },
  });
  assert.equal(crearComprador.estado, 403);
});

test('el vendedor crea, edita, ajusta stock y elimina su producto', async () => {
  const creado = await llamar('/api/products', {
    metodo: 'POST', token: tokens.nexo, cuerpo: { name: 'Mouse de prueba', price: 199.9, stock: 3, categoryId: 3 },
  });
  assert.equal(creado.estado, 201);
  assert.equal(creado.datos.product.status, 'publicado');
  const id = creado.datos.product.id;
  creados.push(id);

  const editado = await llamar(`/api/products/${id}`, { metodo: 'PUT', token: tokens.nexo, cuerpo: { price: 249 } });
  assert.equal(editado.datos.product.price, 249);
  assert.equal(editado.datos.product.stock, 3);

  const sinStock = await llamar(`/api/products/${id}/stock`, { metodo: 'PATCH', token: tokens.nexo, cuerpo: { stock: 0 } });
  assert.equal(sinStock.datos.product.status, 'agotado');

  const pausado = await llamar(`/api/products/${id}/status`, { metodo: 'PATCH', token: tokens.nexo, cuerpo: { status: 'pausado' } });
  assert.equal(pausado.datos.product.status, 'pausado');

  const eliminado = await llamar(`/api/products/${id}`, { metodo: 'DELETE', token: tokens.nexo });
  assert.equal(eliminado.estado, 204);
  creados.pop();
});

test('un vendedor no puede modificar productos de otro vendedor', async () => {
  const ajeno = await llamar('/api/products/1', { metodo: 'PUT', token: tokens.pixel, cuerpo: { price: 1 } });
  assert.equal(ajeno.estado, 403);

  const borrarAjeno = await llamar('/api/products/1', { metodo: 'DELETE', token: tokens.pixel });
  assert.equal(borrarAjeno.estado, 403);
});

test('las validaciones rechazan datos incorrectos', async () => {
  const precio = await llamar('/api/products', {
    metodo: 'POST', token: tokens.nexo, cuerpo: { name: 'Precio malo', price: -5, stock: 1, categoryId: 1 },
  });
  assert.equal(precio.estado, 400);
  assert.equal(precio.datos.campo, 'price');

  const categoria = await llamar('/api/products', {
    metodo: 'POST', token: tokens.nexo, cuerpo: { name: 'Sin categoría', price: 5, stock: 1, categoryId: 999 },
  });
  assert.equal(categoria.estado, 400);
  assert.equal(categoria.datos.campo, 'categoryId');

  assert.equal((await llamar('/api/products/abc')).estado, 400);
});

test('un producto con pedidos no se elimina, se pausa', async () => {
  const respuesta = await llamar('/api/products/6', { metodo: 'DELETE', token: tokens.admin });
  assert.equal(respuesta.estado, 409);
});