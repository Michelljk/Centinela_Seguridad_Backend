import { Router } from 'express';
import { consultar } from '../datos/conexion.js';

const router = Router();

router.get('/health', async (_req, res) => {
  try {
    await consultar('SELECT 1');
    res.json({ estado: 'ok', baseDeDatos: 'conectada', hora: new Date().toISOString() });
  } catch {
    res.status(503).json({ estado: 'decaido', baseDeDatos: 'sin conexión', hora: new Date().toISOString() });
  }
});

export default router;
