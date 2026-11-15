import { consultar, contar } from './conexion.js';
import { config } from '../config.js';

const SELECCION = `
  u.id, u.nombre, u.correo, u.estado, u.telefono, u.ubicacion,
  u.intentos_fallidos, u.bloqueado_hasta,
  u.creado_en, u.actualizado_en, u.ultimo_acceso,
  r.id AS rol_id, r.nombre AS rol,
  pv.tienda, pv.descripcion AS descripcion_tienda,
  (SELECT COUNT(*) FROM pedidos p WHERE p.comprador_id = u.id) AS compras,
  (SELECT COUNT(*) FROM productos pr WHERE pr.vendedor_id = u.id) AS publicaciones
`;

const DESDE = `
  FROM usuarios u
  JOIN roles r ON r.id = u.rol_id
  LEFT JOIN perfiles_vendedor pv ON pv.usuario_id = u.id
`;

const ESTADOS = ['activo', 'pendiente', 'suspendido'];

const aUsuario = (fila) => fila && ({
  id: fila.id,
  nombre: fila.nombre,
  correo: fila.correo,
  rol: fila.rol,
  rolId: fila.rol_id,
  estado: fila.estado,
  telefono: fila.telefono,
  ubicacion: fila.ubicacion,
  tienda: fila.tienda,
  descripcionTienda: fila.descripcion_tienda,
  compras: Number(fila.compras ?? 0),
  publicaciones: Number(fila.publicaciones ?? 0),
  intentosFallidos: Number(fila.intentos_fallidos ?? 0),
  bloqueadoHasta: fila.bloqueado_hasta,
  creadoEn: fila.creado_en,
  actualizadoEn: fila.actualizado_en,
  ultimoAcceso: fila.ultimo_acceso,
});

export const listar = async ({ busqueda = '', rol = '', estado = '', pagina = 1, porPagina = 10 } = {}) => {
  const condiciones = [];
  const parametros = [];
  const texto = String(busqueda ?? '').trim();

  if (texto) {
    const patron = `%${texto}%`;
    parametros.push(patron);
    condiciones.push(`(u.nombre ILIKE $1 OR u.correo ILIKE $1 OR pv.tienda ILIKE $1)`);
  }

  if (rol) {
    parametros.push(rol);
    condiciones.push(`r.nombre = $${parametros.length}`);
  }

  if (ESTADOS.includes(estado)) {
    parametros.push(estado);
    condiciones.push(`u.estado = $${parametros.length}`);
  }

  const donde = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
  const limite = Math.min(Number(porPagina) || 10, 100);
  const offset = (Math.max(Number(pagina) || 1, 1) - 1) * limite;

  const filas = await consultar(
    `SELECT ${SELECCION} ${DESDE} ${donde} ORDER BY u.creado_en DESC LIMIT $${parametros.length + 1} OFFSET $${parametros.length + 2}`,
    [...parametros, limite, offset],
  );
  const total = await contar(`SELECT COUNT(*) AS total ${DESDE} ${donde}`, parametros);

  return { usuarios: filas.map(aUsuario), total, pagina: Number(pagina) || 1, porPagina: limite };
};

export const porId = async (id) => {
  const filas = await consultar(`SELECT ${SELECCION} ${DESDE} WHERE u.id = $1 LIMIT 1`, [id]);
  return aUsuario(filas[0]);
};

export const porCorreo = async (correo) => {
  const filas = await consultar(
    `SELECT u.id, u.nombre, u.correo, u.clave, u.estado, u.intentos_fallidos, u.bloqueado_hasta,
            r.id AS rol_id, r.nombre AS rol
     FROM usuarios u
     JOIN roles r ON r.id = u.rol_id
     WHERE u.correo = $1
     LIMIT 1`,
    [correo],
  );
  const cuenta = filas[0];
  if (!cuenta) return null;

  return {
    id: cuenta.id,
    nombre: cuenta.nombre,
    correo: cuenta.correo,
    clave: cuenta.clave,
    estado: cuenta.estado,
    rolId: cuenta.rol_id,
    rol: cuenta.rol,
    intentosFallidos: Number(cuenta.intentos_fallidos ?? 0),
    bloqueadoHasta: cuenta.bloqueado_hasta,
  };
};

const rolId = async (rol) => {
  const filas = await consultar('SELECT id FROM roles WHERE nombre = $1 LIMIT 1', [rol]);
  if (!filas.length) throw new Error('ROL_INEXISTENTE');
  return filas[0].id;
};

export const crear = async ({
  nombre,
  correo,
  claveHash,
  rol,
  estado = 'activo',
  telefono = null,
  ubicacion = null,
  tienda = null,
  descripcionTienda = null,
}) => {
  const idRol = await rolId(rol);
  const filas = await consultar(
    `INSERT INTO usuarios (nombre, correo, clave, rol_id, estado, telefono, ubicacion)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [nombre, correo, claveHash, idRol, estado, telefono, ubicacion],
  );
  const usuarioId = filas[0].id;

  if (rol === 'vendedor' && tienda) {
    await consultar('INSERT INTO perfiles_vendedor (usuario_id, tienda, descripcion) VALUES ($1, $2, $3)', [
      usuarioId,
      tienda,
      descripcionTienda,
    ]);
  }

  return porId(usuarioId);
};

export const actualizar = async (id, { nombre, correo, rol, estado, telefono, ubicacion }) => {
  const asignaciones = [];
  const parametros = [];

  if (nombre) { asignaciones.push(`nombre = $${parametros.push(nombre)}`); }
  if (correo) { asignaciones.push(`correo = $${parametros.push(correo)}`); }
  if (estado && ESTADOS.includes(estado)) { asignaciones.push(`estado = $${parametros.push(estado)}`); }
  if (telefono !== undefined) { asignaciones.push(`telefono = $${parametros.push(telefono)}`); }
  if (ubicacion !== undefined) { asignaciones.push(`ubicacion = $${parametros.push(ubicacion)}`); }

  if (rol) {
    asignaciones.push(`rol_id = $${parametros.push(await rolId(rol))}`);
  }

  if (asignaciones.length) {
    await consultar(`UPDATE usuarios SET ${asignaciones.join(', ')} WHERE id = $${parametros.push(id)}`, parametros);
  }

  return porId(id);
};

export const actualizarPerfil = async (id, { nombre, telefono, ubicacion, tienda, descripcionTienda }) => {
  await consultar('UPDATE usuarios SET nombre = $1, telefono = $2, ubicacion = $3 WHERE id = $4', [
    nombre,
    telefono ?? null,
    ubicacion ?? null,
    id,
  ]);

  if (tienda) {
    await consultar(
      `INSERT INTO perfiles_vendedor (usuario_id, tienda, descripcion)
       VALUES ($1, $2, $3)
       ON CONFLICT (usuario_id) DO UPDATE SET tienda = EXCLUDED.tienda, descripcion = EXCLUDED.descripcion`,
      [id, tienda, descripcionTienda ?? null],
    );
  }

  return porId(id);
};

export const cambiarEstado = async (id, estado) => {
  if (!ESTADOS.includes(estado)) throw new Error('ESTADO_INVALIDO');
  await consultar('UPDATE usuarios SET estado = $1 WHERE id = $2', [estado, id]);
  return porId(id);
};

export const registrarAcceso = (id) =>
  consultar(
    `UPDATE usuarios
        SET ultimo_acceso = CURRENT_TIMESTAMP, intentos_fallidos = 0, bloqueado_hasta = NULL
      WHERE id = $1`,
    [id],
  );

export const registrarFallo = async (id) => {
  const filas = await consultar(
    `UPDATE usuarios
        SET intentos_fallidos = intentos_fallidos + 1
      WHERE id = $1
      RETURNING intentos_fallidos, (intentos_fallidos >= $2) AS agotar`,
    [id, config.login.intentosMaximos],
  );
  return { intentos: Number(filas[0]?.intentos_fallidos ?? 0), agotar: Boolean(filas[0]?.agotar) };
};

export const bloquear = (id) =>
  consultar(
    `UPDATE usuarios
        SET bloqueado_hasta = CURRENT_TIMESTAMP + make_interval(mins => $2), intentos_fallidos = 0
      WHERE id = $1`,
    [id, config.login.bloqueoMinutos],
  );

export const desbloquear = async (id) => {
  await consultar('UPDATE usuarios SET bloqueado_hasta = NULL, intentos_fallidos = 0 WHERE id = $1', [id]);
  return porId(id);
};

export const relaciones = async (id) => {
  const pedidos = await contar('SELECT COUNT(*) AS total FROM pedidos WHERE comprador_id = $1', [id]);
  const productos = await contar('SELECT COUNT(*) AS total FROM productos WHERE vendedor_id = $1', [id]);
  return { pedidos, productos };
};

export const eliminar = async (id) => {
  await consultar('DELETE FROM usuarios WHERE id = $1', [id]);
};
