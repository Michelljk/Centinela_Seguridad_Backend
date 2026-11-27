import { Router } from 'express';
import * as productos from '../datos/productos.js';
import { autenticar } from '../intermediarios/autenticar.js';
import { exigirRol } from '../intermediarios/autorizacion.js';
import { ErrorHttp } from '../intermediarios/error.js';
import { esDecimal, esEntero, limpiarTexto } from '../validar/texto.js';
import { esUrlImagenSegura, sanitizarEntrada } from '../seguridad/entrada.js';
import { roles } from '../config.js';

const router = Router();
const gestionar = exigirRol(roles.vendedor, roles.administrador);

const esAdmin = (usuario) => usuario?.rol === roles.administrador;
const esDueno = (usuario, producto) => usuario?.id === producto.sellerId;

const leerId = (valor) => {
  if (!esEntero(valor, 1, 2147483647)) throw new ErrorHttp(400, 'El identificador debe ser un número entero.', 'id');
  return Number(valor);
};

const leerPaginacion = (query) => ({
  pagina: Math.max(Math.trunc(Number(query.page) || 1), 1),
  porPagina: Math.min(Math.max(Math.trunc(Number(query.limit) || 12), 1), 50),
});

const respuestaLista = (resultado) => ({
  products: resultado.productos,
  total: resultado.total,
  page: resultado.pagina,
  limit: resultado.porPagina,
  pages: Math.ceil(resultado.total / resultado.porPagina) || 1,
});

// Busca el producto y confirma que el usuario es su vendedor o un administrador.
const productoPropio = async (req) => {
  const producto = await productos.porId(leerId(req.params.id));
  if (!producto) throw new ErrorHttp(404, 'El producto solicitado no existe.');
  if (!esAdmin(req.usuario) && !esDueno(req.usuario, producto)) {
    throw new ErrorHttp(403, 'Solo el vendedor del producto o un administrador pueden modificarlo.');
  }
  return producto;
};

// Valida los campos del cuerpo. Con "parcial" solo revisa los que llegan (para PUT).
const leerCuerpo = async (cuerpo = {}, { parcial = false } = {}) => {
  const datos = {};
  const llega = (campo) => cuerpo[campo] !== undefined;

  if (!parcial || llega('name')) {
    datos.nombre = limpiarTexto(cuerpo.name, 140);
    if (datos.nombre.length < 3) throw new ErrorHttp(400, 'El nombre debe tener al menos 3 caracteres.', 'name');
  }
  if (!parcial || llega('description')) {
    datos.descripcion = limpiarTexto(cuerpo.description, 2000) || null;
  }
  if (!parcial || llega('price')) {
    if (!esDecimal(cuerpo.price, 0, 99999999.99)) throw new ErrorHttp(400, 'El precio debe ser un número mayor o igual a 0.', 'price');
    datos.precio = Math.round(Number(cuerpo.price) * 100) / 100;
  }
  if (!parcial || llega('stock')) {
    if (!esEntero(cuerpo.stock, 0, 1000000)) throw new ErrorHttp(400, 'El stock debe ser un número entero mayor o igual a 0.', 'stock');
    datos.stock = Number(cuerpo.stock);
  }
  if (!parcial || llega('image')) {
    const imagen = limpiarTexto(cuerpo.image, 255);
    if (!esUrlImagenSegura(imagen)) throw new ErrorHttp(400, 'La imagen debe ser una URL http(s) o una ruta interna que empiece con /.', 'image');
    datos.imagen = imagen || null;
  }
  if (!parcial || llega('categoryId')) {
    if (!esEntero(cuerpo.categoryId, 1, 32767)) throw new ErrorHttp(400, 'La categoría es obligatoria.', 'categoryId');
    if (!(await productos.existeCategoria(Number(cuerpo.categoryId)))) throw new ErrorHttp(400, 'La categoría no existe.', 'categoryId');
    datos.categoriaId = Number(cuerpo.categoryId);
  }
  if (llega('status')) {
    const estado = limpiarTexto(cuerpo.status, 20).toLowerCase();
    if (!productos.ESTADOS_PRODUCTO.includes(estado)) {
      throw new ErrorHttp(400, `El estado debe ser: ${productos.ESTADOS_PRODUCTO.join(', ')}.`, 'status');
    }
    datos.estado = estado;
  }
  return datos;
};

router.use(autenticar, sanitizarEntrada);

// Catálogo público: solo productos publicados o agotados.
router.get('/', async (req, res, next) => {
  try {
    const categoria = req.query.category;
    const resultado = await productos.listar({
      busqueda: limpiarTexto(req.query.search, 100),
      categoriaId: esEntero(categoria, 1) ? Number(categoria) : null,
      orden: limpiarTexto(req.query.sort, 20),
      publico: true,
      ...leerPaginacion(req.query),
    });
    res.json(respuestaLista(resultado));
  } catch (error) {
    next(error);
  }
});

router.get('/categories', async (_req, res, next) => {
  try {
    res.json({ categories: await productos.categorias() });
  } catch (error) {
    next(error);
  }
});

// Panel: el vendedor ve todos sus productos (también pausados); el administrador ve todos.
router.get('/manage', gestionar, async (req, res, next) => {
  try {
    const vendedor = req.query.sellerId;
    const resultado = await productos.listar({
      busqueda: limpiarTexto(req.query.search, 100),
      categoriaId: esEntero(req.query.category, 1) ? Number(req.query.category) : null,
      estado: limpiarTexto(req.query.status, 20).toLowerCase(),
      vendedorId: esAdmin(req.usuario) ? (esEntero(vendedor, 1) ? Number(vendedor) : null) : req.usuario.id,
      orden: limpiarTexto(req.query.sort, 20),
      publico: false,
      ...leerPaginacion(req.query),
    });
    res.json(respuestaLista(resultado));
  } catch (error) {
    next(error);
  }
});

// Detalle: los pausados solo los ve su vendedor o un administrador.
router.get('/:id', async (req, res, next) => {
  try {
    const producto = await productos.porId(leerId(req.params.id));
    // Lo pausado y lo de una tienda sin aprobar solo es visible para su dueño o
    // para administración; para el resto del mundo no existe.
    const privileged = esAdmin(req.usuario) || esDueno(req.usuario, producto);
    const visible = producto
      && (privileged || (producto.status !== 'pausado' && producto.sellerStatus === 'activo'));
    if (!visible) throw new ErrorHttp(404, 'El producto solicitado no existe.');
    res.json({ product: producto });
  } catch (error) {
    next(error);
  }
});

router.post('/', gestionar, async (req, res, next) => {
  try {
    const datos = await leerCuerpo(req.body);
    let vendedorId = req.usuario.id;

    if (esAdmin(req.usuario)) {
      if (!esEntero(req.body?.sellerId, 1)) throw new ErrorHttp(400, 'Indica el vendedor del producto.', 'sellerId');
      vendedorId = Number(req.body.sellerId);
    }
    if (!(await productos.esVendedorActivo(vendedorId))) {
      throw new ErrorHttp(400, 'El vendedor no existe o está suspendido.', 'sellerId');
    }

    const producto = await productos.crear({ ...datos, vendedorId });
    res.status(201).json({ message: 'Producto creado.', product: producto });
  } catch (error) {
    next(error);
  }
});

router.put('/:id', gestionar, async (req, res, next) => {
  try {
    const producto = await productoPropio(req);
    const cambios = await leerCuerpo(req.body, { parcial: true });
    const actualizado = await productos.actualizar(producto.id, cambios);
    res.json({ message: 'Producto actualizado.', product: actualizado });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id/stock', gestionar, async (req, res, next) => {
  try {
    const producto = await productoPropio(req);
    if (!esEntero(req.body?.stock, 0, 1000000)) throw new ErrorHttp(400, 'El stock debe ser un número entero mayor o igual a 0.', 'stock');
    const actualizado = await productos.actualizar(producto.id, { stock: Number(req.body.stock) });
    res.json({ message: 'Stock actualizado.', product: actualizado });
  } catch (error) {
    next(error);
  }
});

router.patch('/:id/status', gestionar, async (req, res, next) => {
  try {
    const producto = await productoPropio(req);
    const estado = limpiarTexto(req.body?.status, 20).toLowerCase();
    if (!['publicado', 'pausado'].includes(estado)) {
      throw new ErrorHttp(400, 'El estado debe ser: publicado o pausado.', 'status');
    }
    const actualizado = await productos.actualizar(producto.id, { estado });
    res.json({ message: `Producto ${actualizado.status}.`, product: actualizado });
  } catch (error) {
    next(error);
  }
});

router.delete('/:id', gestionar, async (req, res, next) => {
  try {
    const producto = await productoPropio(req);
    if (await productos.enPedidos(producto.id)) {
      throw new ErrorHttp(409, 'El producto aparece en pedidos. Páusalo en lugar de eliminarlo.');
    }
    await productos.eliminar(producto.id);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

export default router;