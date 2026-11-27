import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { crearApp } from '../src/app.js';
import { cerrarPool, consultar } from '../src/datos/conexion.js';
import * as intentos from '../src/seguridad/intentos.js';

let servidor;
let base;
const sesion = {};
const creados = [];

before(async () => {
  servidor = crearApp().listen(0);
  await new Promise((resolver) => servidor.once('listening', resolver));
  base = `http://127.0.0.1:${servidor.address().port}`;

  const admin = await llamar('/api/auth/login', {
    metodo: 'POST',
    cuerpo: { correo: 'admin@correo.com', clave: 'Admin.2026' },
  });
  sesion.tokenAdmin = admin.datos.token;
});

after(async () => {
  for (const id of creados) {
    await llamar(`/api/users/${id}`, { metodo: 'DELETE', token: sesion.tokenAdmin });
  }
  await new Promise((resolver) => servidor.close(resolver));
  await cerrarPool();
});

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
  return {
    estado: respuesta.status,
    cabeceras: respuesta.headers,
    datos: texto.startsWith('{') || texto.startsWith('[') ? JSON.parse(texto) : null,
    texto,
  };
};

const correoNuevo = (prefijo) => `${prefijo}${Date.now()}${Math.floor(Math.random() * 1000)}@correo.com`;

test('la raíz y la salud responden sin exponer tecnología del servidor', async () => {
  const raiz = await llamar('/');
  assert.equal(raiz.estado, 200);
  assert.equal(raiz.datos.aplicacion, 'TechMarket API');

  const salud = await llamar('/api/health');
  assert.equal(salud.estado, 200);
  assert.equal(salud.datos.baseDeDatos, 'conectada');

  assert.equal(salud.cabeceras.get('x-powered-by'), null);
  assert.equal(salud.cabeceras.get('x-content-type-options'), 'nosniff');
  assert.equal(salud.cabeceras.get('x-frame-options'), 'DENY');
  assert.equal(salud.cabeceras.get('content-type').includes('application/json'), true);
});

test('un invitado no puede leer datos privados', async () => {
  assert.equal((await llamar('/api/users')).estado, 401);
  assert.equal((await llamar('/api/auth/me')).estado, 401);
  assert.equal((await llamar('/api/roles')).estado, 401);
});

test('el registro valida nombre, correo, contraseña y rol', async () => {
  const correo = correoNuevo('prueba');

  assert.equal((await llamar('/api/auth/register', {
    metodo: 'POST',
    cuerpo: { nombre: 'Al', correo, clave: 'Cliente.2026', rol: 'comprador' },
  })).estado, 400);

  assert.equal((await llamar('/api/auth/register', {
    metodo: 'POST',
    cuerpo: { nombre: 'Usuario Prueba', correo: 'sin-arroba', clave: 'Cliente.2026' },
  })).estado, 400);

  assert.equal((await llamar('/api/auth/register', {
    metodo: 'POST',
    cuerpo: { nombre: 'Usuario Prueba', correo, clave: 'abc' },
  })).estado, 400);

  assert.equal((await llamar('/api/auth/register', {
    metodo: 'POST',
    cuerpo: { nombre: 'Usuario Prueba', correo, clave: 'Cliente.2026', rol: 'vendedor' },
  })).estado, 400);

  const registro = await llamar('/api/auth/register', {
    metodo: 'POST',
    cuerpo: { nombre: 'Usuario Prueba', correo, clave: 'Cliente.2026', rol: 'comprador' },
  });
  assert.equal(registro.estado, 201);
  assert.equal(registro.datos.usuario.rol, 'comprador');
  assert.equal(registro.datos.usuario.intentosFallidos, 0);
  assert.ok(registro.datos.token);

  sesion.correoPrueba = correo;
  sesion.tokenPrueba = registro.datos.token;
  sesion.usuarioPrueba = registro.datos.usuario.id;
  creados.push(registro.datos.usuario.id);
});

test('el registro no permite autoasignarse el rol de administrador', async () => {
  const correo = correoNuevo('invasor');
  const intento = await llamar('/api/auth/register', {
    metodo: 'POST',
    cuerpo: { nombre: 'Falso Administrador', correo, clave: 'Cliente.2026', rol: 'administrador' },
  });

  assert.equal(intento.estado, 201);
  assert.equal(intento.datos.usuario.rol, 'comprador');
  creados.push(intento.datos.usuario.id);
});

test('el correo duplicado se rechaza', async () => {
  const duplicado = await llamar('/api/auth/register', {
    metodo: 'POST',
    cuerpo: { nombre: 'Duplicada', correo: sesion.correoPrueba, clave: 'Cliente.2026' },
  });
  assert.equal(duplicado.estado, 409);
});

test('el inicio de sesión correcto devuelve token y el incorrecto un mensaje uniforme', async () => {
  const admin = await llamar('/api/auth/login', {
    metodo: 'POST',
    cuerpo: { correo: 'admin@correo.com', clave: 'Admin.2026' },
  });
  assert.equal(admin.estado, 200);
  assert.equal(admin.datos.usuario.rol, 'administrador');

  const vendedor = await llamar('/api/auth/login', {
    metodo: 'POST',
    cuerpo: { correo: 'vendedor@correo.com', clave: 'Vendedor.2026' },
  });
  assert.equal(vendedor.estado, 200);
  assert.equal(vendedor.datos.usuario.rol, 'vendedor');

  const claveMala = await llamar('/api/auth/login', {
    metodo: 'POST',
    cuerpo: { correo: 'vendedor@correo.com', clave: 'No.Es.La.Clave' },
  });
  const correoInexistente = await llamar('/api/auth/login', {
    metodo: 'POST',
    cuerpo: { correo: correoNuevo('nadie'), clave: 'No.Es.La.Clave' },
  });

  assert.equal(claveMala.datos.error, correoInexistente.datos.error);
  assert.ok(!claveMala.texto.toLowerCase().includes('administrador'));
});

test('la cuenta queda bloqueada tras dos intentos fallidos', async () => {
  const correo = correoNuevo('bloqueo');
  const alta = await llamar('/api/auth/register', {
    metodo: 'POST',
    cuerpo: { nombre: 'Cuenta Bloqueo', correo, clave: 'Cliente.2026' },
  });
  creados.push(alta.datos.usuario.id);

  const primero = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo, clave: 'Erronea.111' } });
  assert.equal(primero.estado, 401);

  const segundo = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo, clave: 'Erronea.222' } });
  assert.equal(segundo.estado, 429);
  assert.match(segundo.datos.error, /Demasiados intentos fallidos/);
  assert.match(segundo.datos.error, /30 minuto\(s\)/);

  const tercero = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo, clave: 'Cliente.2026' } });
  assert.equal(tercero.estado, 429);

  const venceEn = await consultar(
    'SELECT EXTRACT(EPOCH FROM (bloqueado_hasta - CURRENT_TIMESTAMP)) AS segundos FROM usuarios WHERE id = $1',
    [alta.datos.usuario.id],
  );
  assert.ok(Number(venceEn[0].segundos) > 1790 && Number(venceEn[0].segundos) <= 1800,
    `el bloqueo de cuenta debe vencer 30 minutos después; quedan ${venceEn[0].segundos} segundos`);

  const detalle = await llamar(`/api/users/${alta.datos.usuario.id}`, { token: sesion.tokenAdmin });
  assert.equal(detalle.datos.usuario.intentosFallidos, 0);
  assert.ok(detalle.datos.usuario.bloqueadoHasta);

  // Simular expiración en la base evita esperar 30 minutos en la suite; la prueba
  // unitaria de intentos verifica el límite temporal exacto con reloj controlado.
  await consultar('UPDATE usuarios SET bloqueado_hasta = CURRENT_TIMESTAMP - INTERVAL \'1 second\' WHERE id = $1', [alta.datos.usuario.id]);
  intentos.registrarExito('::ffff:127.0.0.1', correo);
  const vuelve = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo, clave: 'Cliente.2026' } });
  assert.equal(vuelve.estado, 200);
});

test('el administrador puede desbloquear una cuenta', async () => {
  const correo = sesion.correoPrueba;

  await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo, clave: 'Fallida.000' } });
  const bloqueada = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo, clave: 'Fallida.111' } });
  assert.equal(bloqueada.estado, 429);

  const desbloqueo = await llamar(`/api/users/${sesion.usuarioPrueba}/unlock`, {
    metodo: 'POST',
    token: sesion.tokenAdmin,
  });
  assert.equal(desbloqueo.estado, 200);
  assert.equal(desbloqueo.datos.usuario.bloqueadoHasta, null);

  const acceso = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo, clave: 'Cliente.2026' } });
  assert.equal(acceso.estado, 200);
});

test('el perfil siempre pertenece a la sesión activa', async () => {
  const propio = await llamar('/api/auth/me', { token: sesion.tokenPrueba });
  assert.equal(propio.datos.usuario.correo, sesion.correoPrueba);

  const conParametro = await llamar('/api/auth/me?usuario_id=1', { token: sesion.tokenPrueba });
  assert.equal(conParametro.datos.usuario.correo, sesion.correoPrueba);
  assert.notEqual(conParametro.datos.usuario.correo, 'admin@correo.com');
});

test('el CRUD de usuarios está restringido al administrador', async () => {
  const comoComprador = await llamar('/api/users', { token: sesion.tokenPrueba });
  assert.equal(comoComprador.estado, 403);
  assert.match(comoComprador.datos.error, /requiere el rol/);
});

test('la búsqueda escapa el entrada y no permite inyección SQL', async () => {
  const legitima = await llamar('/api/users?busqueda=Pixel', { token: sesion.tokenAdmin });
  assert.equal(legitima.estado, 200);
  assert.equal(legitima.datos.total, 1);

  const inyeccion = await llamar(
    `/api/users?busqueda=${encodeURIComponent("x' OR 1=1 OR u.correo LIKE 'y")}`,
    { token: sesion.tokenAdmin },
  );
  assert.equal(inyeccion.estado, 200);
  assert.equal(inyeccion.datos.total, 0);

  const commentario = await llamar(
    `/api/users?busqueda=${encodeURIComponent("x' OR 1=1 --")}`,
    { token: sesion.tokenAdmin },
  );
  assert.equal(commentario.estado, 200);
  assert.equal(commentario.datos.total, 0);

  const union = await llamar(
    `/api/users?busqueda=${encodeURIComponent("' UNION SELECT id, correo FROM usuarios --")}`,
    { token: sesion.tokenAdmin },
  );
  assert.equal(union.datos.total, 0);

  const ruptura = await llamar(`/api/users?busqueda=${encodeURIComponent("x' AND")}`, { token: sesion.tokenAdmin });
  assert.equal(ruptura.estado, 200);
  assert.equal(ruptura.datos.total, 0);
});

test('el listado pagina y filtra por rol y estado', async () => {
  const pagina = await llamar('/api/users?porPagina=5&pagina=2', { token: sesion.tokenAdmin });
  assert.equal(pagina.datos.usuarios.length, 5);
  assert.equal(pagina.datos.porPagina, 5);
  assert.ok(pagina.datos.total >= 17);
  assert.equal(pagina.datos.paginas, Math.ceil(pagina.datos.total / 5));

  const vendedores = await llamar('/api/users?rol=vendedor&porPagina=50', { token: sesion.tokenAdmin });
  assert.ok(vendedores.datos.usuarios.every((usuario) => usuario.rol === 'vendedor'));

  const suspendidos = await llamar('/api/users?estado=suspendido&porPagina=50', { token: sesion.tokenAdmin });
  assert.ok(suspendidos.datos.usuarios.every((usuario) => usuario.estado === 'suspendido'));

  const abuso = await llamar('/api/users?porPagina=100000', { token: sesion.tokenAdmin });
  assert.ok(abuso.datos.porPagina <= 100);
});

test('el administrador crea, edita, suspende y reactiva usuarios', async () => {
  const correo = correoNuevo('alta');
  const creado = await llamar('/api/users', {
    metodo: 'POST',
    token: sesion.tokenAdmin,
    cuerpo: {
      nombre: 'Tienda Nueva',
      correo,
      clave: 'Vendedor.2026',
      rol: 'vendedor',
      estado: 'pendiente',
      tienda: `Tienda ${Date.now()}`,
      telefono: '503 7000 1234',
      ubicacion: 'San Salvador',
    },
  });
  assert.equal(creado.estado, 201);
  assert.equal(creado.datos.usuario.rol, 'vendedor');
  creados.push(creado.datos.usuario.id);

  const editado = await llamar(`/api/users/${creado.datos.usuario.id}`, {
    metodo: 'PUT',
    token: sesion.tokenAdmin,
    cuerpo: { rol: 'comprador', nombre: 'Otro Nombre' },
  });
  assert.equal(editado.datos.usuario.rol, 'comprador');
  assert.equal(editado.datos.usuario.nombre, 'Otro Nombre');

  const suspendido = await llamar(`/api/users/${creado.datos.usuario.id}/status`, {
    metodo: 'PATCH',
    token: sesion.tokenAdmin,
    cuerpo: { estado: 'suspendido' },
  });
  assert.equal(suspendido.datos.usuario.estado, 'suspendido');

  const acceso = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo, clave: 'Vendedor.2026' } });
  assert.equal(acceso.estado, 403);

  const rolInvalido = await llamar(`/api/users/${creado.datos.usuario.id}`, {
    metodo: 'PUT',
    token: sesion.tokenAdmin,
    cuerpo: { rol: 'superusuario' },
  });
  assert.equal(rolInvalido.estado, 400);

  await llamar(`/api/users/${creado.datos.usuario.id}/status`, {
    metodo: 'PATCH',
    token: sesion.tokenAdmin,
    cuerpo: { estado: 'activo' },
  });
});

test('suspender una cuenta cierra sus sesiones abiertas', async () => {
  const acceso = await llamar('/api/auth/login', {
    metodo: 'POST',
    cuerpo: { correo: 'andres.gil@correo.com', clave: 'Cliente.2026' },
  });
  assert.equal(acceso.estado, 403);

  const activo = await llamar('/api/auth/login', {
    metodo: 'POST',
    cuerpo: { correo: 'camila.torres@correo.com', clave: 'Cliente.2026' },
  });
  assert.equal(activo.estado, 200);

  const camila = await llamar('/api/users?busqueda=camila.torres', { token: sesion.tokenAdmin });
  const id = camila.datos.usuarios[0].id;

  await llamar(`/api/users/${id}/status`, { metodo: 'PATCH', token: sesion.tokenAdmin, cuerpo: { estado: 'suspendido' } });
  const despues = await llamar('/api/auth/me', { token: activo.datos.token });
  assert.equal(despues.estado, 401);

  await llamar(`/api/users/${id}/status`, { metodo: 'PATCH', token: sesion.tokenAdmin, cuerpo: { estado: 'activo' } });
  const restaurado = await llamar('/api/auth/login', {
    metodo: 'POST',
    cuerpo: { correo: 'camila.torres@correo.com', clave: 'Cliente.2026' },
  });
  assert.equal(restaurado.estado, 200);
  await llamar('/api/auth/logout', { metodo: 'POST', token: restaurado.datos.token });
});

test('el administrador no puede eliminarse, suspenderse ni cambiar su propio rol', async () => {
  const perfil = await llamar('/api/auth/me', { token: sesion.tokenAdmin });
  const id = perfil.datos.usuario.id;

  assert.equal((await llamar(`/api/users/${id}`, { metodo: 'DELETE', token: sesion.tokenAdmin })).estado, 400);
  assert.equal((await llamar(`/api/users/${id}/status`, {
    metodo: 'PATCH',
    token: sesion.tokenAdmin,
    cuerpo: { estado: 'suspendido' },
  })).estado, 400);

  const desgrado = await llamar(`/api/users/${id}`, {
    metodo: 'PUT',
    token: sesion.tokenAdmin,
    cuerpo: { rol: 'comprador' },
  });
  assert.equal(desgrado.estado, 400);
  assert.match(desgrado.datos.error, /tu propio rol/);

  const sigueAdmin = await llamar('/api/auth/me', { token: sesion.tokenAdmin });
  assert.equal(sigueAdmin.datos.usuario.rol, 'administrador');
});

test('no se elimina a un usuario con historial', async () => {
  const conHistorial = await llamar('/api/users?busqueda=alex.garcia', { token: sesion.tokenAdmin });
  const id = conHistorial.datos.usuarios[0].id;
  const borrado = await llamar(`/api/users/${id}`, { metodo: 'DELETE', token: sesion.tokenAdmin });

  assert.equal(borrado.estado, 409);
  assert.match(borrado.datos.error, /Suspéndelo/);
});

test('las contraseñas nunca salen de la base de datos', async () => {
  const listado = await llamar('/api/users?porPagina=50', { token: sesion.tokenAdmin });
  assert.ok(listado.datos.usuarios.every((usuario) => usuario.clave === undefined));
  assert.ok(!listado.texto.includes('scrypt$'));

  const detalle = await llamar('/api/users/1', { token: sesion.tokenAdmin });
  assert.ok(!detalle.texto.includes('scrypt$'));
});

test('el perfil propio se puede actualizar', async () => {
  const actualizado = await llamar('/api/auth/me', {
    metodo: 'PUT',
    token: sesion.tokenPrueba,
    cuerpo: { nombre: 'Usuario Editado', telefono: '55 8888 7777', ubicacion: 'León' },
  });
  assert.equal(actualizado.estado, 200);
  assert.equal(actualizado.datos.usuario.nombre, 'Usuario Editado');
  assert.equal(actualizado.datos.usuario.telefono, '55 8888 7777');
});

test('cerrar sesión revoca el token', async () => {
  const antes = await llamar('/api/auth/me', { token: sesion.tokenPrueba });
  assert.equal(antes.estado, 200);

  await llamar('/api/auth/logout', { metodo: 'POST', token: sesion.tokenPrueba });
  const despues = await llamar('/api/auth/me', { token: sesion.tokenPrueba });
  assert.equal(despues.estado, 401);
});

test('un token alterado o inventado se rechaza', async () => {
  assert.equal((await llamar('/api/auth/me', { token: 'no-es-un-token' })).estado, 401);

  const verdadero = (await llamar('/api/auth/login', {
    metodo: 'POST',
    cuerpo: { correo: 'alex.garcia@correo.com', clave: 'Cliente.2026' },
  })).datos.token;

  const alterado = `${verdadero.slice(0, -2)}AA`;
  assert.equal((await llamar('/api/auth/me', { token: alterado })).estado, 401);
});

test('el catálogo de roles está disponible para la interfaz', async () => {
  const roles = await llamar('/api/roles', { token: sesion.tokenAdmin });
  assert.deepEqual(roles.datos.roles, ['administrador', 'vendedor', 'comprador']);
});

test('el cuerpo demasiado grande se rechaza', async () => {
  const respuesta = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ correo: 'a@b.sv', clave: 'x'.repeat(200000) }),
  });
  assert.equal(respuesta.status, 413);

  const jsonRoto = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{correo: sin comillas}',
  });
  assert.equal(jsonRoto.status, 400);
});

test('las rutas desconocidas devuelven un error JSON sin filtrar la ruta', async () => {
  const error = await llamar('/api/no-existe');
  assert.equal(error.estado, 404);
  assert.equal(error.datos.error, 'La ruta solicitada no existe en esta API.');
});
