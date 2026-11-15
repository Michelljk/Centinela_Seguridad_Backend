import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const PARAMETROS = { coste: 2 ** 14, bloque: 8, paralelismo: 1, longitud: 64 };
const LIMITE_MEMORIA = 64 * 1024 * 1024;

const derivar = (clave, sal, longitud, opciones) =>
  scryptSync(String(clave).normalize('NFKC'), sal, longitud, {
    N: opciones.coste,
    r: opciones.bloque,
    p: opciones.paralelismo,
    maxmem: LIMITE_MEMORIA,
  });

export const generarHash = (clave) => {
  const sal = randomBytes(16);
  const derivada = derivar(clave, sal, PARAMETROS.longitud, PARAMETROS);
  return ['scrypt', PARAMETROS.coste, PARAMETROS.bloque, PARAMETROS.paralelismo, sal.toString('hex'), derivada.toString('hex')].join('$');
};

export const verificarClave = (clave, hash) => {
  const partes = String(hash ?? '').split('$');
  if (partes.length !== 6 || partes[0] !== 'scrypt') return false;

  const opciones = {
    coste: Number(partes[1]),
    bloque: Number(partes[2]),
    paralelismo: Number(partes[3]),
  };
  if (!Number.isFinite(opciones.coste) || !Number.isFinite(opciones.bloque) || !Number.isFinite(opciones.paralelismo)) return false;

  const sal = Buffer.from(partes[4], 'hex');
  const esperado = Buffer.from(partes[5], 'hex');
  if (sal.length === 0 || esperado.length === 0) return false;

  const derivada = derivar(clave, sal, esperado.length, opciones);
  return timingSafeEqual(esperado, derivada);
};

export const claveInsegura = (clave) => {
  const valor = String(clave ?? '');
  if (valor.length < 8) return 'La contraseña debe tener al menos 8 caracteres.';
  if (valor.length > 72) return 'La contraseña no puede superar 72 caracteres.';
  if (!/[A-Za-z]/.test(valor)) return 'La contraseña debe incluir al menos una letra.';
  if (!/[0-9]/.test(valor)) return 'La contraseña debe incluir al menos un número.';
  return null;
};
