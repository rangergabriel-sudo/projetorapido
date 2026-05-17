# Relatório de horas trabalhadas

Este projeto consulta a API descrita em `documentacao.yaml` e gera um relatório de horas trabalhadas por funcionário, dia a dia.

## Instalação

```bash
npm install
```

## Configuração

Defina as variáveis de ambiente antes de executar:

- `BASE_URL` - URL base da API. Exemplo: `https://ws-api.toasttab.com/labor/v1`
- `STORE_FILES` - lista de arquivos JSON de credenciais, separados por vírgula. Exemplo: `maitland.json,florida_mall.json,ucf.json`
- `ACCESS_TOKEN` - token OAuth2 Bearer válido para acessar a API quando você usar `RESTAURANT_EXTERNAL_ID(S)` em vez de arquivos de loja
- `RESTAURANT_EXTERNAL_ID` - ID externo do restaurante exigido pelo cabeçalho `Toast-Restaurant-External-ID`
- `RESTAURANT_EXTERNAL_IDS` - IDs externos dos restaurantes separados por vírgula
- `RESTAURANT_CANDIDATE_IDS` - IDs candidatos ou valores a serem verificados automaticamente

### Arquivo de credencial por loja

Cada arquivo de loja deve ser um JSON com pelo menos os campos:

- `clientId`
- `clientSecret`
- `userAccessType`
- `restaurantId` ou `restaurantExternalId` ou `externalId`

Após a autenticação, `auth.js` adicionará `accessToken` neste arquivo.

Exemplo de arquivo de loja (`maitland.json`):

```json
{
  "name": "Maitland",
  "clientId": "seu_client_id",
  "clientSecret": "seu_client_secret",
  "userAccessType": "YOUR_USER_ACCESS_TYPE",
  "restaurantId": "seu_restaurant_id"
}
```

## Descobrir IDs de restaurante

Se você não tiver os IDs reais dos restaurantes, execute o script de descoberta:

```bash
npm run discover-ids
```

O script tenta vários endpoints plausíveis e imprime as respostas da API.

## Autenticação por loja

Para gerar o token e gravar em um arquivo de credencial específico:

```bash
node auth.js --file maitland.json
```

Ou usando a variável de ambiente `STORE_FILE`:

```bash
STORE_FILE=maitland.json node auth.js
```

## Execução

Quando você usar arquivos de credenciais por loja:

```bash
BASE_URL=https://ws-api.toasttab.com/labor/v1 \
STORE_FILES=maitland.json,florida_mall.json,ucf.json \
npm start
```

Quando você usar um token global e restaurantes definidos em variáveis de ambiente:

```bash
BASE_URL=https://ws-api.toasttab.com/labor/v1 \
RESTAURANT_EXTERNAL_ID=seu_restaurant_id \
ACCESS_TOKEN=seu_token_oauth \
npm start
```

### Parâmetros opcionais

- `--start YYYY-MM-DD` - data inicial do relatório
- `--end YYYY-MM-DD` - data final do relatório

Exemplo:

```bash
node index.js --start 2026-05-01 --end 2026-05-08
```
