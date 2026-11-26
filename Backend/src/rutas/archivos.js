import { Router } from 'express';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import * as archivos from '../datos/archivos.js';
import { config } from '../config.js';
import { autenticar } from '../intermediarios/autenticar.js';
import { exigirRol, requerirAuth } from '../intermediarios/autorizacion.js';
import { ErrorHttp } from '../intermediarios/error.js';
import { limitar } from '../seguridad/limite.js';
import { sanitizarEntrada } from '../seguridad/entrada.js';
import { leerImagen } from '../seguridad/archivos.js';
import { roles } from '../config.js';

const router = Router();
const rutaAbsoluta = resolve(config.archivos.directorio);

router.use(autenticar, requerirAuth, exigirRol(roles.vendedor, roles.administrador), sanitizarEntrada);

/**
 * Subida de imagen de producto. El cuerpo es JSON con el archivo en base64, nunca
 * multipart: el único nombre que llega a disco es el que genera el servidor.
 */
router.post('/', limitar('archivos', 'archivos'), async (req, res, next) => {
  let interpretada;
  try {
    interpretada = leerImagen(req.body?.archivo ?? req.body?.imagen ?? req.body?.data);
  } catch (error) {
    const mensajes = {
      ENVIO_VACIO: 'No se recibió ningún archivo.',
      DMASIADO_GRANDE: `La imagen supera el máximo de ${Math.round(config.archivos.maximoBytes / 1024 / 1024)} MB.`,
      BASE64_INVALIDO: 'La codificación del archivo no es válida.',
      CODIFICACION_INVALIDA: 'El archivo debe llegar codificado en base64.',
      TIPO_NO_PERMITIDO: 'Solo se admiten imágenes PNG, JPG o WebP.',
      TIPO_NO_CONCUERDA: 'El tipo declarado no coincide con el contenido del archivo.',
      IMAGEN_ILEGIBLE: 'El archivo no es una imagen legible.',
      DIMENSIONES_DEMASIADO_GRANDES: 'Las dimensiones de la imagen superan el límite permitido.',
    };
    return next(new ErrorHttp(error.message === 'DMASIADO_GRANDE' ? 413 : 400, mensajes[error.message] ?? 'El archivo no es válido.', 'archivo'));
  }

  try {
    const hash = createHash('sha256').update(interpretada.buffer).digest('hex');

    // Deduplicación: la misma imagen no ocupa dos archivos ni consume la cuota.
    const repetido = await archivos.porHash(hash);
    if (repetido) {
      await mkdir(rutaAbsoluta, { recursive: true, mode: 0o750 });
      // Solo se reusa el nombre guardado en la base, tomado como nombre de archivo plano.
      const destino = join(rutaAbsoluta, repetido.ruta.split('/').pop());
      if (existsSync(destino)) {
        return res.json({ mensaje: 'La imagen ya estaba subida.', url: repetido.ruta, tipo: repetido.tipo, bytes: Number(repetido.bytes), duplicada: true });
      }
      // El registro sigue en la base pero el archivo se perdió en disco: se restituye
      // con el mismo nombre para no dejar imágenes rotas en el catálogo.
      await writeFile(destino, interpretada.buffer, { mode: 0o440 });
      return res.status(201).json({
        mensaje: 'Imagen disponible.', url: repetido.ruta, tipo: interpretada.tipo,
        bytes: interpretada.buffer.length, ancho: interpretada.ancho, alto: interpretada.alto,
        restaurada: true,
      });
    }

    const [recientes] = await archivos.recientesDe(req.usuario.id, 3600);
    if (Number(recientes.total) >= config.archivos.maximoPorUsuario) {
      return next(new ErrorHttp(429, 'Has subido demasiadas imágenes en la última hora. Inténtalo más tarde.', 'archivo'));
    }

    await mkdir(rutaAbsoluta, { recursive: true, mode: 0o750 });
    const destino = join(rutaAbsoluta, interpretada.nombre);
    const url = `${config.archivos.rutaPublica}/${interpretada.nombre}`;
    await writeFile(destino, interpretada.buffer, { mode: 0o440 });

    try {
      await archivos.registrar({ usuarioId: req.usuario.id, nombre: interpretada.nombre, ruta: url, tipo: interpretada.tipo, bytes: interpretada.buffer.length, hash });
    } catch (error) {
      await unlink(destino).catch(() => {}); // sin registro no queda un archivo huérfano
      throw error;
    }

    return res.status(201).json({
      mensaje: 'Imagen disponible.',
      url,
      tipo: interpretada.tipo,
      bytes: interpretada.buffer.length,
      ancho: interpretada.ancho,
      alto: interpretada.alto,
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
