#!/usr/bin/env bash
# Разворачивает ретранслятор «Смотреть вместе» в Yandex Cloud: сервисный аккаунт, serverless YDB с двумя таблицами,
# функцию и API Gateway с WebSocket. Повторный запуск обновляет функцию и шлюз, остальное не трогает.
# Нужны настроенный `yc` (yc init), curl и node. Каталог берётся из `yc config get folder-id`.
set -euo pipefail
cd "$(dirname "$0")"

NAME=animoon-watch
RUNTIME=${RUNTIME:-nodejs22}
FOLDER=$(yc config get folder-id)
echo "Каталог: $FOLDER"

# поле из JSON на stdin: field id, field document_api_endpoint
field () {
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const v=JSON.parse(s)[process.argv[1]];console.log(v??"")}catch{console.log("")}})' "$1"
}

# сервисный аккаунт: функция пишет в YDB и шлёт в сокеты, шлюз вызывает функцию
SA=$(yc iam service-account get --name "$NAME" --format json 2>/dev/null | field id || true)
if [ -z "$SA" ]; then
  SA=$(yc iam service-account create --name "$NAME" --format json | field id)
fi
echo "Сервисный аккаунт: $SA"
for role in ydb.editor api-gateway.websocketWriter functions.functionInvoker; do
  yc resource-manager folder add-access-binding "$FOLDER" --role "$role" --subject "serviceAccount:$SA" >/dev/null 2>&1 || true
done

# serverless YDB: в бесплатный лимит входят 1 млн операций и 1 ГБ в месяц
if ! yc ydb database get --name "$NAME" >/dev/null 2>&1; then
  yc ydb database create --name "$NAME" --serverless >/dev/null
fi
until [ "$(yc ydb database get --name "$NAME" --format json | field status)" = "RUNNING" ]; do sleep 5; done
DOCAPI=$(yc ydb database get --name "$NAME" --format json | field document_api_endpoint)
echo "Document API: $DOCAPI"

TOKEN=$(yc iam create-token)
create_table () {
  local out
  # новая база ещё с минуту отвечает «not ready to serve requests»
  for _ in $(seq 1 18); do
    out=$(curl -sS -X POST "$DOCAPI" \
      -H "Authorization: Bearer $TOKEN" \
      -H 'Content-Type: application/x-amz-json-1.0' \
      -H 'X-Amz-Target: DynamoDB_20120810.CreateTable' \
      -d "$2")
    case "$out" in *ServiceUnavailable*) sleep 10 ;; *) break ;; esac
  done
  case "$out" in
    *ResourceInUse*|*already*) echo "Таблица $1 уже есть" ;;
    *__type*) echo "Таблица $1: $out"; exit 1 ;;
    *) echo "Таблица $1 создана" ;;
  esac
}
create_table connections '{"TableName":"connections","AttributeDefinitions":[{"AttributeName":"id","AttributeType":"S"}],"KeySchema":[{"AttributeName":"id","KeyType":"HASH"}]}'
create_table users '{"TableName":"users","AttributeDefinitions":[{"AttributeName":"id","AttributeType":"S"}],"KeySchema":[{"AttributeName":"id","KeyType":"HASH"}]}'
create_table rooms '{"TableName":"rooms","AttributeDefinitions":[{"AttributeName":"room","AttributeType":"S"},{"AttributeName":"id","AttributeType":"S"}],"KeySchema":[{"AttributeName":"room","KeyType":"HASH"},{"AttributeName":"id","KeyType":"RANGE"}]}'

# функция
if ! yc serverless function get --name "$NAME" >/dev/null 2>&1; then
  yc serverless function create --name "$NAME" >/dev/null
fi
FUNCTION=$(yc serverless function get --name "$NAME" --format json | field id)
SRC=$(mktemp -d)
cp index.js package.json "$SRC/"
yc serverless function version create \
  --function-name "$NAME" \
  --runtime "$RUNTIME" \
  --entrypoint index.handler \
  --memory 128m \
  --execution-timeout 10s \
  --service-account-id "$SA" \
  --environment "DOCAPI_ENDPOINT=$DOCAPI" \
  --source-path "$SRC" >/dev/null
rm -rf "$SRC"
echo "Функция: $FUNCTION"

# шлюз
SPEC=$(mktemp)
sed "s/FUNCTION_ID/$FUNCTION/g; s/SERVICE_ACCOUNT_ID/$SA/g" gateway.yaml > "$SPEC"
if yc serverless api-gateway get --name "$NAME" >/dev/null 2>&1; then
  yc serverless api-gateway update --name "$NAME" --spec "$SPEC" >/dev/null
else
  yc serverless api-gateway create --name "$NAME" --spec "$SPEC" >/dev/null
fi
rm -f "$SPEC"
DOMAIN=$(yc serverless api-gateway get --name "$NAME" --format json | field domain)
echo
echo "Готово. Адрес для приложения (WATCH_SERVER в src/stores/watchTogether.ts):"
echo "wss://$DOMAIN/ws"
