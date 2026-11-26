import { Router } from 'express';
import * as resenas from '../datos/resenas.js';
import { consultar } from '../datos/conexion.js';
import { autenticar } from '../intermediarios/autenticar.js';
import { requerirAuth } from '../intermediarios/autorizacion.js';
import { ErrorHttp } from '../intermediarios/error.js';
import { limitar } from '../seguridad/limite.js';
import { sanitizarEntrada } from '../seguridad/entrada.js';
import { esEntero, limpiarTexto } from '../validar/texto.js';
import { roles } from '../config.js';

const router = Router();

const leerId = (valor) => {
  if (!esEntero(valor, 1, 2147483647)) throw new ErrorHttp(400, 'El identificador debe ser un número entero.', 'id');
  return Number(valor);
};

const productoExiste = async (id) => {
  const filas = await consultar('SELECT id, vendedor_id, nombre FROM productos WHERE id = $1', [id]);
  return filas[0] ?? null;
};

const leerCuerpo = (cuerpo) => {
  const estrellas = Number(cuerpo?.estrellas ?? cuerpo?.rating);
  if (!esEntero(estrellas, 1, 5)) throw new ErrorHttp(400, 'Las estrellas deben ser un número entre 1 y 5.', 'estrellas');
  const comentario = limpiarTexto(cuerpo?.comentario ?? cuerpo?.comment, 400);
  if (comentario.length < 5) throw new ErrorHttp(400, 'El comentario debe tener al menos 5 caracteres.', 'comentario');
  return { estrellas: Number(estrellas), comentario };
};

// Lectura pública: cualquiera puede ver las reseñas de un producto publicado.
router.get(['/products/:id/reviews', '/productos/:id/resenas', '/productos/:id/reviews', '/products/:id/resenas'], async (req, res, next) => {
  try {
    const productoId = leerId(req.params.id);
    if (!(await productoExiste(productoId))) throw new ErrorHttp(404, 'El producto solicitado no existe.');
    const pagina = Math.max(Math.trunc(Number(req.query.page) || 1), 1);
    const porPagina = Math.min(Math.max(Math.trunc(Number(req.query.limit) || 20), 1), 100);
    const resultado = await resenas.porProducto(productoId, { pagina, porPagina });
    res.json({
      reviews: resultado.resenas.map((resena) => ({
        id: resena.id,
        productId: resena.productoId,
        author: resena.autor.nombre,
        rating: resena.estrellas,
        comment: resena.comentario,
        date: resena.creadoEn,
      })),
      total: resultado.total,
      average: resultado.promedio,
      distribution: resultado.distribucion,
      page: resultado.pagina,
      limit: resultado.porPagina,
    });
  } catch (error) {
    next(error);
  }
});

// autenticar es inocuo cuando no hay token; el bloqueo se aplica ruta por ruta para
// no convertir en 401 las rutas ajenas montadas bajo /api.
router.use(autenticar, sanitizarEntrada);

// Escribir reseña: el vendedor del producto no puede reseñarse, y nadie repite producto.
router.post(['/products/:id/reviews', '/productos/:id/resenas', '/productos/:id/reviews'], requerirAuth, limitar('resenas', 'escritura'), async (req, res, next) => {
  try {
    const productoId = leerId(req.params.id);
    const producto = await productoExiste(productoId);
    if (!producto) throw new ErrorHttp(404, 'El producto solicitado no existe.');
    if (Number(producto.vendedor_id) === req.usuario.id) {
      throw new ErrorHttp(403, 'No puedes reseñar tu propia publicación.');
    }
    if (req.usuario.estado === 'suspendido') throw new ErrorHttp(403, 'La cuenta está suspendida.');
    if (await resenas.existe(productoId, req.usuario.id)) {
      throw new ErrorHttp(409, 'Ya dejaste una reseña en este producto. Edítala en su lugar.');
    }
    const { estrellas, comentario } = leerCuerpo(req.body);
    const creada = await resenas.crear({ productoId, usuarioId: req.usuario.id, estrellas, comentario });
    res.status(201).json({ mensaje: 'Reseña publicada.', review: creada });
  } catch (error) {
    next(error);
  }
});

router.put(['/reviews/:id', '/resenas/:id'], requerirAuth, limitar('resenas', 'escritura'), async (req, res, next) => {
  try {
    const id = leerId(req.params.id);
    const existente = await resenas.porId(id);
    if (!existente) throw new ErrorHttp(404, 'La reseña solicitada no existe.');
    if (req.usuario.rol !== roles.administrador && existente.autor.id !== req.usuario.id) {
      throw new ErrorHttp(403, 'Solo el autor o un administrador pueden editar una reseña.');
    }
    const { estrellas, comentario } = leerCuerpo(req.body);
    res.json({ mensaje: 'Reseña actualizada.', review: await resenas.actualizar(id, { estrellas, comentario }) });
  } catch (error) {
    next(error);
  }
});

router.delete(['/reviews/:id', '/resenas/:id'], requerirAuth, async (req, res, next) => {
  try {
    const id = leerId(req.params.id);
    const existente = await resenas.porId(id);
    if (!existente) throw new ErrorHttp(404, 'La reseña solicitada no existe.');
    if (req.usuario.rol !== roles.administrador && existente.autor.id !== req.usuario.id) {
      throw new ErrorHttp(403, 'Solo el autor o un administrador pueden retirar una reseña.');
    }
    await resenas.eliminar(id);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

export default router;
