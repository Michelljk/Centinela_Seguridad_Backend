import { consultar, contar } from './conexion.js';
import { estadosReporte, tiposReporte } from '../config.js';

// Moderación de incidencias. El estado controla resuelto_en para que la base de
// datos no admita reportes cerrados sin fecha de cierre.

const SELECCION = `
  r.id, r.tipo, r.referencia, r.motivo, r.estado, r.resolucion, r.creado_en, r.resuelto_en,
  r.autor_id, a.nombre AS autor_nombre, a.correo AS autor_correo,
  r.asignado_a, d.nombre AS asignado_nombre,
  pr.nombre AS producto, pv.tienda AS tienda_responsable, u.nombre AS vendedor_responsable,
  pe.folio AS pedido, us.nombre AS usuario_reportado
`;

const DESDE = `
  FROM reportes r
  JOIN usuarios a ON a.id = r.autor_id
  LEFT JOIN usuarios d ON d.id = r.asignado_a
  LEFT JOIN productos pr ON r.tipo = 'producto' AND pr.id = r.referencia
  LEFT JOIN usuarios u ON u.id = pr.vendedor_id
  LEFT JOIN perfiles_vendedor pv ON pv.usuario_id = pr.vendedor_id
  LEFT JOIN pedidos pe ON r.tipo = 'pedido' AND pe.id = r.referencia
  LEFT JOIN usuarios us ON r.tipo = 'usuario' AND us.id = r.referencia
`;

const REFERENCIA = {
  producto: (r) => `Publicación #${r.referencia}`,
  pedido: (r) => `Pedido ${r.pedido ?? `#${r.referencia}`}`,
  usuario: (r) => `Usuario ${r.usuario_reportado ?? `#${r.referencia}`}`,
};

const aReporte = (fila) => fila && ({
  id: Number(fila.id),
  tipo: fila.tipo,
  referencia: Number(fila.referencia),
  asunto: (REFERENCIA[fila.tipo] ?? ((r) => `#${r.referencia}`))(fila),
  motivo: fila.motivo,
  estado: fila.estado,
  resolucion: fila.resolucion,
  creadoEn: fila.creado_en,
  resueltoEn: fila.resuelto_en,
  autor: { id: Number(fila.autor_id), nombre: fila.autor_nombre, correo: fila.autor_correo },
  asignado: fila.asignado_a ? { id: Number(fila.asignado_a), nombre: fila.asignado_nombre } : null,
  responsable: fila.tienda_responsable ?? fila.vendedor_responsable ?? null,
  productoId: fila.tipo === 'producto' ? Number(fila.referencia) : null,
  producto: fila.producto,
  pedido: fila.pedido,
  usuarioReportado: fila.usuario_reportado,
});

// La referencia debe existir: se rechazan reportes huérfanos creados desde la API.
export const referenciaExiste = async (tipo, referencia) => {
  if (tipo === 'producto') return (await contar('SELECT COUNT(*) AS total FROM productos WHERE id = $1', [referencia])) > 0;
  if (tipo === 'usuario') return (await contar('SELECT COUNT(*) AS total FROM usuarios WHERE id = $1', [referencia])) > 0;
  if (tipo === 'pedido') return (await contar('SELECT COUNT(*) AS total FROM pedidos WHERE id = $1', [referencia])) > 0;
  return false;
};

const condicionesBase = ({ estado, tipo, busqueda, autorId }, agregar) => {
  const condiciones = [];
  if (estadosReporte.includes(estado)) condiciones.push(`r.estado = ${agregar(estado)}`);
  if (tiposReporte.includes(tipo)) condiciones.push(`r.tipo = ${agregar(tipo)}`);
  if (busqueda) {
    const patron = agregar(`%${busqueda}%`);
    condiciones.push(`(r.motivo ILIKE ${patron} OR pr.nombre ILIKE ${patron} OR a.nombre ILIKE ${patron} OR pe.folio ILIKE ${patron})`);
  }
  if (autorId) condiciones.push(`r.autor_id = ${agregar(autorId)}`);
  return condiciones;
};

export const listar = async ({ estado = '', tipo = '', busqueda = '', autorId = null, pagina = 1, porPagina = 50 } = {}) => {
  const parametros = [];
  const agregar = (valor) => { parametros.push(valor); return `$${parametros.length}`; };
  const condiciones = condicionesBase({ estado, tipo, busqueda, autorId }, agregar);
  const donde = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';

  const tope = Math.min(Math.max(Number(porPagina) || 50, 1), 100);
  const paginaSegura = Math.max(Number(pagina) || 1, 1);
  const limite = agregar(tope);
  const desplazamiento = agregar((paginaSegura - 1) * tope);

  const filas = await consultar(
    `SELECT ${SELECCION} ${DESDE} ${donde} ORDER BY r.creado_en DESC, r.id DESC LIMIT ${limite} OFFSET ${desplazamiento}`,
    parametros,
  );
  const total = await contar(`SELECT COUNT(*) AS total ${DESDE} ${donde}`, parametros.slice(0, parametros.length - 2));

  return { reportes: filas.map(aReporte), total, pagina: paginaSegura, porPagina: tope };
};

export const porId = async (id) => {
  const filas = await consultar(`SELECT ${SELECCION} ${DESDE} WHERE r.id = $1 LIMIT 1`, [id]);
  return aReporte(filas[0]);
};

export const crear = async ({ tipo, referencia, motivo, autorId }) => {
  const filas = await consultar(`
    INSERT INTO reportes (tipo, referencia, motivo, estado, autor_id)
    VALUES ($1, $2, $3, 'abierto', $4)
    RETURNING id`, [tipo, referencia, motivo, autorId]);
  return porId(filas[0].id);
};

// Transiciones admitidas: desde esta API nadie reabre un reporte cerrado.
const PERMITIDOS = {
  abierto: ['en_revision', 'resuelto', 'rechazado'],
  en_revision: ['resuelto', 'rechazado'],
  resuelto: [],
  rechazado: [],
};

export const transiciones = (estado) => PERMITIDOS[estado] ?? [];

export const actualizar = async (id, { estado, resolucion, asignadoA }) => {
  const asignaciones = [];
  const parametros = [];
  const agregar = (valor) => { parametros.push(valor); return `$${parametros.length}`; };

  if (estado) {
    asignaciones.push(`estado = ${agregar(estado)}`);
    if (estado === 'resuelto' || estado === 'rechazado') {
      asignaciones.push('resuelto_en = CURRENT_TIMESTAMP');
      asignaciones.push(`resolucion = ${agregar(resolucion)}`);
    } else {
      asignaciones.push('resuelto_en = NULL');
      if (resolucion) asignaciones.push(`resolucion = ${agregar(resolucion)}`);
    }
  } else if (resolucion) {
    asignaciones.push(`resolucion = ${agregar(resolucion)}`);
  }

  if (asignadoA !== undefined) {
    asignaciones.push(`asignado_a = ${agregar(asignadoA)}`);
  }

  if (!asignaciones.length) return porId(id);
  parametros.push(id);
  await consultar(`UPDATE reportes SET ${asignaciones.join(', ')} WHERE id = $${parametros.length}`, parametros);
  return porId(id);
};

export const resumenes = async () => {
  const filas = await consultar(`
    SELECT COUNT(*) AS total,
           COUNT(*) FILTER (WHERE estado = 'abierto') AS abiertos,
           COUNT(*) FILTER (WHERE estado = 'en_revision') AS en_revision,
           COUNT(*) FILTER (WHERE estado = 'resuelto') AS resueltos,
           COUNT(*) FILTER (WHERE estado = 'rechazado') AS rechazados,
           COUNT(*) FILTER (WHERE creado_en >= CURRENT_DATE - INTERVAL '7 days') AS semana
    FROM reportes`);
  const fila = filas[0];
  return {
    total: Number(fila.total),
    abiertos: Number(fila.abiertos),
    enRevision: Number(fila.en_revision),
    resueltos: Number(fila.resueltos),
    rechazados: Number(fila.rechazados),
    semana: Number(fila.semana),
  };
};

// Exportación para hojas de cálculo. `alcance: 'detallado'` añade el correo del
// reportante y la nota interna de moderación, que es lo que pide el área de calidad
// cuando audita los rechazos. Reutiliza la misma vista que la lista de moderación.
export const exportar = async ({ estado, tipo, autorId, alcance = 'resumido', porPagina = 500 } = {}) => {
  const { reportes } = await listar({ estado, tipo, autorId, pagina: 1, porPagina });
  return reportes.map((reporte) => (alcance === 'detallado'
    ? [
      reporte.id, reporte.tipo, reporte.asunto, reporte.motivo, reporte.estado,
      reporte.autor.nombre, reporte.autor.correo, reporte.resolucion ?? '', reporte.responsable ?? '',
      new Date(reporte.creadoEn).toISOString(),
    ]
    : [
      reporte.id, reporte.tipo, reporte.asunto, reporte.motivo, reporte.estado,
      reporte.autor.nombre, new Date(reporte.creadoEn).toISOString(),
    ]));
};
