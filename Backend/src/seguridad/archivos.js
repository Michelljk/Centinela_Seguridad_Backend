import { randomUUID } from 'node:crypto';
import { config } from '../config.js';

// Validación de imágenes recibidas en base64. Nunca se confía en el nombre,
// la extensión ni el Content-Type del cliente: la identidad del archivo se
// determina por su firma binaria (magic bytes) y el nombre en disco es aleatorio.

const FIRMAS = [
  { tipo: 'image/png', extension: 'png', verificar: (b) => b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { tipo: 'image/jpeg', extension: 'jpg', verificar: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    tipo: 'image/webp',
    extension: 'webp',
    verificar: (b) => b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
  },
];

// Descarta archivos con bloques de datos excesivos o dimensiones desproporcionadas,
// una táctica habitual para agotar memoria o CPU en el decodificador.
const DIMENSIONES_MAXIMAS = { png: 8192, jpeg: 8192, webp: 8192 };

const dimensionesPng = (b) => (b.length >= 24 ? { ancho: b.readUInt32BE(16), alto: b.readUInt32BE(20) } : null);
const dimensionesJpeg = (b) => {
  let i = 2;
  while (i < b.length - 9) {
    if (b[i] !== 0xff) { i += 1; continue; }
    const marcador = b[i + 1];
    const longitud = b.readUInt16BE(i + 2);
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15 contienen las dimensiones.
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marcador)) {
      return { alto: b.readUInt16BE(i + 5), ancho: b.readUInt16BE(i + 7) };
    }
    i += 2 + longitud;
  }
  return null;
};
const dimensionesWebp = (b) => {
  const cuatro = b.subarray(12, 16).toString('latin1');
  if (cuatro === 'VP8X' && b.length > 30) {
    return { ancho: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), alto: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
  }
  if (cuatro === 'VP8L' && b.length > 25) {
    const bits = b.readUInt32LE(21);
    return { ancho: (bits & 0x3fff) + 1, alto: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (cuatro === 'VP8 ' && b.length > 30) {
    return { ancho: b.readUInt16LE(26) & 0x3fff, alto: b.readUInt16LE(28) & 0x3fff };
  }
  return null;
};

const MEDICION = { png: dimensionesPng, jpeg: dimensionesJpeg, webp: dimensionesWebp };

export const MAX_BASE64 = Math.ceil((config.archivos.maximoBytes + 3) / 4) * 4;

/**
 * Interpreta un data URL o un base64 plano y devuelve el binario validado.
 * @returns {{buffer: Buffer, tipo: string, nombre: string, ancho: number, alto: number}}
 */
export const leerImagen = (entrada) => {
  const texto = String(entrada ?? '').trim();
  if (!texto) throw new Error('ENVIO_VACIO');
  if (texto.length > MAX_BASE64) throw new Error('DMASIADO_GRANDE');

  const coma = texto.indexOf(',');
  const cabecera = texto.startsWith('data:') && coma > 0 ? texto.slice(5, coma) : '';
  if (cabecera && !/;base64$/i.test(cabecera)) throw new Error('CODIFICACION_INVALIDA');
  const datos = cabecera ? texto.slice(coma + 1) : texto;
  if (!/^[A-Za-z0-9+/=\s]+$/.test(datos)) throw new Error('BASE64_INVALIDO');

  let buffer;
  try {
    buffer = Buffer.from(datos.replace(/\s/g, ''), 'base64');
  } catch {
    throw new Error('BASE64_INVALIDO');
  }
  if (!buffer.length) throw new Error('ENVIO_VACIO');
  if (buffer.length > config.archivos.maximoBytes) throw new Error('DMASIADO_GRANDE');

  const firma = FIRMAS.find((candidata) => candidata.verificar(buffer));
  if (!firma) throw new Error('TIPO_NO_PERMITIDO');

  // Si el data URL declara un tipo, debe coincidir con la firma real.
  if (cabecera && !cabecera.toLowerCase().startsWith(firma.tipo)) throw new Error('TIPO_NO_CONCUERDA');

  const medir = MEDICION[firma.extension];
  const dimensiones = medir ? medir(buffer) : null;
  if (!dimensiones) throw new Error('IMAGEN_ILEGIBLE');
  const limite = DIMENSIONES_MAXIMAS[firma.extension];
  if (dimensiones.ancho < 1 || dimensiones.alto < 1 || dimensiones.ancho > limite || dimensiones.alto > limite) {
    throw new Error('DIMENSIONES_DEMASIADO_GRANDES');
  }

  return {
    buffer,
    tipo: firma.tipo,
    extension: firma.extension,
    nombre: `${randomUUID().replace(/-/g, '')}.${firma.extension}`,
    ancho: dimensiones.ancho,
    alto: dimensiones.alto,
  };
};
