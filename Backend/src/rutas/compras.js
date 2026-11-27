import { Router } from 'express';
import { pool } from '../datos/conexion.js';
import { autenticar } from '../intermediarios/autenticar.js';
import { exigirRol, requerirAuth } from '../intermediarios/autorizacion.js';
import { ErrorHttp } from '../intermediarios/error.js';
import { sanitizarEntrada } from '../seguridad/entrada.js';
import { roles, estadosPedido } from '../config.js';
import { calcularTotales, centavosDe, importe, normalizarProductos } from '../datos/calculo-compras.js';
import { limpiarTexto, sinMarcado } from '../validar/texto.js';
import * as direcciones from '../datos/direcciones.js';
import * as metodos from '../datos/metodos.js';

const router = Router();
const puedeVerFacturas = exigirRol(roles.comprador, roles.administrador);
const idValido = (valor) => /^[1-9]\d{0,8}$/.test(String(valor));

// Catálogo disponible; el stock y los precios proceden de la base, no del navegador.
const catalogo = async (_req, res, next) => {
  try {
    const resultado = await pool.query(`
      SELECT id, nombre, precio, stock, estado
      FROM productos WHERE estado = 'publicado' AND stock > 0 ORDER BY id`);
    res.json({ products: resultado.rows.map((fila) => ({
      id: fila.id, name: fila.nombre, price: fila.precio, stock: fila.stock, active: true,
    })) });
  } catch (error) { next(error); }
};
router.get(['/productos', '/products'], catalogo);

// Se interpreta el token si viene, pero NO se bloquean aquí las rutas ajenas:
// un /api/desconocido debe terminar en 404 y no en 401.
router.use(autenticar, sanitizarEntrada);
const autenticado = [requerirAuth];

const facturaPorPedido = async (id, usuario, conexion = pool) => {
  const cabecera = await conexion.query(`
    SELECT p.id, p.folio, p.estado, p.subtotal, p.envio, p.descuento, p.total, p.creado_en,
           COALESCE(p.direccion_completa, p.direccion) AS direccion_envio, p.nota, p.metodo_pago,
           p.metodo_pago_detalle, p.estado_pago, p.confirmado_en,
           u.nombre AS comprador_nombre, u.correo AS comprador_correo
    FROM pedidos p JOIN usuarios u ON u.id = p.comprador_id
    WHERE p.id = $1 AND (p.comprador_id = $2 OR $3 = 'administrador')
  `, [id, usuario.id, usuario.rol]);
  if (!cabecera.rows.length) return null;
  const p = cabecera.rows[0];
  const detalles = await conexion.query(`
    SELECT i.producto_id, i.nombre_producto, i.precio_unitario, i.cantidad, i.importe,
           c.nombre AS categoria, pv.tienda AS vendedor
    FROM pedido_items i
    LEFT JOIN productos pr ON pr.id = i.producto_id
    LEFT JOIN categorias c ON c.id = pr.categoria_id
    LEFT JOIN perfiles_vendedor pv ON pv.usuario_id = pr.vendedor_id
    WHERE i.pedido_id = $1 ORDER BY i.id
  `, [id]);
  return {
    id: String(p.id), orderId: String(p.id), number: p.folio,
    createdAt: p.creado_en, status: p.estado,
    buyer: { name: p.comprador_nombre, email: p.comprador_correo },
    subtotal: p.subtotal, shipping: p.envio, discount: p.descuento, total: p.total,
    shippingAddress: p.direccion_envio ?? null,
    note: p.nota ?? '',
    payment: p.metodo_pago ? {
      type: p.metodo_pago, detail: p.metodo_pago_detalle, status: p.estado_pago, confirmedAt: p.confirmado_en,
    } : null,
    items: detalles.rows.map((i) => ({
      productId: i.producto_id, name: i.nombre_producto, category: i.categoria ?? '',
      seller: i.vendedor ?? '', quantity: i.cantidad, unitPrice: i.precio_unitario,
      lineTotal: i.importe,
    })),
  };
};

const comprar = async (req, res, next) => {
  let productos;
  try { productos = normalizarProductos(req.body); }
  catch (error) { return next(new ErrorHttp(400, error.message)); }

  let conexion;
  let pedidoId;
  try {
    conexion = await pool.connect();
    await conexion.query('BEGIN');
    const lineas = [];
    for (const item of productos) {
      const consulta = await conexion.query(`
        SELECT pr.id, pr.nombre, pr.precio, pr.stock, pr.estado, u.estado AS estado_tienda
        FROM productos pr
        JOIN usuarios u ON u.id = pr.vendedor_id
        WHERE pr.id = $1
        FOR UPDATE OF pr
      `, [item.id]);
      const producto = consulta.rows[0];
      if (!producto || producto.estado !== 'publicado') {
        throw new ErrorHttp(404, `Producto ${item.id} no disponible.`);
      }
      if (producto.estado_tienda !== 'activo') {
        throw new ErrorHttp(409, `La tienda de ${producto.nombre} aún no está aprobada para vender.`);
      }
      if (producto.stock < item.cantidad) {
        throw new ErrorHttp(409, `Stock insuficiente para ${producto.nombre}.`);
      }
      lineas.push({ ...producto, cantidad: item.cantidad });
    }
    let totales;
    try { totales = calcularTotales(lineas); }
    catch (error) { throw new ErrorHttp(400, error.message); }

    // Destino y medio de pago: se leen SIEMPRE de la libreta del propio comprador.
    // Un id de otra cuenta no existe para esta sesión, así que no hay IDOR posible.
    let destino = null;
    let direccionId = null;
    const peticionDireccion = req.body?.direccionId;
    if (peticionDireccion !== undefined && peticionDireccion !== null && peticionDireccion !== '') {
      const elegida = await direcciones.porUsuario(req.usuario.id, peticionDireccion);
      if (!elegida) throw new ErrorHttp(400, 'La dirección de envío seleccionada no es tuya.', 'direccionId');
      destino = direcciones.textoCompleto(elegida);
      direccionId = elegida.id;
    } else {
      const porDefecto = await direcciones.predeterminada(req.usuario.id);
      if (porDefecto) { destino = direcciones.textoCompleto(porDefecto); direccionId = porDefecto.id; }
      else if (req.usuario.ubicacion) destino = String(req.usuario.ubicacion).slice(0, 200);
    }
    let medio = null;
    if (req.body?.metodoPagoId) {
      const elegido = await metodos.porUsuario(req.usuario.id, req.body.metodoPagoId);
      if (!elegido) throw new ErrorHttp(400, 'El método de pago seleccionado no es tuyo.', 'metodoPagoId');
      if (!elegido.confirmadoEn) {
        throw new ErrorHttp(409, 'Confirma el método de pago desde tu perfil antes de usarlo.', 'metodoPagoId');
      }
      medio = elegido;
    } else if (req.body?.metodoPago) {
      const tipo = String(req.body.metodoPago.tipo ?? '').toLowerCase();
      if (!['transferencia', 'paypal', 'efectivo', 'tienda'].includes(tipo)) {
        throw new ErrorHttp(400, 'Guarda la tarjeta en tu perfil: el número no viaja con el pedido.', 'metodoPago');
      }
      medio = {
        id: null,
        tipo,
        detalle: metodos.detalle({
          tipo,
          titular: limpiarTexto(req.body.metodoPago.titular, 120) || 'Sin titular registrado',
          banco: limpiarTexto(req.body.metodoPago.banco, 60),
        }),
      };
    } else {
      const porDefecto = await metodos.predeterminado(req.usuario.id);
      medio = porDefecto?.confirmadoEn ? porDefecto : null;
    }

    const nuevoId = await conexion.query("SELECT nextval(pg_get_serial_sequence('pedidos', 'id')) AS id");
    pedidoId = Number(nuevoId.rows[0].id);
    const folio = `TM-${new Date().getUTCFullYear()}-${String(pedidoId).padStart(6, '0')}`;
    await conexion.query(`
      INSERT INTO pedidos (id, folio, comprador_id, estado, subtotal, envio, descuento, total,
                           direccion, direccion_id, direccion_completa, metodo_pago_id,
                           metodo_pago, metodo_pago_detalle, estado_pago, confirmado_en, nota)
      VALUES ($1, $2, $3, 'pendiente', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
    `, [pedidoId, folio, req.usuario.id, totales.subtotal, totales.envio, totales.descuento, totales.total,
        destino ? destino.slice(0, 200) : null, direccionId, destino, medio?.id ?? null,
        medio?.tipo ?? null, medio?.detalle ?? null,
        // El pago se marca confirmado cuando la cuenta eligió un método ya confirmado.
        medio ? 'confirmado' : 'pendiente', medio ? new Date() : null,
        sinMarcado(req.body?.nota, 500) || null]);

    for (const linea of lineas) {
      await conexion.query(`
        UPDATE productos SET stock = stock - $1,
          estado = CASE WHEN stock = $1 THEN 'agotado'::estado_producto ELSE estado END
        WHERE id = $2
      `, [linea.cantidad, linea.id]);
      const monto = importe(centavosDe(linea.precio) * linea.cantidad);
      await conexion.query(`
        INSERT INTO pedido_items (pedido_id, producto_id, nombre_producto, precio_unitario, cantidad, importe)
        VALUES ($1, $2, $3, $4, $5, $6)
      `, [pedidoId, linea.id, linea.nombre, linea.precio, linea.cantidad, monto]);
    }
    await conexion.query('COMMIT');
  } catch (error) {
    if (conexion) await conexion.query('ROLLBACK').catch(() => {});
    return next(error);
  } finally {
    conexion?.release();
  }

  // Si falla la lectura posterior al COMMIT, la compra está confirmada; no duplicarla.
  try {
    const invoice = await facturaPorPedido(pedidoId, req.usuario);
    return res.status(201).json({ mensaje: 'Pedido registrado.', invoice });
  } catch (error) {
    console.error('[compras] Pedido guardado pero fallo al recuperar factura', error);
    return res.status(201).json({ mensaje: 'Pedido registrado.', invoiceId: String(pedidoId),
      aviso: 'El pedido fue confirmado; consulta la factura en el historial.' });
  }
};
router.post(['/pedidos', '/orders'], requerirAuth, exigirRol(roles.comprador), comprar);

const listar = async (req, res, next) => {
  try {
    const resultado = await pool.query(`
      SELECT id, folio, estado, total, creado_en, COALESCE(direccion_completa, direccion) AS direccion_envio,
             metodo_pago, metodo_pago_detalle, estado_pago FROM pedidos
      WHERE comprador_id = $1 OR $2 = 'administrador'
      ORDER BY creado_en DESC, id DESC LIMIT 100
    `, [req.usuario.id, req.usuario.rol]);
    res.json({ invoices: resultado.rows.map((p) => ({
      id: String(p.id), number: p.folio, created_at: p.creado_en, total: p.total, status: p.estado,
      shippingAddress: p.direccion_envio ?? null,
      payment: p.metodo_pago ? { type: p.metodo_pago, detail: p.metodo_pago_detalle, status: p.estado_pago } : null,
    })) });
  } catch (error) { next(error); }
};
router.get(['/facturas', '/invoices', '/pedidos', '/orders'], puedeVerFacturas, listar);

const detalle = async (req, res, next) => {
  if (!idValido(req.params.id)) return next(new ErrorHttp(400, 'ID de pedido o factura inválido.'));
  try {
    const invoice = await facturaPorPedido(req.params.id, req.usuario);
    if (!invoice) throw new ErrorHttp(404, 'Factura no encontrada.');
    res.json({ invoice });
  } catch (error) { next(error); }
};
router.get(['/facturas/:id', '/invoices/:id', '/pedidos/:id', '/orders/:id'], puedeVerFacturas, detalle);

// Cambiar el estado de un pedido: el administrador para cualquiera y el vendedor
// solo para avanzar el envío de los pedidos que contienen sus productos.
const cambiarEstado = async (req, res, next) => {
  const id = Number(req.params.id);
  const estado = String(req.body?.estado ?? '').toLowerCase();
  if (!estadosPedido.includes(estado)) {
    return next(new ErrorHttp(400, `El estado debe ser: ${estadosPedido.join(', ')}.`, 'estado'));
  }
  try {
    const esAdmin = req.usuario.rol === roles.administrador;
    const permitido = await pool.query(`
      SELECT 1 FROM pedidos p
      WHERE p.id = $1 AND (
        $2 = 'administrador'
        OR EXISTS (SELECT 1 FROM pedido_items i JOIN productos pr ON pr.id = i.producto_id
                   WHERE i.pedido_id = p.id AND pr.vendedor_id = $3)
      )
      LIMIT 1`, [id, req.usuario.rol, req.usuario.id]);
    if (!permitido.rowCount) return next(new ErrorHttp(403, 'No puedes modificar un pedido que no contiene publicaciones tuyas.'));

    const actual = await pool.query('SELECT estado FROM pedidos WHERE id = $1', [id]);
    if (!actual.rows.length) return next(new ErrorHttp(404, 'El pedido solicitado no existe.'));
    const anterior = actual.rows[0].estado;
    if (anterior === estado) return res.json({ mensaje: 'El pedido ya tiene ese estado.', pedido: { id, estado } });
    if (!esAdmin && !(anterior === 'pendiente' && estado === 'en_camino')) {
      return next(new ErrorHttp(403, 'Un vendedor solo puede marcar el pedido como enviado.'));
    }
    if (!esAdmin && anterior === 'cancelado') return next(new ErrorHttp(409, 'El pedido está cancelado.'));

    await pool.query('UPDATE pedidos SET estado = $1 WHERE id = $2', [estado, id]);
    return res.json({ mensaje: `Pedido ${estado}.`, pedido: { id, estado } });
  } catch (error) {
    return next(error);
  }
};
router.patch(['/pedidos/:id/estado', '/orders/:id/status'], requerirAuth, exigirRol(roles.comprador, roles.vendedor, roles.administrador), cambiarEstado);

export default router;
