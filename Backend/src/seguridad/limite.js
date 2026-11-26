import { config } from '../config.js';

// Limitador propio en memoria (sin dependencias externas) con ventana deslizante.
// Se aplica por grupo de rutas y por IP para contener fuerza bruta, enumeración de
// correos, abuso de registros y carga excesiva de endpoints costosos.

const grupos = new Map();
const llave = (grupo, ip) => `${grupo}|${String(ip ?? 'desconocida')}`;

const caducar = (ahora) => {
  for (const [clave, registro] of grupos) {
    if (registro.reiniciar <= ahora) grupos.delete(clave);
  }
};

/**
 * Intermediario de límite de peticiones.
 * @param {string} grupo nombre del grupo (sirve de clave interna)
 * @param {{maximo: number, ventanaSegundos: number}|string} politica número de política
 *        conocida o un objeto explícito {maximo, ventanaSegundos}
 */
export const limitar = (grupo, politica) => {
  const config_politica = typeof politica === 'string' ? config.limites[politica] : politica;
  if (!config_politica) throw new Error(`Política de límite desconocida: ${politica}`);
  const { maximo, ventanaSegundos } = config_politica;

  return (req, res, next) => {
    const ahora = Date.now();
    caducar(ahora);
    const clave = llave(grupo, req.ip);
    let registro = grupos.get(clave);

    if (!registro || registro.reiniciar <= ahora) {
      registro = { eventos: [], reiniciar: ahora + ventanaSegundos * 1000 };
      grupos.set(clave, registro);
    }

    registro.eventos = registro.eventos.filter((momento) => momento > ahora - ventanaSegundos * 1000);

    if (registro.eventos.length >= maximo) {
      const esperaSegundos = Math.ceil((registro.eventos[0] + ventanaSegundos * 1000 - ahora) / 1000);
      res.setHeader('Retry-After', String(Math.max(esperaSegundos, 1)));
      return res.status(429).json({
        error: 'Has realizado demasiadas solicitudes. Inténtalo de nuevo más tarde.',
        esperarSegundos: Math.max(esperaSegundos, 1),
      });
    }

    registro.eventos.push(ahora);
    return next();
  };
};

export const reiniciar = () => grupos.clear();
export const gruposActivos = () => grupos.size;

/**
 * Limitador que solo cuenta respuestas denegadas (401/403). Un usuario legítimo
 * no paga el pato de las intentonas de fuerza bruta de otro, pero una ráfaga de
 * credenciales inválidas sí queda cortada.
 */
export const limitarFallos = (grupo, politica) => {
  const { maximo, ventanaSegundos } = typeof politica === 'string' ? config.limites[politica] : politica;

  return (req, res, next) => {
    const ahora = Date.now();
    caducar(ahora);
    const clave = llave(grupo, req.ip);
    let registro = grupos.get(clave);

    if (!registro || registro.reiniciar <= ahora) {
      registro = { eventos: [], reiniciar: ahora + ventanaSegundos * 1000 };
      grupos.set(clave, registro);
    }

    registro.eventos = registro.eventos.filter((momento) => momento > ahora - ventanaSegundos * 1000);

    if (registro.eventos.length >= maximo) {
      const esperaSegundos = Math.ceil((registro.eventos[0] + ventanaSegundos * 1000 - ahora) / 1000);
      res.setHeader('Retry-After', String(Math.max(esperaSegundos, 1)));
      return res.status(429).json({
        error: 'Demasiados intentos fallidos desde este equipo. Vuelve a intentar más tarde.',
        esperarSegundos: Math.max(esperaSegundos, 1),
      });
    }

    res.on('finish', () => {
      if (res.statusCode === 401 || res.statusCode === 403) {
        registro.eventos.push(Date.now());
      }
    });

    return next();
  };
};
