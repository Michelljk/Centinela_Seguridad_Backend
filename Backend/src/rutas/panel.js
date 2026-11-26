import { Router } from 'express';
import * as panel from '../datos/panel.js';
import { leerConsultaNumerica, leerRango, sanitizarEntrada } from '../seguridad/entrada.js';
import { autenticar } from '../intermediarios/autenticar.js';
import { exigirRol } from '../intermediarios/autorizacion.js';
import { roles } from '../config.js';

const router = Router();
const puedeGestionar = exigirRol(roles.vendedor, roles.administrador);

// Rango solo entre los valores conocidos: nunca se interpola entrada del usuario.
const RANGO = ['week', 'month', 'quarter', 'year'];

// autenticar solo interpreta el token; exigirRol (en cada ruta) ya devuelve 401
// cuando no hay sesión. Un router.use(requerirAuth) aquí secuestraría /api/*.
router.use(autenticar, sanitizarEntrada);

/**
 * Panel del vendedor. Un vendedor siempre ve lo suyo; el administrador puede
 * inspeccionar la tienda de otro indicando sellerId.
 */
router.get('/seller/dashboard', puedeGestionar, async (req, res, next) => {
  try {
    const rango = leerRango(req.query.range, RANGO, 'month');
    let vendedorId = req.usuario.id;
    if (req.usuario.rol === roles.administrador) {
      vendedorId = leerConsultaNumerica(req.query.sellerId, { minimo: 1 }) ?? req.usuario.id;
    }

    const [kpis, tendencias, ventas, pedidos, resenas] = await Promise.all([
      panel.kpisVendedor(vendedorId, rango),
      panel.tendencias(vendedorId),
      panel.ventas({ vendedorId, rango, limite: 100 }),
      panel.pedidos({ vendedorId, rango: 'year', limite: 100 }),
      panel.resenas(vendedorId, 60),
    ]);

    res.json({
      vendedorId,
      kpis,
      tendencias,
      ventas,
      pedidos,
      resenas,
      generadoEn: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

/** Panel de administración: métricas globales, tendencias y últimos pedidos. */
router.get('/admin/dashboard', exigirRol(roles.administrador), async (req, res, next) => {
  try {
    const rango = leerRango(req.query.range, RANGO, 'month');
    const [metricas, tendencias, ventas, pedidos] = await Promise.all([
      panel.metricasAdmin(),
      panel.tendencias(null),
      panel.ventas({ vendedorId: null, rango, limite: 120 }),
      panel.pedidos({ vendedorId: null, rango: 'year', limite: 120 }),
    ]);
    res.json({ metricas, tendencias, ventas, pedidos, generadoEn: new Date().toISOString() });
  } catch (error) {
    next(error);
  }
});

/** Ventas globales por rango para la pestaña de ventas y el ranking del marketplace. */
router.get('/admin/sales', exigirRol(roles.administrador), async (req, res, next) => {
  try {
    const rango = leerRango(req.query.range, RANGO, 'month');
    const vendedorId = leerConsultaNumerica(req.query.sellerId, { minimo: 1 });
    res.json({ rango, ventas: await panel.ventas({ vendedorId: vendedorId ?? null, rango, limite: 200 }) });
  } catch (error) {
    next(error);
  }
});

router.get('/seller/sales', puedeGestionar, async (req, res, next) => {
  try {
    const rango = leerRango(req.query.range, RANGO, 'month');
    const vendedorId = req.usuario.rol === roles.administrador
      ? leerConsultaNumerica(req.query.sellerId, { minimo: 1 }) ?? req.usuario.id
      : req.usuario.id;
    res.json({ rango, ventas: await panel.ventas({ vendedorId, rango, limite: 200 }) });
  } catch (error) {
    next(error);
  }
});

export default router;
