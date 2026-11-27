import { consultar } from './conexion.js';

// Registro de archivos subidos: permite cuota por cuenta, deduplicación por hash
// y saber si una imagen ya está enlazada a un producto antes de borrarla.

export const registrar = async ({ usuarioId, nombre, ruta, tipo, bytes, hash }) => {
  const filas = await consultar(`
    INSERT INTO archivos (usuario_id, nombre, ruta, tipo, bytes, hash)
    VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING id`, [usuarioId, nombre, ruta, tipo, bytes, hash]);
  return Number(filas[0].id);
};

export const porHash = async (hash) => {
  const filas = await consultar('SELECT nombre, ruta, tipo, bytes FROM archivos WHERE hash = $1 LIMIT 1', [hash]);
  return filas[0] ?? null;
};

export const recientesDe = async (usuarioId, ventanaSegundos = 3600) => consultar(`
  SELECT COUNT(*) AS total FROM archivos
  WHERE usuario_id = $1 AND creado_en >= CURRENT_TIMESTAMP - make_interval(secs => $2)`,
[usuarioId, ventanaSegundos]);

export const marcarUso = (ruta) => consultar('UPDATE archivos SET usado_en = CURRENT_TIMESTAMP WHERE ruta = $1', [ruta]);
export const total = () => consultar('SELECT COUNT(*) AS total FROM archivos');
