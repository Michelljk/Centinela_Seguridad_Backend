// Cálculos monetarios exactos en centavos. La fuente de precios siempre es PostgreSQL.
const MAX_CENTAVOS = 9999999999; // NUMERIC(10,2): 8 dígitos enteros y 2 decimales

export const centavosDe = (precio) => {
  const cadena = String(precio);
  if (!/^\d+(\.\d{1,2})?$/.test(cadena)) throw new Error('Precio inválido.');
  const [entero, decimales = ''] = cadena.split('.');
  const centavos = BigInt(entero) * 100n + BigInt(decimales.padEnd(2, '0'));
  if (centavos > BigInt(MAX_CENTAVOS)) throw new Error('Precio fuera de rango.');
  return Number(centavos);
};

export const importe = (centavos) => {
  if (!Number.isSafeInteger(centavos) || centavos < 0 || centavos > MAX_CENTAVOS) {
    throw new Error('Importe fuera de rango.');
  }
  return `${Math.trunc(centavos / 100)}.${String(centavos % 100).padStart(2, '0')}`;
};

export const normalizarProductos = (cuerpo) => {
  // Alias compatible con el frontend anterior (items/productId/quantity).
  const elementos = cuerpo?.items ?? cuerpo?.productos;
  if (!Array.isArray(elementos) || elementos.length < 1 || elementos.length > 30) {
    throw new Error('El pedido debe incluir entre 1 y 30 productos.');
  }
  const vistos = new Set();
  const resultado = elementos.map((elemento) => {
    const id = elemento?.productId ?? elemento?.productoId;
    const cantidad = elemento?.quantity ?? elemento?.cantidad;
    if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(cantidad) || cantidad < 1 || cantidad > 99) {
      throw new Error('Identificador o cantidad de producto inválidos.');
    }
    if (vistos.has(id)) throw new Error('No se permiten productos duplicados.');
    vistos.add(id);
    return { id, cantidad };
  });
  // Orden fijo de bloqueo para reducir deadlocks al comprar simultáneamente.
  return resultado.sort((a, b) => a.id - b.id);
};

export const calcularTotales = (lineas) => {
  let subtotal = 0;
  for (const linea of lineas) {
    if (!Number.isSafeInteger(linea.cantidad) || linea.cantidad < 1 || linea.cantidad > 99) {
      throw new Error('Cantidad inválida.');
    }
    subtotal += centavosDe(linea.precio) * linea.cantidad;
    if (!Number.isSafeInteger(subtotal) || subtotal > MAX_CENTAVOS) {
      throw new Error('El subtotal excede el límite permitido.');
    }
  }
  const envio = subtotal > 99900 ? 0 : 14900;
  const total = subtotal + envio;
  if (total > MAX_CENTAVOS) throw new Error('El total excede el límite permitido.');
  return { subtotal: importe(subtotal), envio: importe(envio), descuento: '0.00', total: importe(total) };
};
