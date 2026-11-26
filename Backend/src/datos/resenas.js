import { consultar, contar } from './conexion.js';

const aResena = (fila) => fila && ({
  id: Number(fila.id),
  productoId: Number(fila.producto_id),
  producto: fila.producto,
  autor: { id: Number(fila.autor_id), nombre: fila.autor, correo: fila.autor_correo },
  estrellas: Number(fila.estrellas),
  comentario: fila.comentario,
  creadoEn: fila.creado_en,
});

const SELECCION = `
  r.id, r.producto_id, p.nombre AS producto,
  u.id AS autor_id, u.nombre AS autor, u.correo AS autor_correo,
  r.estrellas, r.comentario, r.creado_en
`;

const DESDE = `
  FROM resenas r
  JOIN productos p ON p.id = r.producto_id
  JOIN usuarios u ON u.id = r.usuario_id
`;

export const porProducto = async (productoId, { pagina = 1, porPagina = 20 } = {}) => {
  const limite = Math.min(Math.max(Number(porPagina) || 20, 1), 100);
  const offset = (Math.max(Number(pagina) || 1, 1) - 1) * limite;
  const filas = await consultar(`SELECT ${SELECCION} ${DESDE} WHERE r.producto_id = $1 ORDER BY r.creado_en DESC, r.id DESC LIMIT $2 OFFSET $3`, [productoId, limite, offset]);
  const total = await contar('SELECT COUNT(*) AS total FROM resenas WHERE producto_id = $1', [productoId]);
  const resumen = await consultar(`
    SELECT COALESCE(ROUND(AVG(estrellas), 1), 0) AS promedio, COUNT(*) AS total,
           COUNT(*) FILTER (WHERE estrellas = 5) AS cinco,
           COUNT(*) FILTER (WHERE estrellas = 4) AS cuatro,
           COUNT(*) FILTER (WHERE estrellas = 3) AS tres,
           COUNT(*) FILTER (WHERE estrellas = 2) AS dos,
           COUNT(*) FILTER (WHERE estrellas = 1) AS uno
    FROM resenas WHERE producto_id = $1`, [productoId]);
  const detalle = resumen[0];
  return {
    resenas: filas.map(aResena),
    total: Number(detalle.total),
    promedio: Number(detalle.promedio),
    distribucion: { 5: Number(detalle.cinco), 4: Number(detalle.cuatro), 3: Number(detalle.tres), 2: Number(detalle.dos), 1: Number(detalle.uno) },
    pagina: Number(pagina) || 1,
    porPagina: limite,
  };
};

export const porId = async (id) => {
  const filas = await consultar(`SELECT ${SELECCION} ${DESDE} WHERE r.id = $1 LIMIT 1`, [id]);
  return aResena(filas[0]);
};

export const existe = async (productoId, usuarioId) =>
  (await contar('SELECT COUNT(*) AS total FROM resenas WHERE producto_id = $1 AND usuario_id = $2', [productoId, usuarioId])) > 0;

// Un comprador no puede reseñarse a sí mismo ni reseñar dos veces el mismo producto.
export const crear = async ({ productoId, usuarioId, estrellas, comentario }) => {
  const filas = await consultar(`
    INSERT INTO resenas (producto_id, usuario_id, estrellas, comentario)
    VALUES ($1, $2, $3, $4)
    RETURNING id`, [productoId, usuarioId, estrellas, comentario]);
  return porId(filas[0].id);
};

export const actualizar = async (id, { estrellas, comentario }) => {
  await consultar('UPDATE resenas SET estrellas = $1, comentario = $2 WHERE id = $3', [estrellas, comentario, id]);
  return porId(id);
};

export const eliminar = async (id) => {
  await consultar('DELETE FROM resenas WHERE id = $1', [id]);
};

export const vendedorDe = async (productoId) => {
  const filas = await consultar('SELECT vendedor_id FROM productos WHERE id = $1', [productoId]);
  return filas.length ? Number(filas[0].vendedor_id) : null;
};
