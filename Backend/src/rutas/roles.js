import { Router } from 'express';
import { consultar } from '../datos/conexion.js';
import { autenticar } from '../intermediarios/autenticar.js';
import { requerirAuth } from '../intermediarios/autorizacion.js';

const router = Router();

router.get('/', autenticar, requerirAuth, async (_req, res, next) => {
  try {
    const filas = await consultar('SELECT id, nombre FROM roles ORDER BY id');
    res.json({ roles: filas.map((rol) => rol.nombre) });
  } catch (error) {
    next(error);
  }
});

export default router;
