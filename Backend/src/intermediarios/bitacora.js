// Bitácora de acceso mínima: método, ruta, estado, latencia e IP. Nunca se
// registran cuerpos, contraseñas ni tokens; son el botín que busca un atacante
// con acceso a los archivos de log.

const INICIO = Symbol('inicio');

export const bitacora = (req, res, next) => {
  req[INICIO] = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - req[INICIO]) / 1e6;
    const linea = `${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(1)}ms ip=${req.ip}`;
    if (res.statusCode >= 500) console.error(`[5xx] ${linea}`);
    else if (res.statusCode >= 400) console.warn(`[4xx] ${linea}`);
    else console.log(linea);
  });
  next();
};
