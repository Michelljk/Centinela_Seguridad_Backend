import { config } from '../config.js';

const registros = new Map();
const clave = (ip, correo) => `${String(ip ?? 'desconocida')}|${String(correo ?? '').toLowerCase()}`;
const ventana = () => config.login.bloqueoMinutos * 60 * 1000;

const purgar = (ahora) => {
  for (const [llave, registro] of registros) {
    if (registro.bloqueadoHasta && registro.bloqueadoHasta <= ahora) registros.delete(llave);
    else if (ahora - registro.inicio > ventana()) registros.delete(llave);
  }
};

export const intentosMaximos = () => config.login.intentosMaximos;

export const minutosRestantes = (ip, correo, ahora = Date.now()) => {
  const registro = registros.get(clave(ip, correo));
  if (!registro?.bloqueadoHasta || registro.bloqueadoHasta <= ahora) return 0;
  return Math.ceil((registro.bloqueadoHasta - ahora) / 60000);
};

export const bloqueado = (ip, correo, ahora = Date.now()) => {
  purgar(ahora);
  return minutosRestantes(ip, correo, ahora) > 0;
};

export const registrarFallo = (ip, correo, ahora = Date.now()) => {
  purgar(ahora);
  const llave = clave(ip, correo);
  const registro = registros.get(llave) ?? { fallidos: 0, inicio: ahora, bloqueadoHasta: null };

  registro.fallidos += 1;

  if (registro.fallidos >= config.login.intentosMaximos) {
    registro.bloqueadoHasta = ahora + ventana();
    registro.fallidos = 0;
    registro.inicio = ahora;
  }

  registros.set(llave, registro);
  return { bloqueado: Boolean(registro.bloqueadoHasta), fallidos: registro.fallidos };
};

export const registrarExito = (ip, correo) => {
  registros.delete(clave(ip, correo));
};

export const limpiarCorreo = (correo) => {
  const objetivo = String(correo ?? '').toLowerCase();
  let borrados = 0;
  for (const llave of registros.keys()) {
    if (llave.endsWith(`|${objetivo}`)) {
      registros.delete(llave);
      borrados += 1;
    }
  }
  return borrados;
};

export const reiniciar = () => registros.clear();

export const enMemoria = () => registros.size;
