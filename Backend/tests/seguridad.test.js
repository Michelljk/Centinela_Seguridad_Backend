import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claveInsegura, generarHash, verificarClave } from '../src/seguridad/clave.js';
import { crearToken, hashSesion, leerReclamos } from '../src/seguridad/token.js';
import * as intentos from '../src/seguridad/intentos.js';
import { config } from '../src/config.js';
import { esCorreoValido, esEntero, limpiarTexto, normalizarCorreo } from '../src/validar/texto.js';

test('el hash de clave verifica la contraseña correcta y rechaza la incorrecta', () => {
  const hash = generarHash('Admin.2026');
  assert.match(hash, /^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.equal(verificarClave('Admin.2026', hash), true);
  assert.equal(verificarClave('admin.2026', hash), false);
  assert.equal(verificarClave('Admin.2026', 'texto-manipulado'), false);
});

test('dos hashes de la misma contraseña usan sal distinta', () => {
  assert.notEqual(generarHash('Cliente.2026'), generarHash('Cliente.2026'));
});

test('la política de contraseñas exige longitud, letra y número', () => {
  assert.equal(claveInsegura('abc'), 'La contraseña debe tener al menos 8 caracteres.');
  assert.equal(claveInsegura('sinNumeros'), 'La contraseña debe incluir al menos un número.');
  assert.equal(claveInsegura('12345678'), 'La contraseña debe incluir al menos una letra.');
  assert.equal(claveInsegura('Cliente.2026'), null);
});

test('el token firmado se valida y caduca', () => {
  const secreta = 'secreta-de-prueba';
  const token = crearToken({ usuario: { id: 5, rol: 'comprador' }, caducidadHoras: 1, secreta });

  const reclamos = leerReclamos(token, secreta);
  assert.equal(reclamos.sub, '5');
  assert.equal(reclamos.rol, 'comprador');
  assert.ok(reclamos.jti);

  assert.equal(leerReclamos(`${token}x`, secreta), null);
  assert.equal(leerReclamos(token, 'otra-secreta'), null);
  assert.equal(leerReclamos('alfa.beta.gamma', secreta), null);

  const caducado = crearToken({ usuario: { id: 5, rol: 'comprador' }, caducidadHoras: -1, secreta });
  assert.equal(leerReclamos(caducado, secreta), null);
});

test('el identificador de sesión es el resumen SHA-256 del token', () => {
  assert.match(hashSesion('abc'), /^[0-9a-f]{64}$/);
});

test('los validadores normalizan correos, textos y enteros', () => {
  assert.equal(normalizarCorreo('  Alex@Correo.COM '), 'alex@correo.com');
  assert.equal(esCorreoValido('alex@correo'), false);
  assert.equal(esCorreoValido('alex@correo.com'), true);
  assert.equal(limpiarTexto('  clave\u0000 con\u0001 control  ', 10), 'clave con');
  assert.equal(esEntero('12', 1, 100), true);
  assert.equal(esEntero('1.5'), false);
  assert.equal(esEntero(0, 1), false);
});

test('el login admite solo dos intentos fallidos por correo y dirección', () => {
  intentos.reiniciar();

  assert.equal(config.login.intentosMaximos, 2);
  assert.equal(config.login.bloqueoMinutos, 30);
  assert.equal(intentos.intentosMaximos(), 2);
  assert.equal(intentos.bloqueado('192.0.2.10', 'cuenta@correo.com'), false);
  assert.equal(intentos.registrarFallo('192.0.2.10', 'cuenta@correo.com').bloqueado, false);
  assert.equal(intentos.registrarFallo('192.0.2.10', 'cuenta@correo.com').bloqueado, true);
  assert.equal(intentos.bloqueado('192.0.2.10', 'cuenta@correo.com'), true);
  assert.ok(intentos.minutosRestantes('192.0.2.10', 'cuenta@correo.com') > 0);
});

test('el bloqueo se limita a la combinación atacada', () => {
  intentos.reiniciar();
  intentos.registrarFallo('192.0.2.11', 'uno@correo.com');
  intentos.registrarFallo('192.0.2.11', 'uno@correo.com');

  assert.equal(intentos.bloqueado('192.0.2.11', 'dos@correo.com'), false);
  assert.equal(intentos.bloqueado('192.0.2.12', 'uno@correo.com'), false);
});

test('el bloqueo vence después de la ventana configurada', () => {
  intentos.reiniciar();
  const inicio = 1_700_000_000_000;

  intentos.registrarFallo('192.0.2.20', 'vencimiento@correo.com', inicio);
  intentos.registrarFallo('192.0.2.20', 'vencimiento@correo.com', inicio);
  assert.equal(intentos.bloqueado('192.0.2.20', 'vencimiento@correo.com', inicio + 29 * 60_000 + 59_000), true);
  assert.equal(intentos.minutosRestantes('192.0.2.20', 'vencimiento@correo.com', inicio), 30);

  const limite = inicio + config.login.bloqueoMinutos * 60_000;
  assert.equal(intentos.bloqueado('192.0.2.20', 'vencimiento@correo.com', limite - 1), true);
  assert.equal(intentos.bloqueado('192.0.2.20', 'vencimiento@correo.com', limite), false);
});

test('el acceso correcto y el desbloqueo administrativo limpian el contador', () => {
  intentos.reiniciar();

  intentos.registrarFallo('192.0.2.30', 'libre@correo.com');
  intentos.registrarExito('192.0.2.30', 'libre@correo.com');
  assert.equal(intentos.enMemoria(), 0);

  intentos.registrarFallo('192.0.2.31', 'otro@correo.com');
  assert.equal(intentos.limpiarCorreo('otro@correo.com'), 1);
  assert.equal(intentos.enMemoria(), 0);
});
