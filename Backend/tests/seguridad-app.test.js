import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { crearApp } from '../src/app.js';
import { cerrarPool, consultar } from '../src/datos/conexion.js';
import { reiniciar as reiniciarLimites } from '../src/seguridad/limite.js';

// Pruebas de endurecimiento: cabeceras, CORS, contaminación de prototipo, inyección
// SQL, enumeración de cuentas, límite de peticiones, tope de sesiones y flujo de
// recuperación de contraseña. Se usan cuentas desechables para no tocar los datos
// sembrados y todo se revierte al terminar.

let servidor;
let base;
const sesion = {};
const desechables = [];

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
  for (const id of desechables) {
    await llamar(`/api/users/${id}`, { metodo: 'DELETE', token: sesion.tokenAdmin }).catch(() => {});
  }
  await new Promise((resolver) => servidor.close(resolver));
  await cerrarPool();
});

const llamar = async (ruta, { metodo = 'GET', token, cuerpo, cabeceras = {}, crudo } = {}) => {
  const respuesta = await fetch(`${base}${ruta}`, {
    method: metodo,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...cabeceras,
    },
    body: crudo !== undefined ? crudo : (cuerpo === undefined ? undefined : JSON.stringify(cuerpo)),
  });
  const texto = await respuesta.text();
  let datos = null;
  try { datos = JSON.parse(texto); } catch { /* respuesta no JSON */ }
  return { estado: respuesta.status, cabeceras: respuesta.headers, datos, texto };
};

const crearCuenta = async (prefijo, clave = 'Clave.Desechable.2026') => {
  const correo = `${prefijo}${Date.now()}${Math.floor(Math.random() * 1000)}@correo.com`;
  const registro = await llamar('/api/auth/register', {
    metodo: 'POST',
    cuerpo: { nombre: `Prueba ${prefijo}`, correo, clave, rol: 'comprador' },
  });
  assert.equal(registro.estado, 201, `no se pudo crear la cuenta de prueba: ${registro.texto}`);
  desechables.push(registro.datos.usuario.id);
  return { correo, clave, id: registro.datos.usuario.id, token: registro.datos.token };
};

// ---------------------------------------------------------------------------

test('las respuestas llevan cabeceras de seguridad y no revelan la pila', async () => {
  const salud = await llamar('/api/health');
  const h = salud.cabeceras;
  assert.equal(h.get('x-content-type-options'), 'nosniff');
  assert.equal(h.get('x-frame-options'), 'DENY');
  assert.equal(h.get('referrer-policy'), 'no-referrer');
  assert.match(h.get('content-security-policy'), /default-src 'none'/);
  assert.match(h.get('permissions-policy'), /camera=\(\)/);
  assert.equal(h.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(h.get('x-powered-by'), null);
  assert.match(h.get('cache-control'), /no-store/);

  const roto = await llamar('/api/products', { metodo: 'POST', token: sesion.tokenAdmin, cuerpo: { name: 'x', price: 'NO_NUMERICO' } });
  assert.equal(roto.estado, 400);
  assert.equal(roto.texto.includes('at '), false, 'el error no debe contener trazas de pila');
  assert.equal(roto.texto.includes('stack'), false);
});

test('CORS: solo los orígenes de la lista reciben permiso', async () => {
  const permitido = await llamar('/api/health', { cabeceras: { origin: 'http://localhost:3000' } });
  assert.equal(permitido.cabeceras.get('access-control-allow-origin'), 'http://localhost:3000');

  const desconocido = await llamar('/api/health', { cabeceras: { origin: 'http://malo.example' } });
  assert.equal(desconocido.cabeceras.get('access-control-allow-origin'), null);

  const preflight = await fetch(`${base}/api/auth/login`, {
    method: 'OPTIONS',
    headers: {
      origin: 'http://malo.example',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization,content-type',
    },
  });
  assert.equal(preflight.headers.get('access-control-allow-origin'), null);

  const preflightBueno = await fetch(`${base}/api/products`, {
    method: 'OPTIONS',
    headers: {
      origin: 'http://localhost:3000',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization,content-type',
    },
  });
  assert.equal(preflightBueno.headers.get('access-control-allow-origin'), 'http://localhost:3000');
  assert.match(preflightBueno.headers.get('access-control-allow-methods'), /POST/);
});

test('se rechaza la contaminación de prototipo y los objetos demasiado anidados', async () => {
  const proto = await llamar('/api/auth/login', { metodo: 'POST', crudo: '{"correo":"a@b.sv","clave":"x","__proto__":{"rol":"administrador"}}' });
  assert.equal(proto.estado, 400);
  assert.match(proto.datos.error, /claves no permitidas/i);

  const constructorKey = await llamar('/api/reports', {
    metodo: 'POST', token: sesion.tokenAdmin,
    crudo: '{"tipo":"producto","referencia":1,"motivo":"prueba","constructor":{"prototype":{"esAdmin":true}}}',
  });
  assert.equal(constructorKey.estado, 400);

  let profundo = {};
  for (let i = 0; i < 12; i += 1) profundo = { n: profundo };
  const anidado = await llamar('/api/reports', { metodo: 'POST', token: sesion.tokenAdmin, cuerpo: { ...profundo, tipo: 'producto', referencia: 1, motivo: 'Intento de objeto muy profundo' } });
  assert.equal(anidado.estado, 400);

  assert.equal({}.esAdmin, undefined, 'el prototipo de Object sigue intacto');
});

test('las cadenas de inyección SQL se tratan como texto y no alteran los datos', async () => {
  const antes = await consultar('SELECT COUNT(*) AS total FROM productos');
  const totalAntes = Number(antes[0].total);

  const ataques = [
    "' OR '1'='1",
    "'; DROP TABLE productos; --",
    "1 UNION SELECT correo, clave FROM usuarios --",
    "%'; DELETE FROM sesiones WHERE '1'='1",
    "admin'--",
  ];

  for (const ataque of ataques) {
    const busca = await llamar(`/api/products?search=${encodeURIComponent(ataque)}`);
    assert.equal(busca.estado, 200, `la búsqueda debería tratar '${ataque}' como texto`);
    assert.equal(busca.datos.products.length, 0, 'no debe devolver el catálogo completo');

    const id = await llamar(`/api/products/${encodeURIComponent(ataque)}`);
    assert.equal(id.estado, 400, 'un id no numérico se rechaza antes de tocar la base');
  }

  const logear = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo: "admin@correo.com' OR '1'='1", clave: 'cualquiera' } });
  assert.equal(logear.estado, 401);

  const despues = await consultar('SELECT COUNT(*) AS total FROM productos');
  assert.equal(Number(despues[0].total), totalAntes, 'el catálogo no cambió de tamaño');
  const sesiones = await consultar('SELECT COUNT(*) AS total FROM sesiones');
  assert.ok(Number(sesiones[0].total) >= 1, 'la sesión del administrador sigue viva');
});

test('la API no revela qué correos existen al iniciar sesión', async () => {
  const desconocido = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo: 'nadie@correo.com', clave: 'Clave.Invalida.2026' } });
  const conocido = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo: 'diego.reyes@correo.com', clave: 'Clave.Invalida.2026' } });

  assert.equal(desconocido.estado, 401);
  assert.equal(conocido.estado, 401);
  assert.equal(desconocido.datos.error, conocido.datos.error, 'el mensaje debe ser idéntico');

  const recuperacion = await llamar('/api/auth/forgot-password', { metodo: 'POST', cuerpo: { correo: 'no-existe@correo.com' } });
  assert.equal(recuperacion.estado, 202);
  assert.equal(recuperacion.datos.enlace, undefined, 'sin cuenta no se genera enlace');
  assert.match(recuperacion.datos.mensaje, /Si el correo está registrado/);

  const invalido = await llamar('/api/auth/forgot-password', { metodo: 'POST', cuerpo: { correo: 'correo sin arroba' } });
  assert.equal(invalido.estado, 202, 'un correo malformado tampoco delata nada');

  // Se limpia el contador de la cuenta tocada para no dejarla bloqueada a otras pruebas.
  await consultar("UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE correo = 'diego.reyes@correo.com'");
});

test('los tokens de sesión no pueden falsificarse ni reutilizarse tras el cierre', async () => {
  const cuenta = await crearCuenta('token');
  const me = await llamar('/api/auth/me', { token: cuenta.token });
  assert.equal(me.estado, 200);

  assert.equal((await llamar('/api/auth/me', { token: `${cuenta.token}x` })).estado, 401);
  assert.equal((await llamar('/api/auth/me', { token: 'a.b.c' })).estado, 401);
  assert.equal((await llamar('/api/auth/me', { cabeceras: { authorization: cuenta.token } })).estado, 401, 'exige el prefijo Bearer');

  await llamar('/api/auth/logout', { metodo: 'POST', token: cuenta.token });
  assert.equal((await llamar('/api/auth/me', { token: cuenta.token })).estado, 401, 'la sesión cerrada ya no sirve');
});

test('una cuenta no acumula sesiones indefinidamente', async () => {
  const cuenta = await crearCuenta('sesiones');
  const tokens = [cuenta.token];
  for (let i = 0; i < 7; i += 1) {
    const acceso = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo: cuenta.correo, clave: cuenta.clave } });
    assert.equal(acceso.estado, 200);
    tokens.push(acceso.datos.token);
  }

  const activas = await consultar('SELECT COUNT(*) AS total FROM sesiones WHERE cerrada_en IS NULL AND expira_en > CURRENT_TIMESTAMP', []);
  const propias = await consultar(
    'SELECT COUNT(*) AS total FROM sesiones WHERE usuario_id = $1 AND cerrada_en IS NULL', [cuenta.id],
  );
  assert.ok(Number(propias[0].total) <= 5, `se esperaba un tope de sesiones, hay ${propias[0].total}`);
  assert.equal((await llamar('/api/auth/me', { token: tokens[0] })).estado, 401, 'la sesión más antigua fue desalojada');
  assert.equal((await llamar('/api/auth/me', { token: tokens[tokens.length - 1] })).estado, 200);
  assert.ok(Number(activas[0].total) > 0);
});

test('el bloqueo por intentos y el límite por IP cortan la fuerza bruta', async () => {
  reiniciarLimites();
  const cuenta = await crearCuenta('bruta');

  const primerFallo = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo: cuenta.correo, clave: 'Clave.Equivocada.1' } });
  assert.equal(primerFallo.estado, 401);

  let bloqueado;
  for (let i = 0; i < 4; i += 1) {
    bloqueado = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo: cuenta.correo, clave: `Clave.Equivocada.${i}` } });
    if (bloqueado.estado === 403 || bloqueado.estado === 429) break;
  }
  assert.ok([403, 429].includes(bloqueado.estado), 'la cuenta o la IP deben quedar bloqueadas tras varios fallos');

  // Aunque la clave ya sea correcta, la cuenta bloqueada no puede entrar.
  const correctoConBloqueo = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo: cuenta.correo, clave: cuenta.clave } });
  assert.notEqual(correctoConBloqueo.estado, 200);

  // Ráfaga con correos distintos: el bloqueo por cuenta no interviene y actúa el
  // límite por IP, que sí responde 429 con Retry-After.
  let limite;
  for (let i = 0; i < 16; i += 1) {
    limite = await llamar('/api/auth/login', {
      metodo: 'POST',
      cuerpo: { correo: `rafaga${i}.${Date.now()}@correo.com`, clave: 'Clave.Incorrecta.De.Rafaga' },
    });
    if (limite.estado === 429) break;
  }
  assert.equal(limite.estado, 429, 'el límite por IP debe responder 429');
  assert.ok(Number(limite.cabeceras.get('retry-after')) >= 1, 'la respuesta debe indicar cuánto esperar');

  await llamar(`/api/users/${cuenta.id}/unlock`, { metodo: 'POST', token: sesion.tokenAdmin });
  reiniciarLimites();
  const restaurado = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo: cuenta.correo, clave: cuenta.clave } });
  assert.equal(restaurado.estado, 200, 'tras desbloquear y pasar la ventana, el titular vuelve a entrar');
});

test('el flujo de recuperación cambia la clave, caduca sesiones y el enlace es de un solo uso', async () => {
  const cuenta = await crearCuenta('recuperar', 'Clave.Inicial.2026');

  const solicitud = await llamar('/api/auth/forgot-password', { metodo: 'POST', cuerpo: { correo: cuenta.correo } });
  assert.equal(solicitud.estado, 202);
  assert.match(solicitud.datos.enlace, /#\/forgot-password\?token=[A-Za-z0-9_-]{20,}$/);
  const token = new URL(solicitud.datos.enlace).hash.split('token=')[1];

  const debil = await llamar('/api/auth/reset-password', { metodo: 'POST', cuerpo: { token, clave: 'corta' } });
  assert.equal(debil.estado, 400, 'la nueva clave también debe cumplir la política');

  const malo = await llamar('/api/auth/reset-password', { metodo: 'POST', cuerpo: { token: `${token}AAA`, clave: 'Clave.Nueva.2026' } });
  assert.equal(malo.estado, 400);

  const cambio = await llamar('/api/auth/reset-password', { metodo: 'POST', cuerpo: { token, clave: 'Clave.Nueva.2026' } });
  assert.equal(cambio.estado, 200);

  assert.equal((await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo: cuenta.correo, clave: 'Clave.Inicial.2026' } })).estado, 401, 'la clave anterior ya no vale');
  const nuevo = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo: cuenta.correo, clave: 'Clave.Nueva.2026' } });
  assert.equal(nuevo.estado, 200);

  // El token usado no sirve dos veces.
  const reuso = await llamar('/api/auth/reset-password', { metodo: 'POST', cuerpo: { token, clave: 'Clave.Otra.2026' } });
  assert.equal(reuso.estado, 400);
  assert.match(reuso.datos.error, /ya fue utilizado/i);

  // Las sesiones previas al cambio quedaron cerradas.
  assert.equal((await llamar('/api/auth/me', { token: cuenta.token })).estado, 401);
  await llamar('/api/auth/logout', { metodo: 'POST', token: nuevo.datos.token });
});

test('los cuerpos excesivos y el JSON roto se rechazan sin procesarlos', async () => {
  const grande = await llamar('/api/auth/login', { metodo: 'POST', crudo: JSON.stringify({ correo: 'a@b.sv', clave: 'x'.repeat(200000) }) });
  assert.equal(grande.estado, 413);

  const roto = await llamar('/api/auth/login', { metodo: 'POST', crudo: '{correo: sin comillas}' });
  assert.equal(roto.estado, 400);
  assert.ok(!roto.texto.includes('sin comillas'), 'el mensaje no copia el cuerpo recibido');

  const imagenEnorme = await llamar('/api/uploads', { metodo: 'POST', token: sesion.tokenVendedor ?? sesion.tokenAdmin, cuerpo: { archivo: 'A'.repeat(9 * 1024 * 1024) } });
  assert.equal(imagenEnorme.estado, 413);
});

test('las rutas privadas no filtran su existencia ni aceptan métodos raros', async () => {
  const desconocida = await llamar('/api/ruta-que-no-existe');
  assert.equal(desconocida.estado, 404);
  assert.equal(desconocida.datos.error, 'La ruta solicitada no existe en esta API.');

  const metodo = await llamar('/api/products', { metodo: 'DELETE' });
  assert.ok([403, 404, 405].includes(metodo.estado), `DELETE /api/products no debe borrar nada (${metodo.estado})`);
  const cuenta = await consultar('SELECT COUNT(*) AS total FROM productos');
  assert.ok(Number(cuenta[0].total) >= 8);

  const listado = await llamar('/uploads/');
  assert.equal(listado.estado, 404, 'no se listan los archivos del servidor');

  const trayendo = await llamar('/api/uploads/../src/config.js');
  assert.ok([400, 404].includes(trayendo.estado), 'no se puede salir del directorio de archivos');
});

test('nadie puede despojarse de su propio rol, estado o cuenta', async () => {
  const administradores = await llamar('/api/users?rol=administrador', { token: sesion.tokenAdmin });
  assert.ok(administradores.datos.usuarios.length >= 1);
  const propio = administradores.datos.usuarios.find((usuario) => usuario.correo === 'admin@correo.com');

  const cuenta = await crearCuenta('admin2');
  const ascender = await llamar(`/api/users/${cuenta.id}`, { metodo: 'PUT', token: sesion.tokenAdmin, cuerpo: { rol: 'administrador' } });
  assert.equal(ascender.estado, 200);
  assert.equal(ascender.datos.usuario.rol, 'administrador');

  // Autodegradarse está cerrado: evitaría toda supervisión del sistema.
  const miRol = await llamar(`/api/users/${propio.id}`, { metodo: 'PUT', token: sesion.tokenAdmin, cuerpo: { rol: 'comprador' } });
  assert.equal(miRol.estado, 400, 'no puedes cambiar tu propio rol');

  const miEstado = await llamar(`/api/users/${propio.id}/status`, { metodo: 'PATCH', token: sesion.tokenAdmin, cuerpo: { estado: 'suspendido' } });
  assert.equal(miEstado.estado, 400, 'no puedes cambiar tu propio estado');

  const miCuenta = await llamar(`/api/users/${propio.id}`, { metodo: 'DELETE', token: sesion.tokenAdmin });
  assert.equal(miCuenta.estado, 400, 'no puedes eliminar tu propia cuenta');

  // Con dos administradores, el otro sí puede suspenderse y volver a activarse.
  const suspender = await llamar(`/api/users/${cuenta.id}/status`, { metodo: 'PATCH', token: sesion.tokenAdmin, cuerpo: { estado: 'suspendido' } });
  assert.equal(suspender.estado, 200);
  const accesoSuspendida = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo: cuenta.correo, clave: cuenta.clave } });
  assert.equal(accesoSuspendida.estado, 403, 'una cuenta suspendida no inicia sesión');

  const reactivar = await llamar(`/api/users/${cuenta.id}`, { metodo: 'PUT', token: sesion.tokenAdmin, cuerpo: { estado: 'activo', rol: 'comprador' } });
  assert.equal(reactivar.estado, 200);

  const activos = await consultar(
    "SELECT COUNT(*) AS total FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE r.nombre = 'administrador' AND u.estado = 'activo'");
  assert.ok(Number(activos[0].total) >= 1, 'siempre queda al menos una cuenta de administración activa');

  // El cuerpo no reconocido se ignora: no admite campos mágicos de escalada.
  const escalada = await llamar(`/api/users/${cuenta.id}`, {
    metodo: 'PUT', token: sesion.tokenAdmin,
    cuerpo: { esSuperUsuario: true, permissions: ['*'], rol: 'comprador' },
  });
  assert.equal(escalada.estado, 200);
  assert.equal(escalada.datos.usuario.esSuperUsuario, undefined);
});

