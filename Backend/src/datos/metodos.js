import { consultar } from './conexion.js';
import { sinMarcado } from '../validar/texto.js';

// Métodos de pago de la cuenta.
//
// Regla de diseño y de seguridad: el número completo de la tarjeta se usa únicamente
// para validar (checksum) y derivar marca + últimos 4 dígitos. Nunca se devuelve,
// nunca se registra y nunca se escribe en la base de datos. No hay pasarela real:
// en el laboratorio el pago se confirma en la propia tabla.

const SELECCION = `
  id, usuario_id, tipo, titular, marca, ultimos4, banco,
  vencimiento_mes, vencimiento_ano, predeterminado, confirmado_en, creado_en, actualizado_en
`;

const aMetodo = (fila) => fila && ({
  id: Number(fila.id),
  usuarioId: Number(fila.usuario_id),
  tipo: fila.tipo,
  titular: fila.titular,
  marca: fila.marca ?? null,
  ultimos4: fila.ultimos4 ?? null,
  banco: fila.banco ?? '',
  vencimiento: fila.vencimiento_mes
    ? `${String(fila.vencimiento_mes).padStart(2, '0')}/${String(fila.vencimiento_ano).slice(-2)}`
    : null,
  predeterminado: Boolean(fila.predeterminado),
  confirmadoEn: fila.confirmado_en,
  creadoEn: fila.creado_en,
  // Referencia corta y sin datos sensibles, lista para congelarse en el pedido.
  detalle: detalle(fila),
});

export function detalle(fila) {
  if (!fila) return null;
  if (fila.tipo === 'tarjeta') return `${(fila.marca ?? 'tarjeta').toUpperCase()} •••• ${fila.ultimos4}`;
  if (fila.tipo === 'transferencia') return `Transferencia ${fila.banco ? `· ${fila.banco}` : ''}`.trim();
  if (fila.tipo === 'paypal') return `PayPal · ${fila.titular}`;
  if (fila.tipo === 'tienda') return 'Pago en tienda';
  return 'Efectivo contra entrega';
}

const DIGITOS = (valor) => String(valor ?? '').replace(/[\s-]/g, '');

/** Algoritmo de Luhn: descarta números mal escritos antes de aceptar el método. */
export const esNumeroValido = (numero) => {
  const limpio = DIGITOS(numero);
  if (!/^\d{13,19}$/.test(limpio)) return false;
  let suma = 0;
  let doble = false;
  for (let i = limpio.length - 1; i >= 0; i -= 1) {
    let cifra = Number(limpio[i]);
    if (doble) {
      cifra *= 2;
      if (cifra > 9) cifra -= 9;
    }
    suma += cifra;
    doble = !doble;
  }
  return suma % 10 === 0;
};

/** Marca por rango de prefijos (BIN). Solo se guarda el nombre, no el número. */
export const marcaDe = (numero) => {
  const n = DIGITOS(numero);
  if (/^4/.test(n)) return 'visa';
  if (/^(5[1-5]|2(2[2-9]|[3-6][0-9]|7[01]|720))/.test(n)) return 'mastercard';
  if (/^3[47]/.test(n)) return 'amex';
  if (/^(4(026|17|40|5|7|9)|50(?:0|17|6|9)\d|6(0|363|559|87))/.test(n)) return 'carnet';
  return 'visa';
};

export const listar = async (usuarioId) => {
  const filas = await consultar(
    `SELECT ${SELECCION} FROM metodos_pago WHERE usuario_id = $1
     ORDER BY predeterminado DESC, creado_en DESC`,
    [usuarioId],
  );
  return filas.map(aMetodo);
};

export const porUsuario = async (usuarioId, id) => {
  const filas = await consultar(
    `SELECT ${SELECCION} FROM metodos_pago WHERE usuario_id = $1 AND id = $2`,
    [usuarioId, Number(id)],
  );
  return aMetodo(filas[0] ?? null);
};

export const predeterminado = async (usuarioId) => {
  const filas = await consultar(
    `SELECT ${SELECCION} FROM metodos_pago WHERE usuario_id = $1
     ORDER BY predeterminado DESC, creado_en DESC LIMIT 1`,
    [usuarioId],
  );
  return aMetodo(filas[0] ?? null);
};

export const contar = async (usuarioId) => {
  const filas = await consultar('SELECT COUNT(*) AS total FROM metodos_pago WHERE usuario_id = $1', [usuarioId]);
  return Number(filas[0].total);
};

/**
 * Crea el método a partir de los datos del formulario.
 * `numero` se recibe, se valida y se descarta: solo quedan marca y últimos 4 dígitos.
 */
export const crear = async (usuarioId, datos = {}) => {
  const tipo = ['tarjeta', 'transferencia', 'paypal', 'efectivo', 'tienda'].includes(datos.tipo)
    ? datos.tipo
    : 'tarjeta';
  const titular = sinMarcado(datos.titular, 120);
  const banco = sinMarcado(datos.banco, 60) || null;
  let marca = null;
  let ultimos4 = null;
  let mes = null;
  let ano = null;

  if (tipo === 'tarjeta') {
    marca = marcaDe(datos.numero);
    ultimos4 = DIGITOS(datos.numero).slice(-4);
    mes = Number(datos.vencimientoMes);
    const anoTexto = String(datos.vencimientoAno ?? '').trim();
    ano = anoTexto.length === 2 ? 2000 + Number(anoTexto) : Number(anoTexto);
  }

  const filas = await consultar(
    `INSERT INTO metodos_pago (
       usuario_id, tipo, titular, marca, ultimos4, banco, vencimiento_mes, vencimiento_ano,
       predeterminado, confirmado_en
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
             NOT EXISTS(SELECT 1 FROM metodos_pago WHERE usuario_id = $1),
             CASE WHEN $9 THEN CURRENT_TIMESTAMP ELSE NULL END)
     RETURNING id`,
    // El pago en efectivo o en tienda nace confirmado: no tiene datos que verificar.
    // Se pasa como parámetro propio para no usar $2 en dos contextos de tipos distintos.
    [usuarioId, tipo, titular, marca, ultimos4, banco, mes, ano, tipo === 'efectivo' || tipo === 'tienda'],
  );
  return porUsuario(usuarioId, filas[0].id);
};

export const confirmar = async (usuarioId, id) => {
  const filas = await consultar(
    `UPDATE metodos_pago SET confirmado_en = CURRENT_TIMESTAMP, actualizado_en = CURRENT_TIMESTAMP
     WHERE usuario_id = $1 AND id = $2 AND confirmado_en IS NULL
     RETURNING id`,
    [usuarioId, Number(id)],
  );
  return filas.length ? porUsuario(usuarioId, id) : null;
};

export const marcarPredeterminado = async (usuarioId, id) => {
  await consultar('UPDATE metodos_pago SET predeterminado = FALSE WHERE usuario_id = $1', [usuarioId]);
  const filas = await consultar(
    `UPDATE metodos_pago SET predeterminado = TRUE, actualizado_en = CURRENT_TIMESTAMP
     WHERE usuario_id = $1 AND id = $2 RETURNING id`,
    [usuarioId, Number(id)],
  );
  return Boolean(filas.length);
};

export const eliminar = async (usuarioId, id) => {
  const borrada = await consultar(
    'DELETE FROM metodos_pago WHERE usuario_id = $1 AND id = $2 RETURNING predeterminado',
    [usuarioId, Number(id)],
  );
  if (borrada.length && borrada[0].predeterminado) {
    const restante = await consultar(
      'SELECT id FROM metodos_pago WHERE usuario_id = $1 ORDER BY creado_en LIMIT 1',
      [usuarioId],
    );
    if (restante.length) await marcarPredeterminado(usuarioId, restante[0].id);
  }
  return Boolean(borrada.length);
};
