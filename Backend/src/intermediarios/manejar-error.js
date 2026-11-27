import { ErrorHttp } from './error.js';

export const rutaNoEncontrada = (_req, _res, next) => {
  next(new ErrorHttp(404, 'La ruta solicitada no existe en esta API.'));
};

const estadoDeEntrada = (error) => {
  const estado = Number(error.status ?? error.statusCode ?? 0);
  if (estado === 413) return { estado, mensaje: 'La información enviada supera el tamaño permitido.' };
  if (estado === 400 && error.type === 'entity.parse.failed') {
    return { estado, mensaje: 'El cuerpo de la solicitud no es JSON válido.' };
  }
  return null;
};

export const manejarErrores = (error, req, res, _next) => {
  if (error instanceof ErrorHttp) {
    return res.status(error.estado).json({
      error: error.message,
      ...(error.detalle ? { campo: error.detalle } : {}),
    });
  }

  const entrada = estadoDeEntrada(error);
  if (entrada) {
    return res.status(entrada.estado).json({ error: entrada.mensaje });
  }

  console.error(`[error] ${req.method} ${req.baseUrl ?? ''}${req.path}`, error);
  res.status(500).json({ error: 'El servidor no pudo completar la solicitud.' });
};
