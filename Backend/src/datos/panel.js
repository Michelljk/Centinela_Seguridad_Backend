import { consultar } from './conexion.js';

// Consultas agregadas de los paneles de vendedor y administración.
// Todo se calcula en PostgreSQL: el navegador nunca recibe precios inventados,
// solo resultados de la base de datos.

const RANGOS = ['week', 'month', 'quarter', 'year'];
const STOCK_BAJO = 6; // umbral de inventario crítico que avisa al vendedor
const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

const numero = (valor) => (valor === null || valor === undefined ? 0 : Number(valor));
const entero = (valor) => (valor === null || valor === undefined ? 0 : Number(valor));
const claveDia = (fecha) => new Date(fecha).toISOString().slice(0, 10);
const claveHora = (fecha) => {
  const f = new Date(fecha);
  return `${claveDia(f)}-${String(f.getHours()).padStart(2, '0')}`;
};

/** Ventana de tiempo del rango elegido y granularidad del gráfico. */
export const ventana = (rango, ahora = new Date()) => {
  const desde = new Date(ahora);
  if (rango === 'day') {
    desde.setHours(0, 0, 0, 0);
    return { desde, hasta: ahora, truncar: "date_trunc('hour', v.creado_en)", modo: 'horas' };
  }
  if (rango === 'month') {
    desde.setDate(desde.getDate() - 29);
    desde.setHours(0, 0, 0, 0);
    // Coincide con la etiqueta del selector: últimos 30 días, uno por barra.
    return { desde, hasta: ahora, truncar: "date_trunc('day', v.creado_en)", modo: 'mes-dias', puntos: 30 };
  }
  if (rango === 'quarter') {
    desde.setMonth(Math.floor(ahora.getMonth() / 3) * 3, 1);
    desde.setHours(0, 0, 0, 0);
    return { desde, hasta: ahora, truncar: "date_trunc('month', v.creado_en)", modo: 'meses' };
  }
  if (rango === 'year') {
    desde.setMonth(0, 1);
    desde.setHours(0, 0, 0, 0);
    return { desde, hasta: ahora, truncar: "date_trunc('month', v.creado_en)", modo: 'meses' };
  }
  desde.setDate(desde.getDate() - 6);
  desde.setHours(0, 0, 0, 0);
  return { desde, hasta: ahora, truncar: "date_trunc('day', v.creado_en)", modo: 'dias', puntos: 7 };
};

// La serie siempre está completa: los días o meses sin ventas valen 0,
// así el gráfico no exagera el rendimiento de un periodo.
const completarSerie = (ventanaRango, filas) => {
  const serie = [];
  const { modo } = ventanaRango;

  if (modo === 'horas') {
    const porHora = new Map(filas.map((fila) => [claveHora(fila.clave), numero(fila.ingresos)]));
    for (let hora = 0; hora < 24; hora += 1) {
      const clave = `${claveDia(ventanaRango.hasta)}-${String(hora).padStart(2, '0')}`;
      serie.push([`${hora}h`, numero(porHora.get(clave))]);
    }
    return serie;
  }

  const mapa = new Map(filas.map((fila) => [claveDia(fila.clave), numero(fila.ingresos)]));
  if (modo === 'meses') {
    const cursor = new Date(ventanaRango.desde.getFullYear(), ventanaRango.desde.getMonth(), 1);
    const ultimo = new Date(ventanaRango.hasta.getFullYear(), ventanaRango.hasta.getMonth(), 1);
    while (cursor <= ultimo && serie.length < 12) {
      const clave = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-01`;
      serie.push([MESES[cursor.getMonth()], numero(mapa.get(clave))]);
      cursor.setMonth(cursor.getMonth() + 1);
    }
    return serie;
  }
  const total = ventanaRango.puntos ?? 7;
  for (let indice = 0; indice < total; indice += 1) {
    const dia = new Date(ventanaRango.desde);
    dia.setDate(dia.getDate() + indice);
    // La semana muestra nombres de día; el mes, el número de cada día.
    const etiqueta = modo === 'dias' ? DIAS[dia.getDay()] : String(dia.getDate());
    serie.push([etiqueta, numero(mapa.get(claveDia(dia)))]);
  }
  return serie;
};

const filtroVendedor = (vendedorId) => (vendedorId ? 'AND v.vendedor_id = $3' : '');

const parametrosVentana = (ventanaRango, vendedorId) => (
  vendedorId ? [ventanaRango.desde, ventanaRango.hasta, vendedorId] : [ventanaRango.desde, ventanaRango.hasta]
);

/** Ingresos por periodo para las cuatro opciones del selector. */
export const tendencias = async (vendedorId = null) => {
  const ahora = new Date();
  const resultado = {};
  for (const rango of RANGOS) {
    const ventanaRango = ventana(rango, ahora);
    const filas = await consultar(`
      SELECT ${ventanaRango.truncar} AS clave, COALESCE(ROUND(SUM(v.importe), 2), 0) AS ingresos
      FROM v_ventas_por_vendedor v
      WHERE v.creado_en >= $1 AND v.creado_en <= $2 ${filtroVendedor(vendedorId)}
      GROUP BY 1
      ORDER BY 1`, parametrosVentana(ventanaRango, vendedorId));
    resultado[rango] = completarSerie(ventanaRango, filas);
  }
  return resultado;
};

/** Ventas con una fila por producto de cada pedido (fuente de la tabla y del ranking). */
export const ventas = async ({ vendedorId = null, rango = 'month', limite = 60 } = {}) => {
  const ventanaRango = ventana(rango);
  const tope = Math.min(Math.max(entero(limite), 1), 200);
  const filas = await consultar(`
    SELECT v.item_id, v.pedido_id, v.folio, v.comprador, v.comprador_correo, v.producto_id, v.producto,
           v.categoria, v.precio_unitario, v.cantidad, v.importe, v.estado_pedido, v.creado_en,
           v.direccion_envio, v.metodo_pago, v.metodo_pago_detalle, v.estado_pago
    FROM v_ventas_por_vendedor v
    WHERE v.creado_en >= $1 AND v.creado_en <= $2 ${filtroVendedor(vendedorId)}
    ORDER BY v.creado_en DESC, v.pedido_id DESC, v.item_id
    LIMIT $${vendedorId ? 4 : 3}`,
  vendedorId ? [...parametrosVentana(ventanaRango, vendedorId), tope] : [...parametrosVentana(ventanaRango, vendedorId), tope]);
  return filas.map((fila) => ({
    itemId: fila.item_id,
    pedidoId: fila.pedido_id,
    folio: fila.folio,
    comprador: fila.comprador,
    compradorCorreo: fila.comprador_correo,
    productoId: fila.producto_id,
    producto: fila.producto,
    categoria: fila.categoria,
    precioUnitario: numero(fila.precio_unitario),
    cantidad: entero(fila.cantidad),
    importe: numero(fila.importe),
    estado: fila.estado_pedido,
    creadoEn: fila.creado_en,
    // El vendedor prepara el envío con estos datos, congelados en el pedido.
    direccionEnvio: fila.direccion_envio ?? null,
    metodoPago: fila.metodo_pago ?? null,
    metodoPagoDetalle: fila.metodo_pago_detalle ?? null,
    estadoPago: fila.estado_pago ?? null,
  }));
};

/** Pedidos en los que el vendedor tiene productos pendientes de enviar. */
export const pedidos = async ({ vendedorId = null, rango = 'year', limite = 100 } = {}) => {
  const ventanaRango = ventana(rango);
  const tope = Math.min(Math.max(entero(limite), 1), 200);
  const filas = await consultar(`
    SELECT v.pedido_id, v.folio, v.comprador, v.producto_id, v.producto, v.cantidad, v.importe,
           v.estado_pedido, v.creado_en, v.direccion_envio, v.metodo_pago, v.metodo_pago_detalle, v.estado_pago
    FROM v_ventas_por_vendedor v
    WHERE v.creado_en >= $1 AND v.creado_en <= $2 ${filtroVendedor(vendedorId)}
    ORDER BY v.creado_en DESC, v.pedido_id DESC
    LIMIT $${vendedorId ? 4 : 3}`,
  vendedorId ? [...parametrosVentana(ventanaRango, vendedorId), tope] : [...parametrosVentana(ventanaRango, vendedorId), tope]);
  return filas.map((fila) => ({
    pedidoId: fila.pedido_id,
    folio: fila.folio,
    comprador: fila.comprador,
    productoId: fila.producto_id,
    producto: fila.producto,
    cantidad: entero(fila.cantidad),
    importe: numero(fila.importe),
    estado: fila.estado_pedido,
    creadoEn: fila.creado_en,
    // El vendedor prepara el envío con estos datos, congelados en el pedido.
    direccionEnvio: fila.direccion_envio ?? null,
    metodoPago: fila.metodo_pago ?? null,
    metodoPagoDetalle: fila.metodo_pago_detalle ?? null,
    estadoPago: fila.estado_pago ?? null,
  }));
};

/** Reseñas de los productos del vendedor (KPI de calificación y desglose). */
export const resenas = async (vendedorId, limite = 40) => {
  const tope = Math.min(Math.max(entero(limite), 1), 200);
  const filas = await consultar(`
    SELECT r.id, r.producto_id, p.nombre AS producto, u.nombre AS autor, u.correo AS autor_correo,
           r.estrellas, r.comentario, r.creado_en
    FROM resenas r
    JOIN productos p ON p.id = r.producto_id
    JOIN usuarios u ON u.id = r.usuario_id
    WHERE p.vendedor_id = $1
    ORDER BY r.creado_en DESC
    LIMIT $2`, [vendedorId, tope]);
  return filas.map((fila) => ({
    id: fila.id,
    productoId: fila.producto_id,
    producto: fila.producto,
    autor: fila.autor,
    autorCorreo: fila.autor_correo,
    estrellas: entero(fila.estrellas),
    comentario: fila.comentario,
    creadoEn: fila.creado_en,
  }));
};

/** Indicadores del panel de vendedor para un rango concreto. */
export const kpisVendedor = async (vendedorId, rango = 'month') => {
  const ventanaRango = ventana(rango);
  const [periodo, catalogo, opinion] = await Promise.all([
    consultar(`
      SELECT COALESCE(ROUND(SUM(v.importe), 2), 0) AS ingresos,
             COUNT(DISTINCT v.pedido_id) AS pedidos,
             COALESCE(SUM(v.cantidad), 0) AS unidades,
             COUNT(DISTINCT v.pedido_id) FILTER (WHERE v.estado_pedido = 'pendiente') AS por_enviar
      FROM v_ventas_por_vendedor v
      WHERE v.vendedor_id = $1 AND v.creado_en >= $2 AND v.creado_en <= $3`,
    [vendedorId, ventanaRango.desde, ventanaRango.hasta]),
    consultar(`
      SELECT COUNT(*) FILTER (WHERE estado = 'publicado' AND stock > 0) AS activos,
             COUNT(*) FILTER (WHERE estado = 'publicado' AND stock < $2) AS stock_bajo,
             COUNT(*) FILTER (WHERE estado = 'pausado') AS pausados,
             COUNT(*) AS total
      FROM productos WHERE vendedor_id = $1`, [vendedorId, STOCK_BAJO]),
    consultar(`
      SELECT COALESCE(ROUND(AVG(r.estrellas), 1), 0) AS calificacion, COUNT(r.id) AS resenas
      FROM resenas r JOIN productos p ON p.id = r.producto_id
      WHERE p.vendedor_id = $1`, [vendedorId]),
  ]);

  const ingresos = numero(periodo[0].ingresos);
  const pedidosTotales = entero(periodo[0].pedidos);

  return {
    rango,
    desde: ventanaRango.desde,
    hasta: ventanaRango.hasta,
    ingresos,
    ingresosTexto: ingresos.toLocaleString('es-MX', { maximumFractionDigits: 2 }),
    pedidos: pedidosTotales,
    unidades: entero(periodo[0].unidades),
    porEnviar: entero(periodo[0].por_enviar),
    ticketPromedio: pedidosTotales ? Number((ingresos / pedidosTotales).toFixed(2)) : 0,
    productosActivos: entero(catalogo[0].activos),
    stockBajo: entero(catalogo[0].stock_bajo),
    productosPausados: entero(catalogo[0].pausados),
    productos: entero(catalogo[0].total),
    calificacion: numero(opinion[0].calificacion),
    resenas: entero(opinion[0].resenas),
  };
};

/** Indicadores generales del marketplace para el panel de administración. */
export const metricasAdmin = async () => {
  const [filas] = await consultar(`
    SELECT
      COALESCE((SELECT ROUND(SUM(i.importe), 2) FROM pedido_items i
                JOIN pedidos p ON p.id = i.pedido_id WHERE p.estado <> 'cancelado'), 0) AS ingresos,
      COALESCE((SELECT ROUND(SUM(i.importe), 2) FROM pedido_items i
                JOIN pedidos p ON p.id = i.pedido_id
                WHERE p.estado <> 'cancelado' AND p.creado_en >= DATE_TRUNC('month', CURRENT_DATE)), 0) AS ingresos_mes,
      COALESCE((SELECT ROUND(SUM(i.importe), 2) FROM pedido_items i
                JOIN pedidos p ON p.id = i.pedido_id
                WHERE p.estado <> 'cancelado'
                  AND p.creado_en >= DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '1 month'
                  AND p.creado_en <  DATE_TRUNC('month', CURRENT_DATE)), 0) AS ingresos_mes_anterior,
      (SELECT COUNT(*) FROM usuarios) AS usuarios,
      (SELECT COUNT(*) FROM usuarios WHERE creado_en >= CURRENT_DATE - INTERVAL '7 days') AS nuevos_usuarios,
      (SELECT COUNT(*) FROM usuarios WHERE estado = 'suspendido') AS suspendidos,
      (SELECT COUNT(*) FROM productos) AS publicaciones,
      (SELECT COUNT(*) FROM productos WHERE estado = 'publicado') AS activas,
      (SELECT COUNT(*) FROM productos WHERE estado = 'pausado') AS pausadas,
      (SELECT COUNT(*) FROM reportes WHERE estado IN ('abierto', 'en_revision')) AS reportes_abiertos,
      (SELECT COUNT(*) FROM pedidos WHERE estado = 'pendiente') AS pedidos_pendientes`);

  const mesActual = numero(filas.ingresos_mes);
  const mesAnterior = numero(filas.ingresos_mes_anterior);
  const variacion = mesAnterior > 0
    ? Number((((mesActual - mesAnterior) / mesAnterior) * 100).toFixed(1))
    : (mesActual > 0 ? 100 : 0);

  return {
    ingresos: numero(filas.ingresos),
    ingresosMes: mesActual,
    variacionMes: variacion,
    usuarios: entero(filas.usuarios),
    nuevosUsuarios: entero(filas.nuevos_usuarios),
    suspendidos: entero(filas.suspendidos),
    publicaciones: entero(filas.publicaciones),
    publicacionesActivas: entero(filas.activas),
    publicacionesPausadas: entero(filas.pausadas),
    reportesAbiertos: entero(filas.reportes_abiertos),
    pedidosPendientes: entero(filas.pedidos_pendientes),
  };
};

export const rangoValido = (valor) => (RANGOS.includes(valor) ? valor : 'month');
