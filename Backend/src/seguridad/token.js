import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

const codificar = (valor) => Buffer.from(JSON.stringify(valor)).toString('base64url');
const decodificar = (segmento) => {
  try {
    return JSON.parse(Buffer.from(segmento, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
};

const firmar = (datos, secreta) => createHmac('sha256', secreta).update(datos).digest('base64url');

export const nuevoIdSesion = () => randomUUID();

export const hashSesion = (token) => createHash('sha256').update(String(token)).digest('hex');

export const crearToken = ({ usuario, caducidadHoras, secreta }) => {
  const ahora = Math.floor(Date.now() / 1000);
  const cabecera = { alg: 'HS256', typ: 'JWT' };
  const reclamos = {
    sub: String(usuario.id),
    rol: usuario.rol,
    jti: nuevoIdSesion(),
    iat: ahora,
    exp: ahora + caducidadHoras * 3600,
  };
  const cuerpo = `${codificar(cabecera)}.${codificar(reclamos)}`;
  return `${cuerpo}.${firmar(cuerpo, secreta)}`;
};

export const leerReclamos = (token, secreta) => {
  const partes = String(token ?? '').split('.');
  if (partes.length !== 3) return null;

  const cuerpo = `${partes[0]}.${partes[1]}`;
  const esperada = Buffer.from(firmar(cuerpo, secreta));
  const recibida = Buffer.from(partes[2]);

  if (esperada.length !== recibida.length) return null;
  if (!timingSafeEqual(esperada, recibida)) return null;

  const reclamos = decodificar(partes[1]);
  if (!reclamos || !reclamos.sub || !reclamos.exp) return null;
  if (reclamos.exp * 1000 <= Date.now()) return null;

  return reclamos;
};
