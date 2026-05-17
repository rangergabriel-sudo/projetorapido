require('dotenv').config();
const axios = require('axios');

const BASE_URL = process.env.BASE_URL;
const ACCESS_TOKEN = process.env.ACCESS_TOKEN;

if (!BASE_URL) {
  console.error('Erro: defina BASE_URL no seu .env.');
  process.exit(1);
}

if (!ACCESS_TOKEN) {
  console.error('Erro: defina ACCESS_TOKEN no seu .env.');
  process.exit(1);
}

const baseUrl = new URL(BASE_URL);
const hostOrigin = `${baseUrl.protocol}//${baseUrl.host}`;
const hostPaths = [
  hostOrigin,
  BASE_URL.replace(/\/labor\/v\d+\/?$/, ''),
  BASE_URL.replace(/\/v\d+\/?$/, ''),
].filter(Boolean).map((value) => value.replace(/\/+$/, ''));

const endpoints = [
  '/restaurants/v1/locations',
  '/restaurants/v2/locations',
  '/locations/v1/locations',
  '/locations/v2/locations',
  '/locations',
  '/restaurants',
  '/locations/v1',
  '/locations/v2',
  '/restaurant/v1/locations',
  '/restaurant/v2/locations',
  '/labor/v1/restaurants',
  '/labor/v1/locations',
  '/restaurants/v1',
  '/restaurants/v2',
];

const RESTAURANT_CANDIDATE_IDS = (process.env.RESTAURANT_CANDIDATE_IDS || '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

const headers = {
  'Authorization': `Bearer ${ACCESS_TOKEN}`,
  'Content-Type': 'application/json',
};

async function verifyCandidateId(candidate) {
  const url = `${BASE_URL.replace(/\/+$/, '')}/employees`;
  try {
    const response = await axios.get(url, {
      headers: {
        ...headers,
        'Toast-Restaurant-External-ID': candidate,
      },
      timeout: 15000,
    });
    console.log(`\n[VERIFIED] ${candidate} -> ${response.status} OK`);
    return true;
  } catch (error) {
    if (error.response) {
      console.log(`\n[INVALID] ${candidate} -> ${error.response.status}`);
      console.log(JSON.stringify(error.response.data, null, 2));
    } else {
      console.log(`\n[INVALID] ${candidate} -> ${error.message}`);
    }
    return false;
  }
}

function collectIds(value, prefix = '') {
  const ids = new Set();
  const candidateKeys = [
    'id',
    'guid',
    'locationId',
    'location_id',
    'externalId',
    'restaurantId',
    'restaurant_id',
    'code',
  ];

  if (Array.isArray(value)) {
    value.forEach((item) => {
      collectIds(item, prefix).forEach((id) => ids.add(id));
    });
  } else if (value && typeof value === 'object') {
    for (const [key, prop] of Object.entries(value)) {
      if (candidateKeys.includes(key) && typeof prop === 'string') {
        ids.add(`${key}: ${prop}`);
      }
      collectIds(prop, `${prefix}${key}.`).forEach((id) => ids.add(id));
    }
  }

  return ids;
}

async function tryEndpoint(url) {
  try {
    const response = await axios.get(url, { headers, timeout: 15000 });
    console.log(`\n[OK] ${url} -> ${response.status}`);
    const ids = collectIds(response.data);
    if (ids.size) {
      console.log('Possíveis IDs encontrados:');
      ids.forEach((item) => console.log(`  - ${item}`));
    } else {
      console.log('Resposta válida, mas não foi possível extrair IDs automaticamente.');
      if (typeof response.data === 'object') {
        console.log('Resposta JSON:');
        console.log(JSON.stringify(response.data, null, 2));
      } else {
        console.log(response.data);
      }
    }
  } catch (error) {
    if (error.response) {
      console.log(`\n[ERR] ${url} -> ${error.response.status}`);
      if (error.response.data && typeof error.response.data === 'object') {
        console.log(JSON.stringify(error.response.data, null, 2));
      } else {
        console.log(String(error.response.data || error.response.statusText));
      }
    } else {
      console.log(`\n[ERR] ${url} -> ${error.message}`);
    }
  }
}

(async function main() {
  console.log('Tentando descobrir IDs de restaurante usando o token atual...');
  console.log(`Base host: ${hostOrigin}`);

  for (const root of Array.from(new Set(hostPaths))) {
    for (const endpoint of endpoints) {
      const url = `${root}${endpoint}`;
      await tryEndpoint(url);
    }
  }

  if (RESTAURANT_CANDIDATE_IDS.length) {
    console.log('\nVerificando IDs candidatos no endpoint /employees:');
    for (const candidate of RESTAURANT_CANDIDATE_IDS) {
      await verifyCandidateId(candidate);
    }
  }

  console.log('\nTerminado.');
})();
