import { consultar, pool } from './conexion.js';
import { hashSesion } from '../seguridad/token.js';
import { config } from '../config.js';

// Se limita cuántas sesiones simultáneas puede acumular una cuenta: si alguien
// obtiene acceso y abre sesiones, el titular puede ver cómo las más antiguas caducan.
export const limitarSesiones = async (usuarioId, maximo) => {
  if (!Number.isSafeInteger(maximo) || maximo < 1) return;
  await consultar(`
    DELETE FROM sesiones
    WHERE usuario_id = $1 AND cerrada_en IS NULL
      AND id NOT IN (
        SELECT id FROM sesiones
        WHERE usuario_id = $1 AND cerrada_en IS NULL
        ORDER BY creada_en DESC, id DESC
        LIMIT $2
      )`, [usuarioId, maximo]);
};

export const abrir = async ({ usuarioId, token, caducidadHoras }) => {
  const expira = new Date(Date.now() + caducidadHoras * 60 * 60 * 1000);
  const filas = await consultar(
    'INSERT INTO sesiones (token_hash, usuario_id, expira_en) VALUES ($1, $2, $3) RETURNING id',
    [hashSesion(token), usuarioId, expira],
  );
  await limitarSesiones(usuarioId, config.tokens.maximasPorUsuario);
  return filas[0].id;
};

export const activa = async (token) => {
  const filas = await consultar(
    `SELECT s.id AS sesion_id, s.expira_en,
            u.id, u.nombre, u.correo, u.estado, u.telefono, u.ubicacion,
            r.id AS rol_id, r.nombre AS rol, pv.tienda
     FROM sesiones s
     JOIN usuarios u ON u.id = s.usuario_id
     JOIN roles r ON r.id = u.rol_id
     LEFT JOIN perfiles_vendedor pv ON pv.usuario_id = u.id
     WHERE s.token_hash = $1 AND s.cerrada_en IS NULL AND s.expira_en > CURRENT_TIMESTAMP
     LIMIT 1`,
    [hashSesion(token)],
  );

  const sesion = filas[0] ?? null;
  if (!sesion || sesion.estado === 'suspendido') return null;

  return {
    sesionId: sesion.sesion_id,
    expiraEn: sesion.expira_en,
    usuario: {
      id: sesion.id,
      nombre: sesion.nombre,
      correo: sesion.correo,
      rol: sesion.rol,
      rolId: sesion.rol_id,
      estado: sesion.estado,
      telefono: sesion.telefono,
      ubicacion: sesion.ubicacion,
      tienda: sesion.tienda,
    },
  };
};

export const cerrar = (token) =>
  consultar('UPDATE sesiones SET cerrada_en = CURRENT_TIMESTAMP WHERE token_hash = $1 AND cerrada_en IS NULL', [
    hashSesion(token),
  ]);

export const cerrarDeUsuario = (usuarioId) =>
  consultar('UPDATE sesiones SET cerrada_en = CURRENT_TIMESTAMP WHERE usuario_id = $1 AND cerrada_en IS NULL', [
    usuarioId,
  ]);

export const purgarVencidas = () =>
  consultar(
    `DELETE FROM sesiones
      WHERE expira_en < CURRENT_TIMESTAMP - INTERVAL '7 days'
         OR cerrada_en < CURRENT_TIMESTAMP - INTERVAL '7 days'`,
  );
