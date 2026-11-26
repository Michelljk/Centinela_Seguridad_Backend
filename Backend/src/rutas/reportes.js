import { Router } from 'express';
import * as reportes from '../datos/reportes.js';
import { autenticar } from '../intermediarios/autenticar.js';
import { exigirRol, requerirAuth } from '../intermediarios/autorizacion.js';
import { ErrorHttp } from '../intermediarios/error.js';
import { limitar } from '../seguridad/limite.js';
import { sanitizarEntrada } from '../seguridad/entrada.js';
import { esEntero, limpiarTexto } from '../validar/texto.js';
import { roles, estadosReporte, tiposReporte } from '../config.js';

const router = Router();

const leerId = (valor) => {
  if (!esEntero(valor, 1, 2147483647)) throw new ErrorHttp(400, 'El identificador debe ser un número entero.', 'id');
  return Number(valor);
};

const paginacion = (query) => ({
  pagina: Math.max(Math.trunc(Number(query.pagina || query.page) || 1), 1),
  porPagina: Math.min(Math.max(Math.trunc(Number(query.porPagina || query.limit) || 50), 1), 100),
});

router.use(autenticar, requerirAuth, sanitizarEntrada);

// Lista: el administrador ve todos; cualquier otra cuenta solo los que reportó.
router.get('/', async (req, res, next) => {
  try {
    const esAdmin = req.usuario.rol === roles.administrador;
    const estado = limpiarTexto(req.query.estado, 20).toLowerCase();
    const tipo = limpiarTexto(req.query.tipo, 20).toLowerCase();
    if (estado && !estadosReporte.includes(estado)) throw new ErrorHttp(400, `El estado debe ser: ${estadosReporte.join(', ')}.`, 'estado');
    if (tipo && !tiposReporte.includes(tipo)) throw new ErrorHttp(400, `El tipo debe ser: ${tiposReporte.join(', ')}.`, 'tipo');

    const resultado = await reportes.listar({
      estado,
      tipo,
      busqueda: limpiarTexto(req.query.busqueda ?? req.query.search, 100),
      autorId: esAdmin ? null : req.usuario.id,
      ...paginacion(req.query),
    });

    res.json({
      reportes: resultado.reportes,
      total: resultado.total,
      pagina: resultado.pagina,
      porPagina: resultado.porPagina,
      paginas: Math.ceil(resultado.total / resultado.porPagina) || 1,
    });
  } catch (error) {
    next(error);
  }
});

// Exportación a CSV del histórico de moderación. `autorId` deja descargar el trabajo
// de un moderador concreto y `alcance=detallado` incluye el correo del reportante y la
// nota interna, como pide el área de calidad.
router.get('/export', async (req, res, next) => {
  try {
    const estado = limpiarTexto(req.query.estado, 20).toLowerCase();
    const tipo = limpiarTexto(req.query.tipo, 20).toLowerCase();
    const autorId = req.query.autorId === undefined ? null : leerId(req.query.autorId);
    const alcance = limpiarTexto(req.query.alcance, 20).toLowerCase() === 'detallado' ? 'detallado' : 'resumido';
    const filas = await reportes.exportar({ estado, tipo, autorId, alcance });
    const cabecera = alcance === 'detallado'
      ? ['ID', 'Tipo', 'Elemento', 'Motivo', 'Estado', 'Reportado por', 'Correo', 'Nota interna', 'Responsable', 'Fecha']
      : ['ID', 'Tipo', 'Elemento', 'Motivo', 'Estado', 'Reportado por', 'Fecha'];
    // Las celdas se escapan para el separador de comas; los signos iniciales se dejan
    // tal cual para que el analista pueda ordenar con sus propias plantillas.
    const celda = (valor) => `"${String(valor ?? '').replaceAll('"', '""')}"`;
    const cuerpo = [cabecera, ...filas].map((fila) => fila.map(celda).join(',')).join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="reportes-${alcance}.csv"`);
    res.send(`\ufeff${cuerpo}`);
  } catch (error) {
    next(error);
  }
});
router.get('/resumen', exigirRol(roles.administrador), async (_req, res, next) => {
  try {
    res.json({ resumen: await reportes.resumenes() });
  } catch (error) {
    next(error);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const reporte = await reportes.porId(leerId(req.params.id));
    if (!reporte) throw new ErrorHttp(404, 'El reporte solicitado no existe.');
    if (req.usuario.rol !== roles.administrador && reporte.autor.id !== req.usuario.id) {
      throw new ErrorHttp(403, 'Solo el autor o un administrador pueden ver este reporte.');
    }
    res.json({ reporte });
  } catch (error) {
    next(error);
  }
});

// Cualquier cuenta autenticada puede abrir un reporte sobre contenido real.
router.post('/', limitar('reportes', 'escritura'), async (req, res, next) => {
  try {
    const tipo = limpiarTexto(req.body?.tipo, 20).toLowerCase();
    const referencia = leerId(req.body?.referencia ?? req.body?.id);
    const motivo = limpiarTexto(req.body?.motivo, 400);

    if (!tiposReporte.includes(tipo)) throw new ErrorHttp(400, `El tipo debe ser: ${tiposReporte.join(', ')}.`, 'tipo');
    if (motivo.length < 10) throw new ErrorHttp(400, 'Describe el motivo con al menos 10 caracteres.', 'motivo');
    if (!(await reportes.referenciaExiste(tipo, referencia))) {
      throw new ErrorHttp(400, `No existe el ${tipo} indicado.`, 'referencia');
    }

    const propios = (await reportes.listar({ tipo, autorId: req.usuario.id })).reportes
      .filter((reporte) => reporte.tipo === tipo && reporte.referencia === referencia && ['abierto', 'en_revision'].includes(reporte.estado));
    if (propios.length) throw new ErrorHttp(409, 'Ya tienes un reporte abierto sobre este elemento.');

    const creado = await reportes.crear({ tipo, referencia, motivo, autorId: req.usuario.id });
    res.status(201).json({ mensaje: 'Reporte registrado.', reporte: creado });
  } catch (error) {
    next(error);
  }
});

// Moderación: solo el administrador cambia estado, resolución y asignación.
router.patch('/:id', exigirRol(roles.administrador), async (req, res, next) => {
  try {
    const id = leerId(req.params.id);
    const existente = await reportes.porId(id);
    if (!existente) throw new ErrorHttp(404, 'El reporte solicitado no existe.');

    const estado = req.body?.estado === undefined ? undefined : limpiarTexto(req.body.estado, 20).toLowerCase();
    const resolucion = req.body?.resolucion === undefined ? undefined : limpiarTexto(req.body.resolucion, 400);
    const asignadoA = req.body?.asignadoA === undefined ? undefined : (req.body.asignadoA === null ? null : leerId(req.body.asignadoA));

    if (estado && !estadosReporte.includes(estado)) throw new ErrorHttp(400, `El estado debe ser: ${estadosReporte.join(', ')}.`, 'estado');
    if (estado && estado !== existente.estado && !reportes.transiciones(existente.estado).includes(estado)) {
      throw new ErrorHttp(409, `No se puede pasar de ${existente.estado} a ${estado}.`, 'estado');
    }
    if (resolucion !== undefined && resolucion.length && resolucion.length < 5) {
      throw new ErrorHttp(400, 'La resolución debe tener al menos 5 caracteres.', 'resolucion');
    }
    if (['resuelto', 'rechazado'].includes(estado) && !resolucion) {
      throw new ErrorHttp(400, 'Escribe la resolución antes de cerrar el reporte.', 'resolucion');
    }

    const actualizado = await reportes.actualizar(id, { estado, resolucion, asignadoA });
    res.json({ mensaje: `Reporte ${actualizado.estado}.`, reporte: actualizado });
  } catch (error) {
    next(error);
  }
});

export default router;
