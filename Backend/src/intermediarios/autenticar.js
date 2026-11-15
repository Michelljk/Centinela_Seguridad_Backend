import { config } from '../config.js';
import { activa } from '../datos/sesiones.js';
import { leerReclamos } from '../seguridad/token.js';

export const autenticar = async (req, _res, next) => {
  req.usuario = null;
  req.sesion = null;
  req.token = null;

  const cabecera = req.get('authorization') ?? '';
  if (!cabecera.startsWith('Bearer ')) return next();

  const token = cabecera.slice('Bearer '.length).trim();
  if (!leerReclamos(token, config.tokens.secreta)) return next();

  try {
    const sesion = await activa(token);
    if (sesion) {
      req.token = token;
      req.sesion = sesion;
      req.usuario = sesion.usuario;
    }
  } catch (error) {
    return next(error);
  }

  return next();
};
