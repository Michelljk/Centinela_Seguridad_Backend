import { ErrorHttp } from './error.js';

export const requerirAuth = (req, _res, next) => {
  if (!req.usuario) return next(new ErrorHttp(401, 'Se requiere una sesión iniciada.'));
  return next();
};

export const exigirRol = (...rolesPermitidos) => (req, _res, next) => {
  if (!req.usuario) return next(new ErrorHttp(401, 'Se requiere una sesión iniciada.'));
  if (!rolesPermitidos.includes(req.usuario.rol)) {
    return next(new ErrorHttp(403, `Esta acción requiere el rol: ${rolesPermitidos.join(' o ')}.`));
  }
  return next();
};
