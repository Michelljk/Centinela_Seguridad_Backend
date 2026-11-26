import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { crearApp } from '../src/app.js';
import { cerrarPool } from '../src/datos/conexion.js';

// PRUEBAS DE LAS VULNERABILIDADES CONTROLADAS DEL PROYECTO (rúbrica §4 y §6.5)
//
// Este archivo NO demuestra un fallo: demuestra que las dos vulnerabilidades
// deliberadas siguen plantadas y que, a la vez, el resto de los controles de
// autorización del proyecto no se rompieron. Si alguien arregla la vulnerabilidad
// sin actualizar el README, la prueba nº 1 o nº 2 empieza a fallar y avisa.

let base;
const tokens = {};

const llamar = async (ruta, { metodo = 'GET', token, cuerpo } = {}) => {
  const respuesta = await fetch(`${base}${ruta}`, {
    method: metodo,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, texto: await respuesta.text(), cabeceras: respuesta.headers };
};

const entrar = async (correo, clave) => {
  const r = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo, clave } });
  assert.equal(r.estado, 200, `no se pudo iniciar sesión con ${correo}: ${r.texto}`);
  return JSON.parse(r.texto).token;
};

let servidor;

before(async () => {
  servidor = crearApp().listen(0);
  await new Promise((resolver) => servidor.once('listening', resolver));
  base = `http://127.0.0.1:${servidor.address().port}`;
  tokens.comprador = await entrar('lucia.morales@correo.com', 'Cliente.2026');
  tokens.vendedor = await entrar('vendedor@correo.com', 'Vendedor.2026');
  tokens.admin = await entrar('admin@correo.com', 'Admin.2026');
});

test('VULN-01 · IDOR: una cuenta de comprador descarga el histórico completo de moderación', async () => {
  const r = await llamar('/api/reports/export?alcance=detallado', { token: tokens.comprador });
  assert.equal(r.estado, 200, 'el export debería seguir accesible sin rol de administrador');
  assert.match(r.cabeceras.get('content-type') ?? '', /text\/csv/);
  // Con alcance detallado salen columnas que solo la administración ve en pantalla.
  assert.match(r.texto, /Correo/);
  assert.match(r.texto, /Nota interna/);
  // Y esos datos pertenecen a otras cuentas: aquí está la filtración.
  assert.match(r.texto, /admin@correo\.com|vendedor@correo\.com|maria\.lopez@correo\.com/);
});

test('VULN-01 · el mismo comprador puede limitarse a cualquier identificador de autor', async () => {
  const r = await llamar('/api/reports/export?autorId=1&alcance=detallado', { token: tokens.comprador });
  assert.equal(r.estado, 200, 'autorId se acepta sin comprobar el rol (ese es el fallo)');
});

test('VULN-02 · inyección de fórmula en el CSV exportado', async () => {
  const motivo = '=1+1|prueba de inyeccion de formula en Excel';
  const creado = await llamar('/api/reports', {
    metodo: 'POST',
    token: tokens.vendedor,
    cuerpo: { tipo: 'producto', referencia: 1, motivo },
  });
  assert.ok([200, 201, 409].includes(creado.estado), `el reporte no se registró: ${creado.texto}`);
  const r = await llamar('/api/reports/export?alcance=detallado', { token: tokens.admin });
  assert.equal(r.estado, 200);
  // La celda conserva el signo inicial: al abrir el CSV, la hoja de cálculo la evalúa.
  assert.ok(r.texto.includes('"=1+1|prueba'), 'el CSV debería escribir el valor tal cual');
});

test('control · la lista de reportes sigue limitada al autor (no toda la API es vulnerable)', async () => {
  const comoComprador = await llamar('/api/reports?porPagina=100', { token: tokens.comprador });
  const comoAdmin = await llamar('/api/reports?porPagina=100', { token: tokens.admin });
  assert.equal(comoComprador.estado, 200);
  assert.ok(JSON.parse(comoComprador.texto).total < JSON.parse(comoAdmin.texto).total,
    'la ruta correcta debe seguir filtrando por autor');
});

test('control · moderar un reporte sin ser administrador sigue prohibido', async () => {
  const r = await llamar('/api/reports/1', {
    metodo: 'PATCH',
    token: tokens.comprador,
    cuerpo: { estado: 'resuelto', resolucion: 'cierre desde una cuenta de comprador' },
  });
  assert.equal(r.estado, 403);
});

test('control · la API sirve las imágenes con tipos correctos y nosniff (el fallo está en Nginx)', async () => {
  const r = await llamar('/api/health');
  assert.equal(r.cabeceras.get('x-content-type-options'), 'nosniff');
  console.log('# VULN-03 (servidor) se comprueba con pruebas-kali/vuln2-tipos-contenido.sh,');
  console.log('# porque solo aparece cuando el sitio lo sirve Nginx, no la API.');
});

after(async () => {
  await new Promise((resolver) => servidor.close(resolver));
  await cerrarPool();
});
