#!/usr/bin/env bash
# Verificación funcional de la API de TechMarket sobre PostgreSQL.
# Uso: bash scripts/verificar-instalacion.sh [http://localhost:4100]
set -uo pipefail

API="${1:-http://localhost:4100}"
CLAVE_PRUEBA='Cliente.2026'
CORREO_PRUEBA="verificable$(date +%s)@correo.com"
fallos=0

imprimir() { printf '%-52s %s\n' "$1" "$2"; }

total() { sed -n 's/.*"total":\([0-9]*\).*/\1/p' <<<"$1"; }

extraer_token() { sed -n 's/.*"token":"\([^"]*\)".*/\1/p' <<<"$1"; }

solicitar() {
  local metodo="$1" ruta="$2" token="${3:-}" cuerpo="${4:-}"
  local args=(-s -X "$metodo" "$API$ruta" -H 'content-type: application/json')
  [[ -n "$token" ]] && args+=(-H "authorization: Bearer $token")
  [[ -n "$cuerpo" ]] && args+=(-d "$cuerpo")
  curl "${args[@]}"
}

esperar() {
  local nombre="$1" esperado="$2" recibido="$3"
  if [[ "$recibido" == *"$esperado"* ]]; then
    imprimir "$nombre" "ok"
  else
    imprimir "$nombre" "FALLA (esperado: $esperado | recibido: ${recibido:0:140})"
    fallos=$((fallos + 1))
  fi
}

esperar_numero() {
  local nombre="$1" esperado="$2" recibido="$3"
  if [[ "$esperado" == "$recibido" ]]; then
    imprimir "$nombre" "ok"
  else
    imprimir "$nombre" "FALLA (esperado: $esperado | recibido: ${recibido:-vacio})"
    fallos=$((fallos + 1))
  fi
}

estado() { curl -s -o /dev/null -w '%{http_code}' -X POST "$API$1" -H 'content-type: application/json' -d "$2"; }

echo "Verificación de instalación · $API"
echo "----- conexión y acceso ---------------------------------"

esperar "GET /api/health" 'conectada' "$(solicitar GET /api/health)"
esperar "raíz de la API" 'TechMarket API' "$(solicitar GET /)"
esperar "rutas sin sesión" 'requiere una sesión' "$(solicitar GET /api/users)"

ADMIN=$(extraer_token "$(solicitar POST /api/auth/login '' "{\"correo\":\"admin@techmarket.mx\",\"clave\":\"Admin.2026\"}")")
esperar "login administrador" '"rol":"administrador"' "$(solicitar POST /api/auth/login '' "{\"correo\":\"admin@techmarket.mx\",\"clave\":\"Admin.2026\"}")"
esperar "login vendedor" '"rol":"vendedor"' "$(solicitar POST /api/auth/login '' "{\"correo\":\"ventas@nexodigital.mx\",\"clave\":\"Vendedor.2026\"}")"
esperar "login comprador" '"rol":"comprador"' "$(solicitar POST /api/auth/login '' '{"correo":"alex.garcia@correo.com","clave":"Cliente.2026"}')"

CLIENTE=$(extraer_token "$(solicitar POST /api/auth/login '' '{"correo":"alex.garcia@correo.com","clave":"Cliente.2026"}')")
esperar "perfil autenticado" 'alex.garcia@correo.com' "$(solicitar GET /api/auth/me "$CLIENTE")"
esperar "catálogo de roles" 'administrador' "$(solicitar GET /api/roles "$ADMIN")"
esperar "CRUD como comprador" 'requiere el rol: administrador' "$(solicitar GET /api/users "$CLIENTE")"

echo "----- usuarios y roles ----------------------------------"

esperar "búsqueda legítima" 'Pixel Store' "$(solicitar GET '/api/users?busqueda=Pixel' "$ADMIN")"
esperar_numero "paginación respetada" "5" "$(sed -n 's/.*"porPagina":\([0-9]*\).*/\1/p' <<<"$(solicitar GET '/api/users?porPagina=5' "$ADMIN")")"
esperar_numero "porPagina limitado a 100" "100" "$(sed -n 's/.*"porPagina":\([0-9]*\).*/\1/p' <<<"$(solicitar GET '/api/users?porPagina=9999' "$ADMIN")")"

NUEVO=$(solicitar POST /api/auth/register '' "{\"nombre\":\"Cuenta Verificable\",\"correo\":\"$CORREO_PRUEBA\",\"clave\":\"$CLAVE_PRUEBA\",\"rol\":\"comprador\"}")
esperar "registro de comprador" '"token"' "$NUEVO"
esperar "correo duplicado" 'ya está registrado' "$(solicitar POST /api/auth/register '' "{\"nombre\":\"Cuenta Verificable\",\"correo\":\"$CORREO_PRUEBA\",\"clave\":\"$CLAVE_PRUEBA\"}")"
FALSO=$(solicitar POST /api/auth/register '' "{\"nombre\":\"Falso Admin\",\"correo\":\"falso$(date +%s)@correo.com\",\"clave\":\"$CLAVE_PRUEBA\",\"rol\":\"administrador\"}")
esperar "rol privilegiado ignorado" '"rol":"comprador"' "$FALSO"
FALSO_ID=$(sed -n 's/.*"id":\([0-9]*\).*/\1/p' <<<"$FALSO")

NUEVO_ID=$(sed -n 's/.*"id":\([0-9]*\).*/\1/p' <<<"$NUEVO")
esperar_numero "alta visible en el CRUD" "$NUEVO_ID" "$(sed -n 's/.*"id":\([0-9]*\).*/\1/p' <<<"$(solicitar GET "/api/users?busqueda=$CORREO_PRUEBA" "$ADMIN")")"

esperar "edición de usuario" '"rol":"vendedor"' "$(solicitar PUT "/api/users/$NUEVO_ID" "$ADMIN" "{\"rol\":\"vendedor\",\"nombre\":\"Cuenta Verificable\"}")"
esperar "suspensión" 'suspendido' "$(solicitar PATCH "/api/users/$NUEVO_ID/status" "$ADMIN" '{"estado":"suspendido"}')"
esperar "acero suspendido" 'cuenta está suspendida' "$(solicitar POST /api/auth/login '' "{\"correo\":\"$CORREO_PRUEBA\",\"clave\":\"$CLAVE_PRUEBA\"}")"
esperar "reactivación" 'activo' "$(solicitar PATCH "/api/users/$NUEVO_ID/status" "$ADMIN" '{"estado":"activo"}')"
esperar "bloqueo del autodesgrado" 'tu propio rol' "$(solicitar PUT "/api/users/1" "$ADMIN" '{"rol":"comprador"}')"

echo "----- controles de seguridad -----------------------------"

esperar_numero "inyección SQL sin resultados" "0" "$(total "$(solicitar GET "/api/users?busqueda=x%27%20OR%201%3D1%20OR%20u.correo%20LIKE%20%27y" "$ADMIN")")"
esperar_numero "comilla sin cerrar sin error" "0" "$(total "$(solicitar GET "/api/users?busqueda=x%27%20AND" "$ADMIN")")"
esperar_numero "UNION SELECT neutralizado" "0" "$(total "$(solicitar GET "/api/users?busqueda=%27%20UNION%20SELECT%20id%2C%20correo%20FROM%20usuarios%20--" "$ADMIN")")"
esperar "IDOR: el perfil ignora el parámetro" 'alex.garcia@correo.com' "$(solicitar GET '/api/auth/me?usuario_id=1' "$CLIENTE")"
SIN_HASH=$(solicitar GET '/api/users?porPagina=100' "$ADMIN" | grep -c 'scrypt' || true)
esperar_numero "el hash de la clave nunca se expone" "0" "$SIN_HASH"

CABECERAS=$(curl -s -D - -o /dev/null "$API/api/health")
esperar "cabecera X-Content-Type-Options" 'nosniff' "$CABECERAS"
esperar "cabecera X-Frame-Options" 'DENY' "$CABECERAS"
esperar "cabecera Cache-Control" 'no-store' "$CABECERAS"
esperar_numero "X-Powered-By ausente" "0" "$(grep -ci 'x-powered-by' <<<"$CABECERAS" || true)"
esperar_numero "Server sin versión detallada" "0" "$(grep -ciE 'server: (nginx/[0-9]|express)' <<<"$CABECERAS" || true)"

esperar_numero "primer intento fallido" "401" "$(estado /api/auth/login "{\"correo\":\"$CORREO_PRUEBA\",\"clave\":\"Fallida.0001\"}")"
esperar_numero "segundo intento fallido bloquea" "429" "$(estado /api/auth/login "{\"correo\":\"$CORREO_PRUEBA\",\"clave\":\"Fallida.0002\"}")"
esperar_numero "el bloqueo aplica aunque acierte" "429" "$(estado /api/auth/login "{\"correo\":\"$CORREO_PRUEBA\",\"clave\":\"$CLAVE_PRUEBA\"}")"
esperar "desbloqueo administrativo" 'Cuenta desbloqueada' "$(solicitar POST "/api/users/$NUEVO_ID/unlock" "$ADMIN")"
esperar_numero "acceso restablecido" "200" "$(estado /api/auth/login "{\"correo\":\"$CORREO_PRUEBA\",\"clave\":\"$CLAVE_PRUEBA\"}")"

esperar "ruta desconocida" 'no existe' "$(solicitar GET /api/no-existe)"
esperar "token inventado" 'requiere una sesión' "$(solicitar GET /api/auth/me 'no-es-un-token')"

echo "----- limpieza ------------------------------------------"

esperar "salir cierra la sesión" 'Sesión cerrada' "$(solicitar POST /api/auth/logout "$CLIENTE")"
esperar "token revocado" 'requiere una sesión' "$(solicitar GET /api/auth/me "$CLIENTE")"
esperar_numero "cuenta de prueba eliminada" "204" "$(curl -s -o /dev/null -w '%{http_code}' -X DELETE "$API/api/users/$NUEVO_ID" -H "authorization: Bearer $ADMIN")"
curl -s -o /dev/null -X DELETE "$API/api/users/$FALSO_ID" -H "authorization: Bearer $ADMIN"
esperar_numero "el historial protege la cuenta" "409" "$(curl -s -o /dev/null -w '%{http_code}' -X DELETE "$API/api/users/5" -H "authorization: Bearer $ADMIN")"

echo "---------------------------------------------------------"
if [[ "$fallos" -eq 0 ]]; then
  echo "Instalación verificada: todos los chequeos pasaron."
else
  echo "Instalación con $fallos chequeo(s) fallido(s). Revisa el contenedor de PostgreSQL y el archivo .env."
fi
exit "$fallos"
