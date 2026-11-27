import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';
import { opcionesConexion } from '../config.js';

const { Client } = pg;

export const separarSentencias = (sql) => {
  const sentencias = [];
  let actual = '';
  let entreComillas = null;
  let etiquetaDollar = null;

  for (let i = 0; i < sql.length; i += 1) {
    const caracter = sql[i];
    const siguiente = sql[i + 1];

    if (etiquetaDollar) {
      if (sql.startsWith(etiquetaDollar, i)) {
        actual += etiquetaDollar;
        i += etiquetaDollar.length - 1;
        etiquetaDollar = null;
      } else {
        actual += caracter;
      }
      continue;
    }

    if (entreComillas) {
      actual += caracter;
      if (caracter === entreComillas && siguiente !== entreComillas) {
        entreComillas = null;
      } else if (caracter === entreComillas && siguiente === entreComillas) {
        actual += siguiente;
        i += 1;
      }
      continue;
    }

    if (caracter === '-' && siguiente === '-') {
      while (i < sql.length && sql[i] !== '\n') i += 1;
      actual += '\n';
      continue;
    }

    if (caracter === '$') {
      const etiqueta = sql.slice(i).match(/^\$[A-Za-z_0-9]*\$/)?.[0];
      if (etiqueta) {
        etiquetaDollar = etiqueta;
        actual += etiqueta;
        i += etiqueta.length - 1;
        continue;
      }
    }

    if (caracter === "'" || caracter === '"') {
      entreComillas = caracter;
      actual += caracter;
      continue;
    }

    if (caracter === ';') {
      if (actual.trim()) sentencias.push(actual.trim());
      actual = '';
      continue;
    }

    actual += caracter;
  }

  if (actual.trim()) sentencias.push(actual.trim());

  return sentencias.filter((sentencia) => !sentencia.startsWith('\\'));
};

const archivos = process.argv.slice(2);

if (archivos.length === 0) {
  console.error('Uso: node src/db/aplicar-sql.js <archivo.sql> [mas.sql ...]');
  process.exit(1);
}

const conexion = new Client(opcionesConexion());
await conexion.connect();

for (const archivo of archivos) {
  const sentencias = separarSentencias(readFileSync(resolve(archivo), 'utf8'));
  for (const sentencia of sentencias) {
    await conexion.query(sentencia);
  }
  console.log(`${archivo}: ${sentencias.length} sentencias aplicadas.`);
}

await conexion.end();
