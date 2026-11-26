import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';
import { consultar } from './conexion.js';
import { pool } from './conexion.js';
import { config } from '../config.js';

// Recuperación de contraseña. Solo se almacena el SHA-256 del token: el valor en claro
// se envía una vez y nunca se persiste. El consumo, el cambio de clave y el cierre de
// sesiones ocurren en una sola transacción para que un token no pueda reutilizarse.

const { Client } = pg;

export const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');

export const nuevoToken = () => randomBytes(32).toString('base64url');

export const crear = async ({ usuarioId, ip = null }) => {
  // Un enlace pierde validez cuando se solicita otro: evita múltiples puertas abiertas.
  await consultar('UPDATE recuperaciones SET usada_en = CURRENT_TIMESTAMP WHERE usuario_id = $1 AND usada_en IS NULL', [usuarioId]);
  const token = nuevoToken();
  const expiraEn = new Date(Date.now() + config.recuperacion.expiraMinutos * 60000);
  const filas = await consultar(`
    INSERT INTO recuperaciones (usuario_id, token_hash, expira_en, ip_solicitante)
    VALUES ($1, $2, $3, COALESCE($4::inet, NULL))
    RETURNING id`, [usuarioId, hashToken(token), expiraEn, ip]);
  return { token, id: Number(filas[0].id), expiraEn };
};

export const pendientes = async (usuarioId) => consultar(`
  SELECT COUNT(*) AS total FROM recuperaciones
  WHERE usuario_id = $1 AND usada_en IS NULL AND expira_en > CURRENT_TIMESTAMP`, [usuarioId]);

export const consumirYCambiarClave = async (token, claveHash) => {
  const conexion = await pool.connect();
  try {
    await conexion.query('BEGIN');
    const filas = await conexion.query(
      'SELECT id, usuario_id, expira_en, usada_en FROM recuperaciones WHERE token_hash = $1 FOR UPDATE',
      [hashToken(token)],
    );
    const registro = filas.rows[0];
    if (!registro) {
      await conexion.query('ROLLBACK');
      return { estado: 'invalido' };
    }
    if (registro.usada_en) {
      await conexion.query('ROLLBACK');
      return { estado: 'usado' };
    }
    if (new Date(registro.expira_en) <= new Date()) {
      await conexion.query('ROLLBACK');
      return { estado: 'vencido' };
    }

    await conexion.query('UPDATE usuarios SET clave = $1, intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = $2', [claveHash, registro.usuario_id]);
    await conexion.query('UPDATE recuperaciones SET usada_en = CURRENT_TIMESTAMP WHERE id = $1', [registro.id]);
    await conexion.query('UPDATE sesiones SET cerrada_en = CURRENT_TIMESTAMP WHERE usuario_id = $1 AND cerrada_en IS NULL', [registro.usuario_id]);
    await conexion.query('COMMIT');
    return { estado: 'valido', usuarioId: Number(registro.usuario_id) };
  } catch (error) {
    await conexion.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    conexion.release();
  }
};

export const purgar = () => consultar("DELETE FROM recuperaciones WHERE expira_en < CURRENT_TIMESTAMP - INTERVAL '1 day'");
