import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { crearApp } from '../src/app.js';
import { cerrarPool } from '../src/datos/conexion.js';

// Pruebas de integración de los endpoints de panel, reportes, reseñas y subidas.
// Se apoya en los datos sembrados: vendedor 2 (Nexo Digital) y vendedor 4 (PC Forge).

let servidor;
let base;
const sesion = {};

before(async () => {
  servidor = crearApp().listen(0);
  await new Promise((resolver) => servidor.once('listening', resolver));
  base = `http://127.0.0.1:${servidor.address().port}`;

  const entrar = async (correo, clave) => {
    const respuesta = await llamar('/api/auth/login', { metodo: 'POST', cuerpo: { correo, clave } });
    if (respuesta.estado !== 200) throw new Error(`No se pudo iniciar sesión con ${correo}: ${respuesta.estado}`);
    return respuesta.datos.token;
  };

  sesion.tokenAdmin = await entrar('admin@correo.com', 'Admin.2026');
  sesion.tokenVendedor = await entrar('vendedor@correo.com', 'Vendedor.2026');
  sesion.tokenVendedor2 = await entrar('pixelstore@correo.com', 'Vendedor.2026');
  sesion.tokenComprador = await entrar('alex.garcia@correo.com', 'Cliente.2026');
});

after(async () => {
  await new Promise((resolver) => servidor.close(resolver));
  await cerrarPool();
});

const llamar = async (ruta, { metodo = 'GET', token, cuerpo, cabeceras = {} } = {}) => {
  const respuesta = await fetch(`${base}${ruta}`, {
    method: metodo,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...cabeceras,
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

// ---------------------------------------------------------------------------
// Panel de vendedor
// ---------------------------------------------------------------------------

test('el panel de vendedor exige sesión y rol adecuado', async () => {
  assert.equal((await llamar('/api/seller/dashboard')).estado, 401);
  assert.equal((await llamar('/api/seller/dashboard', { token: sesion.tokenComprador })).estado, 403);
  assert.equal((await llamar('/api/seller/dashboard', { token: sesion.tokenVendedor })).estado, 200);
  assert.equal((await llamar('/api/seller/dashboard', { token: sesion.tokenAdmin })).estado, 200);
});

test('el panel de vendedor devuelve KPIs, tendencias, ventas, pedidos y reseñas', async () => {
  const respuesta = await llamar('/api/seller/dashboard?range=month', { token: sesion.tokenVendedor });
  const { kpis, tendencias, ventas, pedidos, resenas } = respuesta.datos;

  assert.equal(respuesta.estado, 200);
  for (const clave of ['ingresos', 'pedidos', 'porEnviar', 'productosActivos', 'stockBajo', 'calificacion', 'resenas']) {
    assert.equal(typeof kpis[clave], 'number', `kpis.${clave} debe ser numérico`);
  }
  assert.ok(kpis.ingresos > 0, 'Nexo Digital tiene ventas en el periodo');
  assert.equal(tendencias.week.length, 7, 'la serie semanal siempre tiene siete puntos');
  // "Últimos 30 días" del selector: una barra por día.
  assert.equal(tendencias.month.length, 30);
  assert.match(String(tendencias.month[0][0]), /^\d{1,2}$/);
  assert.equal(tendencias.week.length, 7);
  assert.equal(tendencias.year.length, 11, 'los meses transcurridos del año');
  assert.ok(tendencias.year.every(([etiqueta, valor]) => typeof etiqueta === 'string' && typeof valor === 'number'));
  assert.ok(ventas.length > 0);
  assert.equal(ventas[0].productoId !== undefined, true);
  assert.ok(pedidos.every((pedido) => typeof pedido.folio === 'string'));
  assert.ok(resenas.every((resena) => resena.estrellas >= 1 && resena.estrellas <= 5));
});

test('un vendedor no puede leer las ventas de otro vendedor', async () => {
  const propio = await llamar('/api/seller/dashboard?range=year', { token: sesion.tokenVendedor });
  const catalogo = await llamar('/api/products/manage', { token: sesion.tokenVendedor });
  const idsPropios = new Set(catalogo.datos.products.map((producto) => Number(producto.id)));

  assert.ok(idsPropios.size > 0, 'el vendedor tiene publicaciones propias');
  assert.ok(propio.datos.ventas.length > 0);
  assert.ok(
    propio.datos.ventas.every((venta) => idsPropios.has(Number(venta.productoId))),
    'todas las ventas devueltas son de productos del vendedor autenticado',
  );
  assert.ok(propio.datos.resenas.every((resena) => idsPropios.has(Number(resena.productoId))));
});

test('el administrador puede inspeccionar otra tienda y un rango inválido cae al predeterminado', async () => {
  const admin = await llamar('/api/seller/dashboard?sellerId=4&range=year', { token: sesion.tokenAdmin });
  assert.equal(admin.estado, 200);
  assert.equal(admin.datos.vendedorId, 4);

  const propio = await llamar('/api/seller/dashboard?sellerId=4', { token: sesion.tokenVendedor });
  assert.equal(propio.datos.vendedorId, 2, 'un vendedor no cambia de tienda con sellerId');

  const rangoRaro = await llamar('/api/seller/dashboard?range=0%27%20OR%201%3D1--', { token: sesion.tokenVendedor });
  assert.equal(rangoRaro.datos.kpis.rango, 'month');
});

// ---------------------------------------------------------------------------
// Panel de administración
// ---------------------------------------------------------------------------

test('el panel de administración es exclusivo del rol administrador', async () => {
  assert.equal((await llamar('/api/admin/dashboard')).estado, 401);
  assert.equal((await llamar('/api/admin/dashboard', { token: sesion.tokenVendedor })).estado, 403);
  assert.equal((await llamar('/api/admin/sales', { token: sesion.tokenVendedor })).estado, 403);

  const respuesta = await llamar('/api/admin/dashboard', { token: sesion.tokenAdmin });
  const { metricas, tendencias, ventas } = respuesta.datos;
  assert.equal(respuesta.estado, 200);
  assert.ok(metricas.ingresos > 0);
  assert.ok(metricas.usuarios >= 17, 'los 17 usuarios sembrados');
  assert.ok(metricas.publicaciones >= 8);
  assert.ok(typeof metricas.variacionMes === 'number');
  assert.ok(Number.isFinite(metricas.reportesAbiertos));
  assert.equal(tendencias.week.length, 7);
  assert.ok(ventas.length >= 10, 'las ventas globales superan a las de un solo vendedor');
});

// ---------------------------------------------------------------------------
// Reportes
// ---------------------------------------------------------------------------

let reportePrueba;

test('cualquier cuenta autenticada puede reportar contenido existente', async () => {
  const sinSesion = await llamar('/api/reports', { metodo: 'POST', cuerpo: { tipo: 'producto', referencia: 2, motivo: 'La fotografía no corresponde al producto anunciado.' } });
  assert.equal(sinSesion.estado, 401);

  const creado = await llamar('/api/reports', {
    metodo: 'POST',
    token: sesion.tokenComprador,
    cuerpo: { tipo: 'producto', referencia: 2, motivo: 'La fotografía no corresponde al producto anunciado.' },
  });
  assert.equal(creado.estado, 201);
  assert.equal(creado.datos.reporte.estado, 'abierto');
  assert.match(creado.datos.reporte.asunto, /^Publicación #2$/);
  reportePrueba = creado.datos.reporte.id;

  const duplicado = await llamar('/api/reports', {
    metodo: 'POST',
    token: sesion.tokenComprador,
    cuerpo: { tipo: 'producto', referencia: 2, motivo: 'Vuelvo a reportar exactamente lo mismo, por si acaso.' },
  });
  assert.equal(duplicado.estado, 409);
});

test('se rechazan referencias inexistentes, motivos cortos y tipos inventados', async () => {
  const inexistente = await llamar('/api/reports', {
    metodo: 'POST', token: sesion.tokenComprador,
    cuerpo: { tipo: 'producto', referencia: 999999, motivo: 'Este producto no existe en el catálogo.' },
  });
  assert.equal(inexistente.estado, 400);

  const motivo = await llamar('/api/reports', {
    metodo: 'POST', token: sesion.tokenComprador,
    cuerpo: { tipo: 'producto', referencia: 2, motivo: 'corto' },
  });
  assert.equal(motivo.estado, 400);

  const tipo = await llamar('/api/reports', {
    metodo: 'POST', token: sesion.tokenComprador,
    cuerpo: { tipo: 'nave espacial', referencia: 2, motivo: 'Un tipo de reporte que la API no conoce.' },
  });
  assert.equal(tipo.estado, 400);
});

test('un comprador solo ve sus reportes y no puede resolverlos', async () => {
  const propios = await llamar('/api/reports', { token: sesion.tokenComprador });
  assert.equal(propios.estado, 200);
  assert.ok(propios.datos.reportes.length >= 1);
  assert.ok(propios.datos.reportes.every((reporte) => reporte.autor.id > 0));

  const ajenos = await llamar('/api/reports/2', { token: sesion.tokenComprador });
  assert.equal(ajenos.estado, 403, 'no puede leer el reporte de otra cuenta');

  const moderar = await llamar(`/api/reports/${reportePrueba}`, {
    metodo: 'PATCH', token: sesion.tokenComprador, cuerpo: { estado: 'resuelto', resolucion: 'Yo mismo me resuelvo el reporte.' },
  });
  assert.equal(moderar.estado, 403);
});

test('el administrador modera con estados válidos y resolución obligatoria', async () => {
  const todos = await llamar('/api/reports', { token: sesion.tokenAdmin });
  assert.ok(todos.datos.reportes.length > 1, 'el administrador ve los reportes de todos');

  const sinResolucion = await llamar(`/api/reports/${reportePrueba}`, {
    metodo: 'PATCH', token: sesion.tokenAdmin, cuerpo: { estado: 'resuelto' },
  });
  assert.equal(sinResolucion.estado, 400);

  const revision = await llamar(`/api/reports/${reportePrueba}`, {
    metodo: 'PATCH', token: sesion.tokenAdmin, cuerpo: { estado: 'en_revision' },
  });
  assert.equal(revision.estado, 200);

  const cerrar = await llamar(`/api/reports/${reportePrueba}`, {
    metodo: 'PATCH', token: sesion.tokenAdmin,
    cuerpo: { estado: 'resuelto', resolucion: 'Se corrigió la fotografía de la publicación.' },
  });
  assert.equal(cerrar.estado, 200);
  assert.notEqual(cerrar.datos.reporte.resueltoEn, null);

  const reabrir = await llamar(`/api/reports/${reportePrueba}`, {
    metodo: 'PATCH', token: sesion.tokenAdmin, cuerpo: { estado: 'abierto' },
  });
  assert.equal(reabrir.estado, 409, 'un reporte cerrado no se reabre por API');

  const estadoFalso = await llamar(`/api/reports/${reportePrueba}`, {
    metodo: 'PATCH', token: sesion.tokenAdmin, cuerpo: { estado: 'secretario' },
  });
  assert.equal(estadoFalso.estado, 400);

  const resumen = await llamar('/api/reports/resumen', { token: sesion.tokenAdmin });
  assert.equal(resumen.estado, 200);
  assert.ok(resumen.datos.resumen.total >= 6);
  assert.equal((await llamar('/api/reports/resumen', { token: sesion.tokenVendedor })).estado, 403);
});

test('los filtros de reporte solo aceptan valores conocidos', async () => {
  const estado = await llamar('/api/reports?estado=resuelto', { token: sesion.tokenAdmin });
  assert.ok(estado.datos.reportes.every((reporte) => reporte.estado === 'resuelto'));
  const inventado = await llamar('/api/reports?estado=todos%27', { token: sesion.tokenAdmin });
  assert.equal(inventado.estado, 400);
  const tipo = await llamar('/api/reports?tipo=producto&busqueda=MacBook', { token: sesion.tokenAdmin });
  assert.equal(tipo.estado, 200);
});

// ---------------------------------------------------------------------------
// Reseñas
// ---------------------------------------------------------------------------

let resenaPrueba;

test('las reseñas de un producto son públicas y validan el identificador', async () => {
  const publicas = await llamar('/api/products/2/reviews');
  assert.equal(publicas.estado, 200);
  assert.ok(publicas.datos.total >= 1);
  assert.ok(publicas.datos.average >= 1 && publicas.datos.average <= 5);
  assert.equal(Object.keys(publicas.datos.distribution).length, 5);
  assert.equal((await llamar('/api/products/99999/reviews')).estado, 404);
  assert.equal((await llamar('/api/products/NaN/reviews')).estado, 400);
});

test('no se puede reseñar la propia publicación ni repetir la reseña', async () => {
  const propia = await llamar('/api/products/1/reviews', {
    metodo: 'POST', token: sesion.tokenVendedor,
    cuerpo: { estrellas: 5, comentario: 'Mejor producto del mundo, lo digo yo que lo vendo.' },
  });
  assert.equal(propia.estado, 403);

  const creada = await llamar('/api/products/4/reviews', {
    metodo: 'POST', token: sesion.tokenComprador,
    cuerpo: { estrellas: 4, comentario: 'Buena nitidez, el soporte podría girar más.' },
  });
  assert.equal(creada.estado, 201);
  assert.equal(creada.datos.review.autor.nombre, 'Alex García');
  resenaPrueba = creada.datos.review.id;

  // La misma cuenta, sobre el mismo producto: la base lo impide (índice único).
  const repetida = await llamar('/api/products/4/reviews', {
    metodo: 'POST', token: sesion.tokenComprador,
    cuerpo: { estrellas: 1, comentario: 'Cambio de opinión a mitad de la prueba.' },
  });
  assert.equal(repetida.estado, 409);

  const estrellas = await llamar('/api/products/7/reviews', {
    metodo: 'POST', token: sesion.tokenComprador, cuerpo: { estrellas: 9, comentario: 'Calificación fuera de rango.' },
  });
  assert.equal(estrellas.estado, 400);

  const anonimato = await llamar('/api/products/7/reviews', {
    metodo: 'POST', cuerpo: { estrellas: 5, comentario: 'Reseña sin sesión iniciada.' },
  });
  assert.equal(anonimato.estado, 401);
});

test('el autor edita su reseña y nadie más puede borrarla', async () => {
  const ajena = await llamar(`/api/reviews/${resenaPrueba}`, {
    metodo: 'PUT', token: sesion.tokenVendedor, cuerpo: { estrellas: 1, comentario: 'Cambio la opinión de otra persona.' },
  });
  assert.equal(ajena.estado, 403);

  const editada = await llamar(`/api/reviews/${resenaPrueba}`, {
    metodo: 'PUT', token: sesion.tokenComprador, cuerpo: { estrellas: 5, comentario: 'Tras unas semanas, excelente compra.' },
  });
  assert.equal(editada.estado, 200);
  assert.equal(editada.datos.review.estrellas, 5);

  const borrarAjeno = await llamar(`/api/reviews/${resenaPrueba}`, { metodo: 'DELETE', token: sesion.tokenVendedor });
  assert.equal(borrarAjeno.estado, 403);

  const borrar = await llamar(`/api/reviews/${resenaPrueba}`, { metodo: 'DELETE', token: sesion.tokenComprador });
  assert.equal(borrar.estado, 204);
});

// ---------------------------------------------------------------------------
// Subida de imágenes
// ---------------------------------------------------------------------------

const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';

test('las imágenes solo se aceptan de un vendedor autenticado y con firma válida', async () => {
  assert.equal((await llamar('/api/uploads', { metodo: 'POST', cuerpo: { archivo: PNG_1PX } })).estado, 401);
  assert.equal((await llamar('/api/uploads', { metodo: 'POST', token: sesion.tokenComprador, cuerpo: { archivo: PNG_1PX } })).estado, 403);

  const noEsImagen = await llamar('/api/uploads', {
    metodo: 'POST', token: sesion.tokenVendedor,
    cuerpo: { archivo: Buffer.from('<svg onload="alert(1)">engaño</svg>').toString('base64') },
  });
  assert.equal(noEsImagen.estado, 400);
  assert.match(noEsImagen.datos.error, /PNG, JPG o WebP/);

  const vacio = await llamar('/api/uploads', { metodo: 'POST', token: sesion.tokenVendedor, cuerpo: {} });
  assert.equal(vacio.estado, 400);

  const subida = await llamar('/api/uploads', {
    metodo: 'POST', token: sesion.tokenVendedor,
    cuerpo: { archivo: `data:image/png;base64,${PNG_1PX}` },
  });
  // 201 la primera vez; 200 si el binario ya estaba en el servidor (deduplicación).
  assert.ok([200, 201].includes(subida.estado), `estado inesperado ${subida.estado}: ${subida.texto}`);
  assert.match(subida.datos.url, /^\/uploads\/[a-f0-9]{32}\.png$/);

  // El mismo binario en base64 plano no duplica el archivo en disco.
  const repetida = await llamar('/api/uploads', { metodo: 'POST', token: sesion.tokenVendedor, cuerpo: { archivo: PNG_1PX } });
  assert.equal(repetida.estado, 200);
  assert.equal(repetida.datos.duplicada, true);
  assert.equal(repetida.datos.url, subida.datos.url);

  const servida = await llamar(subida.datos.url);
  assert.equal(servida.estado, 200);
  assert.equal(servida.cabeceras.get('content-type'), 'image/png');
  assert.equal(servida.cabeceras.get('x-content-type-options'), 'nosniff');
  assert.match(servida.cabeceras.get('content-security-policy'), /sandbox/);

  assert.equal((await llamar('/uploads/noexiste.png')).estado, 404);
});

test('una imagen enlazada a un producto conserva el dominio interno', async () => {
  const subida = await llamar('/api/uploads', { metodo: 'POST', token: sesion.tokenVendedor, cuerpo: { archivo: PNG_1PX } });
  const url = subida.datos.url;

  const mala = await llamar('/api/products', {
    metodo: 'POST', token: sesion.tokenVendedor,
    cuerpo: { name: 'Prueba URL insegura', price: 100, stock: 1, categoryId: 3, image: 'javascript:alert(1)' },
  });
  assert.equal(mala.estado, 400, 'se rechazan esquemas de URL peligrosos');

  const buena = await llamar('/api/products', {
    metodo: 'POST', token: sesion.tokenVendedor,
    cuerpo: { name: 'Prueba imagen propia', price: 111, stock: 2, categoryId: 3, image: url },
  });
  assert.equal(buena.estado, 201);
  assert.equal(buena.datos.product.image, url);
  const borrado = await llamar(`/api/products/${buena.datos.product.id}`, { metodo: 'DELETE', token: sesion.tokenVendedor });
  assert.equal(borrado.estado, 204);
});

// ---------------------------------------------------------------------------
// Estado de pedidos
// ---------------------------------------------------------------------------

test('el vendedor marca enviado solo un pedido con productos propios', async () => {
  assert.equal((await llamar('/api/orders/2/status', { metodo: 'PATCH', token: sesion.tokenVendedor, cuerpo: { estado: 'completado' } })).estado, 403);

  const invalido = await llamar('/api/orders/4/status', { metodo: 'PATCH', token: sesion.tokenVendedor, cuerpo: { estado: 'teletransportado' } });
  assert.equal(invalido.estado, 400);

  // Pedido 4 (TM-2026-00836) contiene el producto 6 de Nexo Digital y está pendiente de envío.
  const enviar = await llamar('/api/orders/4/status', { metodo: 'PATCH', token: sesion.tokenVendedor, cuerpo: { estado: 'en_camino' } });
  assert.equal(enviar.estado, 200);

  const completo = await llamar('/api/orders/4/status', { metodo: 'PATCH', token: sesion.tokenVendedor, cuerpo: { estado: 'completado' } });
  assert.equal(completo.estado, 403, 'el vendedor no cierra la venta');

  const admin = await llamar('/api/orders/4/status', { metodo: 'PATCH', token: sesion.tokenAdmin, cuerpo: { estado: 'completado' } });
  assert.equal(admin.estado, 200);

  // Se devuelve el pedido a su estado original para no romper los datos sembrados.
  await llamar('/api/orders/4/status', { metodo: 'PATCH', token: sesion.tokenAdmin, cuerpo: { estado: 'en_camino' } });

  const inexistente = await llamar('/api/orders/5555/status', { metodo: 'PATCH', token: sesion.tokenAdmin, cuerpo: { estado: 'completado' } });
  assert.equal(inexistente.estado, 403, 'sin pertenencia no se revela si el pedido existe');
});
