import { Router } from 'express';
import { pool } from '../datos/conexion.js';
import { autenticar } from '../intermediarios/autenticar.js';
import { exigirRol, requerirAuth } from '../intermediarios/autorizacion.js';
import { ErrorHttp } from '../intermediarios/error.js';
import { roles } from '../config.js';
import { calcularTotales, centavosDe, importe, normalizarProductos } from '../datos/calculo-compras.js';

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

// Las rutas siguientes usan la sesión/token ya implementados por el equipo.
router.use(autenticar, requerirAuth);

const facturaPorPedido = async (id, usuario, conexion = pool) => {
  const cabecera = await conexion.query(`
    SELECT p.id, p.folio, p.estado, p.subtotal, p.envio, p.descuento, p.total, p.creado_en,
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
        SELECT id, nombre, precio, stock, estado
        FROM productos WHERE id = $1 FOR UPDATE
      `, [item.id]);
      const producto = consulta.rows[0];
      if (!producto || producto.estado !== 'publicado') {
        throw new ErrorHttp(404, `Producto ${item.id} no disponible.`);
      }
      if (producto.stock < item.cantidad) {
        throw new ErrorHttp(409, `Stock insuficiente para ${producto.nombre}.`);
      }
      lineas.push({ ...producto, cantidad: item.cantidad });
    }
    let totales;
    try { totales = calcularTotales(lineas); }
    catch (error) { throw new ErrorHttp(400, error.message); }

    const nuevoId = await conexion.query("SELECT nextval(pg_get_serial_sequence('pedidos', 'id')) AS id");
    pedidoId = Number(nuevoId.rows[0].id);
    const folio = `TM-${new Date().getUTCFullYear()}-${String(pedidoId).padStart(6, '0')}`;
    await conexion.query(`
      INSERT INTO pedidos (id, folio, comprador_id, estado, subtotal, envio, descuento, total)
      VALUES ($1, $2, $3, 'pendiente', $4, $5, $6, $7)
    `, [pedidoId, folio, req.usuario.id, totales.subtotal, totales.envio, totales.descuento, totales.total]);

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
router.post(['/pedidos', '/orders'], exigirRol(roles.comprador), comprar);

const listar = async (req, res, next) => {
  try {
    const resultado = await pool.query(`
      SELECT id, folio, estado, total, creado_en FROM pedidos
      WHERE comprador_id = $1 OR $2 = 'administrador'
      ORDER BY creado_en DESC, id DESC LIMIT 100
    `, [req.usuario.id, req.usuario.rol]);
    res.json({ invoices: resultado.rows.map((p) => ({
      id: String(p.id), number: p.folio, created_at: p.creado_en, total: p.total, status: p.estado,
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

export default router;
