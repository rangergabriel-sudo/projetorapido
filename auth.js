require('dotenv').config();
const fs = require('fs');
const path = require('path');
const axios = require('axios');

const DEFAULT_AUTH_URL = 'https://ws-api.toasttab.com/authentication/v1/authentication/login';

function parseArgs() {
  const args = process.argv.slice(2);
  const parsed = {
    storeFile: null,
  };

  args.forEach((arg, index) => {
    if (arg === '--file' || arg === '-f') {
      parsed.storeFile = args[index + 1];
    }
  });

  return parsed;
}

function getStoreFiles(storeFile) {
  if (storeFile) {
    return [storeFile];
  }

  const envFiles = process.env.ARQUIVOS || process.env.STORE_FILES || '';
  return envFiles
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

function resolveStoreFilePath(storeFile) {
  if (!storeFile) {
    console.error('Erro: informe o arquivo de credencial com --file <arquivo> ou defina ARQUIVOS no .env.');
    process.exit(1);
  }

  return path.resolve(process.cwd(), storeFile);
}

function readStoreConfig(storeFilePath) {
  if (!fs.existsSync(storeFilePath)) {
    console.error(`Erro: arquivo de credencial não encontrado: ${storeFilePath}`);
    process.exit(1);
  }

  try {
    const raw = fs.readFileSync(storeFilePath, 'utf8');
    return JSON.parse(raw);
  } catch (error) {
    console.error(`Erro ao ler ${storeFilePath}:`, error.message);
    process.exit(1);
  }
}

function writeStoreConfig(storeFilePath, config) {
  try {
    fs.writeFileSync(storeFilePath, JSON.stringify(config, null, 2) + '\n', 'utf8');
    console.log(`Token salvo em ${storeFilePath}`);
  } catch (error) {
    console.error(`Não foi possível gravar o arquivo ${storeFilePath}:`, error.message);
    process.exit(1);
  }
}

async function requestToken(storeConfig, authUrl) {
  const clientId = storeConfig.clientId || process.env.CLIENT_ID;
  const clientSecret = storeConfig.clientSecret || process.env.CLIENT_SECRET;
  const userAccessType = storeConfig.userAccessType || process.env.USER_ACCESS_TYPE;

  if (!clientId || !clientSecret || !userAccessType) {
    console.error('Erro: o arquivo de credencial deve conter clientId, clientSecret e userAccessType, ou defina-os no .env.');
    process.exit(1);
  }

  try {
    const response = await axios.post(
      authUrl,
      {
        clientId,
        clientSecret,
        grantType: 'client_credentials',
        userAccessType,
      },
      {
        headers: {
          'Content-Type': 'application/json',
        },
      }
    );

    const data = response.data;
    const token = data.accessToken || data.access_token || data?.token?.accessToken || data?.token?.access_token;

    if (!token) {
      console.error('Resposta inesperada do servidor de autenticação:');
      console.error(JSON.stringify(data, null, 2));
      process.exit(1);
    }

    return token;
  } catch (error) {
    if (error.response) {
      console.error('Erro na requisição de autenticação:', error.response.status);
      console.error(JSON.stringify(error.response.data, null, 2));
    } else {
      console.error('Erro:', error.message);
    }
    process.exit(1);
  }
}

(async () => {
  const args = parseArgs();
  const storeFiles = getStoreFiles(args.storeFile);

  if (!storeFiles.length) {
    console.error('Erro: informe ao menos um arquivo de credencial com --file <arquivo> ou defina ARQUIVOS no .env.');
    process.exit(1);
  }

  for (const storeFile of storeFiles) {
    try {
      const storeFilePath = resolveStoreFilePath(storeFile);
      const storeConfig = readStoreConfig(storeFilePath);
      const authUrl = storeConfig.authUrl || process.env.AUTH_URL || DEFAULT_AUTH_URL;

      console.log(`\nAutenticando ${storeFile}...`);
      const token = await requestToken(storeConfig, authUrl);
      storeConfig.accessToken = token;
      writeStoreConfig(storeFilePath, storeConfig);
    } catch (error) {
      console.error(`Erro ao processar ${storeFile}:`, error.message);
    }
  }
})();
