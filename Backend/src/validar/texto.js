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

/**
 * Texto sin etiquetas de marco. Se suma a limpiarTexto en los campos libres nuevos
 * (direcciones y notas): la capa de presentación ya escapa, pero así el dato
 * tampoco arranca etiquetas cuando otro cliente lo reutiliza.
 */
export const sinMarcado = (valor, max = 200) => String(valor ?? '')
  .replace(/[\u0000-\u001f\u007f]/g, ' ')
  .replace(/<\/?[^>]*>/gi, ' ')
  .replace(/[<>]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, max);
