import { consultar } from './conexion.js';
import { sinMarcado } from '../validar/texto.js';

// Libreta de direcciones de envío de una cuenta. Todas las funciones filtran por
// usuario_id: un id que pertenezca a otra cuenta simplemente no existe aquí.

const SELECCION = `
  id, usuario_id, alias, destinatario, calle, numero_exterior, numero_interior,
  colonia, municipio, ciudad, estado, codigo_postal, pais, telefono, instrucciones,
  predeterminada, creado_en, actualizado_en
`;

const aDireccion = (fila) => fila && ({
  id: Number(fila.id),
  usuarioId: Number(fila.usuario_id),
  alias: fila.alias,
  destinatario: fila.destinatario,
  calle: fila.calle,
  numeroExterior: fila.numero_exterior,
  numeroInterior: fila.numero_interior ?? '',
  colonia: fila.colonia,
  municipio: fila.municipio,
  ciudad: fila.ciudad,
  estado: fila.estado,
  codigoPostal: fila.codigo_postal,
  pais: fila.pais,
  telefono: fila.telefono ?? '',
  instrucciones: fila.instrucciones ?? '',
  predeterminada: Boolean(fila.predeterminada),
  creadoEn: fila.creado_en,
  actualizadoEn: fila.actualizado_en,
});

// Línea legible que se congela dentro del pedido: el vendedor la lee tal cual.
// Ahora basta con quién recibe, teléfono, ciudad y país; si una cuenta vieja
// conserva calle o colonia, el texto sigue imprimiéndolas completas.
export const textoCompleto = (d) => {
  let calle = [d.calle, d.numeroExterior].filter(Boolean).join(' ');
  if (d.numeroInterior) calle += `, int. ${d.numeroInterior}`;
  const zona = [d.colonia, d.municipio].filter(Boolean).join(', ');
  const cpEstado = [d.estado, d.codigoPostal].filter(Boolean).join(' ');
  return [
    `${d.destinatario}${d.telefono ? ` · Tel. ${d.telefono}` : ''}`,
    calle,
    zona,
    [d.ciudad, cpEstado].filter(Boolean).join(', '),
    d.pais,
    d.instrucciones ? `Comentarios: ${d.instrucciones}` : '',
  ].filter(Boolean).join(' · ');
};

export const listar = async (usuarioId) => {
  const filas = await consultar(
    `SELECT ${SELECCION} FROM direcciones_envio
     WHERE usuario_id = $1
     ORDER BY predeterminada DESC, creado_en DESC`,
    [usuarioId],
  );
  return filas.map(aDireccion);
};

export const porUsuario = async (usuarioId, id) => {
  const filas = await consultar(
    `SELECT ${SELECCION} FROM direcciones_envio WHERE usuario_id = $1 AND id = $2`,
    [usuarioId, Number(id)],
  );
  return aDireccion(filas[0] ?? null);
};

export const predeterminada = async (usuarioId) => {
  const filas = await consultar(
    `SELECT ${SELECCION} FROM direcciones_envio WHERE usuario_id = $1
     ORDER BY predeterminada DESC, creado_en DESC LIMIT 1`,
    [usuarioId],
  );
  return aDireccion(filas[0] ?? null);
};

export const contar = async (usuarioId) => {
  const filas = await consultar(
    'SELECT COUNT(*) AS total FROM direcciones_envio WHERE usuario_id = $1',
    [usuarioId],
  );
  return Number(filas[0].total);
};

const normalizar = (datos = {}) => [
  sinMarcado(datos.alias, 40) || 'Envío',
  sinMarcado(datos.destinatario, 120),
  sinMarcado(datos.calle, 120),
  sinMarcado(datos.numeroExterior, 20),
  sinMarcado(datos.numeroInterior, 20) || null,
  sinMarcado(datos.colonia, 80),
  sinMarcado(datos.municipio, 80),
  sinMarcado(datos.ciudad, 80),
  sinMarcado(datos.estado, 60),
  sinMarcado(datos.codigoPostal, 10),
  sinMarcado(datos.pais, 60) || 'El Salvador',
  sinMarcado(datos.telefono, 30) || null,
  sinMarcado(datos.instrucciones, 280) || null,
];

export const crear = async (usuarioId, datos) => {
  const filas = await consultar(
    `INSERT INTO direcciones_envio (
       usuario_id, alias, destinatario, calle, numero_exterior, numero_interior,
       colonia, municipio, ciudad, estado, codigo_postal, pais, telefono, instrucciones, predeterminada
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
             NOT EXISTS(SELECT 1 FROM direcciones_envio WHERE usuario_id = $1))
     RETURNING id`,
    [usuarioId, ...normalizar(datos)],
  );
  return porUsuario(usuarioId, filas[0].id);
};

export const actualizar = async (usuarioId, id, datos) => {
  const filas = await consultar(
    `UPDATE direcciones_envio SET
       alias = $3, destinatario = $4, calle = $5, numero_exterior = $6, numero_interior = $7,
       colonia = $8, municipio = $9, ciudad = $10, estado = $11, codigo_postal = $12,
       pais = $13, telefono = $14, instrucciones = $15, actualizado_en = CURRENT_TIMESTAMP
     WHERE usuario_id = $1 AND id = $2
     RETURNING id`,
    [usuarioId, Number(id), ...normalizar(datos)],
  );
  return filas.length ? porUsuario(usuarioId, id) : null;
};

export const marcarPredeterminada = async (usuarioId, id) => {
  await consultar('UPDATE direcciones_envio SET predeterminada = FALSE WHERE usuario_id = $1', [usuarioId]);
  const filas = await consultar(
    `UPDATE direcciones_envio SET predeterminada = TRUE, actualizado_en = CURRENT_TIMESTAMP
     WHERE usuario_id = $1 AND id = $2 RETURNING id`,
    [usuarioId, Number(id)],
  );
  return Boolean(filas.length);
};

export const eliminar = async (usuarioId, id) => {
  const borrada = await consultar(
    'DELETE FROM direcciones_envio WHERE usuario_id = $1 AND id = $2 RETURNING predeterminada',
    [usuarioId, Number(id)],
  );
  if (borrada.length && borrada[0].predeterminada) {
    // Si se quita la predeterminada, la más antigua asume el relevo.
    const restante = await consultar(
      `SELECT id FROM direcciones_envio WHERE usuario_id = $1 ORDER BY creado_en LIMIT 1`,
      [usuarioId],
    );
    if (restante.length) await marcarPredeterminada(usuarioId, restante[0].id);
  }
  return Boolean(borrada.length);
};
