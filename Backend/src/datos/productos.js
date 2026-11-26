import { consultar, contar } from './conexion.js';

export const ESTADOS_PRODUCTO = ['publicado', 'pausado', 'agotado'];

const ORDENES = {
  recent: 'p.creado_en DESC, p.id DESC',
  price_asc: 'p.precio ASC, p.id ASC',
  price_desc: 'p.precio DESC, p.id ASC',
  rating: 'calificacion DESC NULLS LAST, p.id ASC',
  name: 'p.nombre ASC, p.id ASC',
};

const SELECCION = `
  p.id, p.nombre, p.descripcion, p.precio, p.stock, p.imagen, p.estado,
  p.creado_en, p.actualizado_en,
  c.id AS categoria_id, c.nombre AS categoria,
  u.id AS vendedor_id, COALESCE(pv.tienda, u.nombre) AS vendedor, u.estado AS estado_tienda,
  ROUND(AVG(r.estrellas), 1) AS calificacion,
  COUNT(r.id) AS resenas
`;

const DESDE = `
  FROM productos p
  JOIN categorias c ON c.id = p.categoria_id
  JOIN usuarios u ON u.id = p.vendedor_id
  LEFT JOIN perfiles_vendedor pv ON pv.usuario_id = u.id
  LEFT JOIN resenas r ON r.producto_id = p.id
`;

const AGRUPAR = 'GROUP BY p.id, c.id, u.id, pv.tienda';

export const aProducto = (fila) => fila && ({
  id: fila.id,
  name: fila.nombre,
  description: fila.descripcion,
  price: Number(fila.precio),
  stock: Number(fila.stock),
  image: fila.imagen,
  status: fila.estado,
  active: fila.estado === 'publicado' && Number(fila.stock) > 0,
  categoryId: Number(fila.categoria_id),
  category: fila.categoria,
  sellerId: Number(fila.vendedor_id),
  seller: fila.vendedor,
  sellerStatus: fila.estado_tienda,
  rating: fila.calificacion === null ? null : Number(fila.calificacion),
  reviews: Number(fila.resenas ?? 0),
  createdAt: fila.creado_en,
  updatedAt: fila.actualizado_en,
});

// Lista con filtros. "publico" limita a lo que puede ver cualquier visitante.
export const listar = async ({
  busqueda = '',
  categoriaId = null,
  vendedorId = null,
  estado = '',
  publico = true,
  orden = 'recent',
  pagina = 1,
  porPagina = 12,
} = {}) => {
  const condiciones = [];
  const parametros = [];
  const agregar = (valor) => { parametros.push(valor); return `$${parametros.length}`; };

  if (publico) {
    condiciones.push(`p.estado IN ('publicado', 'agotado')`);
    // Una tienda recién registrada no vende hasta que administración la aprueba.
    condiciones.push(`EXISTS (SELECT 1 FROM usuarios vs WHERE vs.id = p.vendedor_id AND vs.estado = 'activo')`);
  }
  if (busqueda) {
    const marca = agregar(`%${busqueda}%`);
    condiciones.push(`(p.nombre ILIKE ${marca} OR p.descripcion ILIKE ${marca})`);
  }
  if (categoriaId) condiciones.push(`p.categoria_id = ${agregar(categoriaId)}`);
  if (vendedorId) condiciones.push(`p.vendedor_id = ${agregar(vendedorId)}`);
  if (ESTADOS_PRODUCTO.includes(estado)) condiciones.push(`p.estado = ${agregar(estado)}`);

  const donde = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
  const ordenSql = ORDENES[orden] ?? ORDENES.recent;

  const total = await contar(`SELECT COUNT(*) AS total FROM productos p ${donde}`, parametros);
  const limite = agregar(porPagina);
  const desplazamiento = agregar((pagina - 1) * porPagina);

  const filas = await consultar(
    `SELECT ${SELECCION} ${DESDE} ${donde} ${AGRUPAR} ORDER BY ${ordenSql} LIMIT ${limite} OFFSET ${desplazamiento}`,
    parametros,
  );

  return { productos: filas.map(aProducto), total, pagina, porPagina };
};

export const porId = async (id) => {
  const filas = await consultar(`SELECT ${SELECCION} ${DESDE} WHERE p.id = $1 ${AGRUPAR}`, [id]);
  return aProducto(filas[0]);
};

export const categorias = async () => {
  const filas = await consultar(`
    SELECT c.id, c.nombre, c.icono,
      COUNT(p.id) FILTER (WHERE p.estado IN ('publicado', 'agotado')) AS productos
    FROM categorias c
    LEFT JOIN productos p ON p.categoria_id = c.id
    GROUP BY c.id
    ORDER BY c.id`);
  return filas.map((fila) => ({ id: fila.id, name: fila.nombre, icon: fila.icono, products: Number(fila.productos) }));
};

export const existeCategoria = async (id) =>
  (await contar('SELECT COUNT(*) AS total FROM categorias WHERE id = $1', [id])) > 0;

export const esVendedorActivo = async (id) =>
  (await contar(`
    SELECT COUNT(*) AS total FROM usuarios u JOIN roles r ON r.id = u.rol_id
    WHERE u.id = $1 AND r.nombre = 'vendedor' AND u.estado <> 'suspendido'`, [id])) > 0;

// El estado "agotado" se ajusta solo según el stock, salvo que el producto esté pausado.
const estadoSegunStock = (estado, stock) => {
  if (estado === 'pausado') return 'pausado';
  return stock > 0 ? 'publicado' : 'agotado';
};

export const crear = async ({ nombre, descripcion, precio, stock, imagen, categoriaId, vendedorId, estado = 'publicado' }) => {
  const filas = await consultar(`
    INSERT INTO productos (nombre, descripcion, precio, stock, imagen, categoria_id, vendedor_id, estado)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    RETURNING id`,
  [nombre, descripcion, precio, stock, imagen, categoriaId, vendedorId, estadoSegunStock(estado, stock)]);
  return porId(filas[0].id);
};

const COLUMNAS = {
  nombre: 'nombre',
  descripcion: 'descripcion',
  precio: 'precio',
  stock: 'stock',
  imagen: 'imagen',
  categoriaId: 'categoria_id',
  estado: 'estado',
};

export const actualizar = async (id, cambios) => {
  const actual = await porId(id);
  if (!actual) return null;

  const datos = { ...cambios };
  if (datos.stock !== undefined || datos.estado !== undefined) {
    datos.estado = estadoSegunStock(datos.estado ?? actual.status, datos.stock ?? actual.stock);
  }

  const asignaciones = [];
  const parametros = [];
  for (const [campo, columna] of Object.entries(COLUMNAS)) {
    if (datos[campo] === undefined) continue;
    parametros.push(datos[campo]);
    asignaciones.push(`${columna} = $${parametros.length}`);
  }
  if (!asignaciones.length) return actual;

  parametros.push(id);
  await consultar(`UPDATE productos SET ${asignaciones.join(', ')} WHERE id = $${parametros.length}`, parametros);
  return porId(id);
};

export const enPedidos = async (id) =>
  (await contar('SELECT COUNT(*) AS total FROM pedido_items WHERE producto_id = $1', [id])) > 0;

export const eliminar = async (id) => {
  await consultar('DELETE FROM productos WHERE id = $1', [id]);
};