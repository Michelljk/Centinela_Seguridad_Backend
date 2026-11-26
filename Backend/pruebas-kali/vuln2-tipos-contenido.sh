#!/usr/bin/env bash
# Comprobación pasiva de la configuración de cabeceras; solo localhost por defecto.
# Para una prueba autorizada, activar el fragmento location-header-vulnerable.conf.
set -euo pipefail
BASE="${1:-http://127.0.0.1}"
RUTA="${BASE%/}/lab/vulnerabilidad/header-mime"
RESPUESTA="$(curl --silent --show-error --include --max-time 5 "$RUTA")"
if ! grep -qi '^Content-Type: text/plain' <<<"$RESPUESTA"; then
  echo "No se confirmó Content-Type: text/plain en $RUTA (¿el fragmento de laboratorio está habilitado?)." >&2
  exit 1
fi
if grep -qi '^X-Content-Type-Options: *nosniff' <<<"$RESPUESTA"; then
  echo 'La respuesta incluye nosniff; la condición vulnerable no está activa.' >&2
  exit 1
fi
echo 'Confirmado solo en el servidor local de laboratorio: contenido HTML servido como text/plain y sin X-Content-Type-Options.'
echo 'Desactive el fragmento vulnerable y recargue Nginx al terminar.'
