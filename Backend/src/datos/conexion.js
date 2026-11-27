import pg from 'pg';
import { opcionesConexion } from '../config.js';

const { Pool } = pg;

export const pool = new Pool({
  ...opcionesConexion(),
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

export const consultar = async (sql, parametros = []) => {
  const resultado = await pool.query(sql, parametros);
  return resultado.rows;
};

export const contar = async (sql, parametros = []) => {
  const filas = await consultar(sql, parametros);
  return Number(filas[0]?.total ?? 0);
};

export const cerrarPool = () => pool.end();
