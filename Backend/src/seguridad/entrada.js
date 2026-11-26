import { ErrorHttp } from '../intermediarios/error.js';

// Defensas de entrada: se rechazan claves de contaminación de prototipo, objetos
// demasiado profundos o colecciones excesivas antes de llegar a la capa de datos.

const CLAVES_PROHIBIDAS = new Set(['__proto__', 'constructor', 'prototype']);
const PROFUNDIDAD_MAXIMA = 6;
const ELEMENTOS_MAXIMOS = 200;

const revisar = (valor, profundidad = 0, ruta = 'cuerpo') => {
  if (profundidad > PROFUNDIDAD_MAXIMA) {
    throw new ErrorHttp(400, 'La información enviada tiene demasiada profundidad.', ruta);
  }
  if (valor === null || typeof valor !== 'object') return;

  if (Array.isArray(valor)) {
    if (valor.length > ELEMENTOS_MAXIMOS) {
      throw new ErrorHttp(400, 'La lista enviada supera el máximo permitido.', ruta);
    }
    valor.forEach((elemento, indice) => revisar(elemento, profundidad + 1, `${ruta}[${indice}]`));
    return;
  }

  for (const [clave, hijo] of Object.entries(valor)) {
    if (CLAVES_PROHIBIDAS.has(clave)) {
      throw new ErrorHttp(400, 'El cuerpo de la solicitud contiene claves no permitidas.', ruta);
    }
    revisar(hijo, profundidad + 1, `${ruta}.${clave}`);
  }
};

// Intermediario: se coloca justo después de express.json().
export const sanitizarEntrada = (req, _res, next) => {
  try {
    revisar(req.body ?? {});
    return next();
  } catch (error) {
    return next(error);
  }
};

// Solo se aceptan URLs http(s) absolutas o rutas internas (p. ej. /uploads/xyz.webp).
// Se bloquean data:, blob:, javascript: y cualquier otro esquema.
const URL_PERMITIDA = /^(https?:\/\/[^\s"'<>\\]+|\/[^\s"'<>\\]*)$/i;
export const esUrlImagenSegura = (valor) => {
  const texto = String(valor ?? '').trim();
  if (!texto) return true; // sin imagen es válido: el frontend usa un respaldo
  if (texto.length > 255) return false;
  return URL_PERMITIDA.test(texto);
};

// Para etiquetas <img alt="..."> y títulos de producto: sin saltos de línea ni controladores.
export const textoPlano = (valor, maximo = 200) =>
  String(valor ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maximo)
    .trim();

export const leerConsultaNumerica = (valor, { minimo = 1, maximo = 2147483647, porDefecto = null } = {}) => {
  if (valor === undefined || valor === '' || valor === null) return porDefecto;
  const numero = Number(valor);
  if (!Number.isSafeInteger(numero) || numero < minimo || numero > maximo) {
    throw new ErrorHttp(400, 'Un parámetro de la consulta no es un número entero válido.', 'parametro');
  }
  return numero;
};

export const leerRango = (valor, permitidos, porDefecto) => {
  const rango = String(valor ?? '').trim().toLowerCase();
  return permitidos.includes(rango) ? rango : porDefecto;
};
