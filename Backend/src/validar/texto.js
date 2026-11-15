export const limpiarTexto = (valor, maximo = 200) =>
  String(valor ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maximo)
    .trim();

export const normalizarCorreo = (valor) => limpiarTexto(valor, 160).toLowerCase();

export const esCorreoValido = (valor) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(valor ?? ''));

export const esEntero = (valor, minimo = -Infinity, maximo = Infinity) => {
  const numero = Number(valor);
  return Number.isInteger(numero) && numero >= minimo && numero <= maximo;
};

export const esDecimal = (valor, minimo = 0, maximo = 99999999.99) => {
  const numero = Number(valor);
  return Number.isFinite(numero) && numero >= minimo && numero <= maximo;
};

export const elegir = (origen, campos) =>
  campos.reduce((acumulado, campo) => {
    if (origen?.[campo.nombre] !== undefined) acumulado[campo.nombre] = campo.lectura(origen[campo.nombre]);
    return acumulado;
  }, {});
