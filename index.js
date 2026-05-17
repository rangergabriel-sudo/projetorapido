require('dotenv').config();
const fs = require('fs');
const path = require('path');
const axios = require('axios');

const DEFAULT_BASE_URL = 'https://ws-api.toasttab.com/labor/v1';
const BASE_URL = process.env.BASE_URL || DEFAULT_BASE_URL;
const STORE_FILES = (process.env.STORE_FILES || '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const ACCESS_TOKEN = process.env.ACCESS_TOKEN;
const SINGLE_RESTAURANT_EXTERNAL_ID = process.env.RESTAURANT_EXTERNAL_ID?.trim();
const RESTAURANT_EXTERNAL_IDS = (process.env.RESTAURANT_EXTERNAL_IDS || '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

if (BASE_URL === DEFAULT_BASE_URL) {
  console.warn('Atenção: o BASE_URL está usando o host de exemplo. Atualize o .env para a URL correta da API Toast.');
}

function parseArgs() {
  const args = process.argv.slice(2);
  const parsed = {
    startDate: null,
    endDate: null,
  };

  args.forEach((arg, index) => {
    if (arg === '--start' || arg === '-s') {
      parsed.startDate = args[index + 1];
    }
    if (arg === '--end' || arg === '-e') {
      parsed.endDate = args[index + 1];
    }
  });

  return parsed;
}

function formatDate(date) {
  return date.toISOString().replace(/\.\d{3}Z$/, '.000-0000');
}

function isoDateTime(dayString) {
  if (!dayString) return null;

  const normalized = dayString.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return `${normalized}T00:00:00.000-0000`;
  }

  const parsedDate = new Date(normalized);
  if (!Number.isNaN(parsedDate.getTime())) {
    const yyyy = parsedDate.getUTCFullYear();
    const mm = String(parsedDate.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(parsedDate.getUTCDate()).padStart(2, '0');
    const hh = String(parsedDate.getUTCHours()).padStart(2, '0');
    const mi = String(parsedDate.getUTCMinutes()).padStart(2, '0');
    const ss = String(parsedDate.getUTCSeconds()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}.000-0000`;
  }

  return normalized.replace(/Z$/, '-0000').replace(/\.\d{1,3}[+-]\d{4}$/, '.000-0000');
}

function readJsonFile(filePath) {
  const resolved = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(resolved)) {
    console.error(`Erro: arquivo de credencial não encontrado: ${resolved}`);
    process.exit(1);
  }

  try {
    return JSON.parse(fs.readFileSync(resolved, 'utf8'));
  } catch (error) {
    console.error(`Erro ao ler ${resolved}:`, error.message);
    process.exit(1);
  }
}

function getRestaurantId(storeConfig) {
  return (
    storeConfig.restaurantId ||
    storeConfig.restaurantExternalId ||
    storeConfig.externalId ||
    storeConfig.locationId
  );
}

function buildStoreConfigs() {
  if (STORE_FILES.length) {
    return STORE_FILES.map((file) => {
      const config = readJsonFile(file);
      const restaurantId = getRestaurantId(config);

      if (!restaurantId) {
        console.error(`Erro: o arquivo ${file} deve conter restaurantId, restaurantExternalId, externalId ou locationId.`);
        process.exit(1);
      }

      if (!config.accessToken) {
        console.error(`Erro: o arquivo ${file} não contém accessToken. Execute: node auth.js --file ${file}`);
        process.exit(1);
      }

      return {
        label: config.name || path.basename(file, path.extname(file)),
        restaurantId,
        accessToken: config.accessToken,
        baseUrl: config.baseUrl || BASE_URL,
      };
    });
  }

  const restaurants = RESTAURANT_EXTERNAL_IDS.length
    ? RESTAURANT_EXTERNAL_IDS
    : SINGLE_RESTAURANT_EXTERNAL_ID
    ? [SINGLE_RESTAURANT_EXTERNAL_ID]
    : [];

  if (!restaurants.length) {
    console.error('Erro: defina STORE_FILES no .env ou RESTAURANT_EXTERNAL_ID / RESTAURANT_EXTERNAL_IDS.');
    process.exit(1);
  }

  if (!ACCESS_TOKEN) {
    console.error('Erro: defina ACCESS_TOKEN no .env quando usar RESTAURANT_EXTERNAL_ID(S).');
    process.exit(1);
  }

  return restaurants.map((restaurantId) => ({
    label: restaurantId,
    restaurantId,
    accessToken: ACCESS_TOKEN,
    baseUrl: BASE_URL,
  }));
}

function createAxiosInstance(storeConfig) {
  return axios.create({
    baseURL: storeConfig.baseUrl,
    headers: {
      'Content-Type': 'application/json',
      'Toast-Restaurant-External-ID': storeConfig.restaurantId,
      Authorization: `Bearer ${storeConfig.accessToken}`,
    },
    timeout: 15000,
  });
}

async function fetchTimeEntries(axiosInstance, startDate, endDate) {
  const params = {
    startDate,
    endDate,
    includeMissedBreaks: true,
    includeArchived: false,
  };

  const response = await axiosInstance.get('/timeEntries', { params });
  return response.data;
}

async function fetchEmployees(axiosInstance) {
  const response = await axiosInstance.get('/employees');
  return response.data;
}

function normalizeEmployeeName(employee) {
  if (!employee) return 'Desconhecido';
  const parts = [employee.firstName, employee.chosenName, employee.lastName].filter(Boolean);
  return parts.length ? parts.join(' ') : employee.externalId || employee.guid || 'Desconhecido';
}

function toHours(value) {
  if (value === null || value === undefined) return 0;
  return Number(value) || 0;
}

function fixDateString(dateValue) {
  if (!dateValue) return null;
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function buildReport(timeEntries, employeesByGuid) {
  const report = {};

  timeEntries.forEach((entry) => {
    if (!entry.employeeReference) return;
    const employeeGuid = entry.employeeReference.guid || entry.employeeReference.externalId || 'UNKNOWN';
    const employee =
      employeesByGuid.get(employeeGuid) ||
      ({
        guid: employeeGuid,
        externalId: entry.employeeReference.externalId,
        firstName: null,
        chosenName: null,
        lastName: null,
      });

    const dateKey = entry.businessDate || fixDateString(entry.inDate) || 'unknown-date';
    if (!report[employeeGuid]) report[employeeGuid] = {};
    if (!report[employeeGuid][dateKey]) {
      report[employeeGuid][dateKey] = {
        date: dateKey,
        employee,
        entries: [],
        totalRegularHours: 0,
        totalOvertimeHours: 0,
        totalBreaks: 0,
      };
    }

    const target = report[employeeGuid][dateKey];
    target.entries.push(entry);
    target.totalRegularHours += toHours(entry.regularHours);
    target.totalOvertimeHours += toHours(entry.overtimeHours);
    if (Array.isArray(entry.breaks)) {
      target.totalBreaks += entry.breaks.length;
    }
  });

  return report;
}

function printReport(report) {
  const employees = Object.values(report);
  if (!employees.length) {
    console.log('Nenhum registro de ponto encontrado no período informado.');
    return;
  }

  console.log('\n=== Relatório de horário trabalhado por funcionário ===\n');

  for (const [employeeGuid, days] of Object.entries(report)) {
    const firstDay = Object.values(days)[0];
    const employeeName = normalizeEmployeeName(firstDay.employee);
    console.log(`Funcionário: ${employeeName} (${employeeGuid})`);

    const sortedDates = Object.keys(days).sort();
    sortedDates.forEach((dateKey) => {
      const row = days[dateKey];
      const workedHours = row.totalRegularHours + row.totalOvertimeHours;
      console.log(`  Data: ${dateKey}`);
      console.log(`    Horas regulares: ${row.totalRegularHours.toFixed(2)}`);
      console.log(`    Horas extras: ${row.totalOvertimeHours.toFixed(2)}`);
      console.log(`    Total trabalhado: ${workedHours.toFixed(2)}`);
      console.log(`    Número de registros de ponto: ${row.entries.length}`);
      console.log(`    Quebras registradas: ${row.totalBreaks}`);
    });

    console.log('');
  }
}

(async () => {
  try {
    const args = parseArgs();
    const today = new Date();
    const defaultEnd = new Date(today);
    defaultEnd.setUTCDate(defaultEnd.getUTCDate() + 1);
    const defaultStart = new Date(today);
    defaultStart.setUTCDate(defaultStart.getUTCDate() - 6);

    const startDate = args.startDate ? isoDateTime(args.startDate) : formatDate(defaultStart);
    const endDate = args.endDate ? isoDateTime(args.endDate) : formatDate(defaultEnd);

    console.log(`Consumindo /timeEntries de ${startDate} até ${endDate}`);

    const storeConfigs = buildStoreConfigs();

    for (const store of storeConfigs) {
      console.log(`\n=== Loja: ${store.label} (${store.restaurantId}) ===`);
      const axiosInstance = createAxiosInstance(store);

      const [employees, timeEntries] = await Promise.all([
        fetchEmployees(axiosInstance),
        fetchTimeEntries(axiosInstance, startDate, endDate),
      ]);

      const employeesByGuid = new Map();
      if (Array.isArray(employees)) {
        employees.forEach((employee) => {
          if (employee.guid) employeesByGuid.set(employee.guid, employee);
          if (employee.externalId && !employeesByGuid.has(employee.externalId)) {
            employeesByGuid.set(employee.externalId, employee);
          }
        });
      }

      const report = buildReport(timeEntries, employeesByGuid);
      printReport(report);
    }
  } catch (error) {
    if (error.response) {
      console.error('Erro da API:', error.response.status, error.response.data || error.response.statusText);
    } else {
      console.error('Erro:', error.message);
    }
    process.exit(1);
  }
})();

function parseArgs() {
  const args = process.argv.slice(2);
  const parsed = {
    startDate: null,
    endDate: null,
  };

  args.forEach((arg, index) => {
    if (arg === '--start' || arg === '-s') {
      parsed.startDate = args[index + 1];
    }
    if (arg === '--end' || arg === '-e') {
      parsed.endDate = args[index + 1];
    }
  });

  return parsed;
}

function formatDate(date) {
  return date.toISOString().replace(/\.\d{3}Z$/, '.000-0000');
}

function isoDateTime(dayString) {
  if (!dayString) return null;

  const normalized = dayString.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return `${normalized}T00:00:00.000-0000`;
  }

  const parsedDate = new Date(normalized);
  if (!Number.isNaN(parsedDate.getTime())) {
    const yyyy = parsedDate.getUTCFullYear();
    const mm = String(parsedDate.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(parsedDate.getUTCDate()).padStart(2, '0');
    const hh = String(parsedDate.getUTCHours()).padStart(2, '0');
    const mi = String(parsedDate.getUTCMinutes()).padStart(2, '0');
    const ss = String(parsedDate.getUTCSeconds()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}.000-0000`;
  }

  return normalized.replace(/Z$/, '-0000').replace(/\.\d{1,3}[+-]\d{4}$/, '.000-0000');
}

async function fetchTimeEntries(axiosInstance, startDate, endDate) {
  const params = {
    startDate,
    endDate,
    includeMissedBreaks: true,
    includeArchived: false,
  };

  const response = await axiosInstance.get('/timeEntries', { params });
  return response.data;
}

async function fetchEmployees(axiosInstance) {
  const response = await axiosInstance.get('/employees');
  return response.data;
}

function normalizeEmployeeName(employee) {
  if (!employee) return 'Desconhecido';
  const parts = [employee.firstName, employee.chosenName, employee.lastName].filter(Boolean);
  return parts.length ? parts.join(' ') : employee.externalId || employee.guid || 'Desconhecido';
}

function toHours(value) {
  if (value === null || value === undefined) return 0;
  return Number(value) || 0;
}

function fixDateString(dateValue) {
  if (!dateValue) return null;
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function buildReport(timeEntries, employeesByGuid) {
  const report = {};

  timeEntries.forEach((entry) => {
    if (!entry.employeeReference) return;
    const employeeGuid = entry.employeeReference.guid || entry.employeeReference.externalId || 'UNKNOWN';
    const employee = employeesByGuid.get(employeeGuid) || {
      guid: employeeGuid,
      externalId: entry.employeeReference.externalId,
      firstName: null,
      chosenName: null,
      lastName: null,
    };

    const dateKey = entry.businessDate || fixDateString(entry.inDate) || 'unknown-date';
    if (!report[employeeGuid]) report[employeeGuid] = {};
    if (!report[employeeGuid][dateKey]) {
      report[employeeGuid][dateKey] = {
        date: dateKey,
        employee,
        entries: [],
        totalRegularHours: 0,
        totalOvertimeHours: 0,
        totalBreaks: 0,
      };
    }

    const target = report[employeeGuid][dateKey];
    target.entries.push(entry);
    target.totalRegularHours += toHours(entry.regularHours);
    target.totalOvertimeHours += toHours(entry.overtimeHours);
    if (Array.isArray(entry.breaks)) {
      target.totalBreaks += entry.breaks.length;
    }
  });

  return report;
}

function printReport(report) {
  const employees = Object.values(report);
  if (!employees.length) {
    console.log('Nenhum registro de ponto encontrado no período informado.');
    return;
  }

  console.log('\n=== Relatório de horário trabalhado por funcionário ===\n');

  for (const [employeeGuid, days] of Object.entries(report)) {
    const firstDay = Object.values(days)[0];
    const employeeName = normalizeEmployeeName(firstDay.employee);
    console.log(`Funcionário: ${employeeName} (${employeeGuid})`);

    const sortedDates = Object.keys(days).sort();
    sortedDates.forEach((dateKey) => {
      const row = days[dateKey];
      const workedHours = row.totalRegularHours + row.totalOvertimeHours;
      console.log(`  Data: ${dateKey}`);
      console.log(`    Horas regulares: ${row.totalRegularHours.toFixed(2)}`);
      console.log(`    Horas extras: ${row.totalOvertimeHours.toFixed(2)}`);
      console.log(`    Total trabalhado: ${workedHours.toFixed(2)}`);
      console.log(`    Número de registros de ponto: ${row.entries.length}`);
      console.log(`    Quebras registradas: ${row.totalBreaks}`);
    });

    console.log('');
  }
}

(async () => {
  try {
    const args = parseArgs();
    const today = new Date();
    const defaultEnd = new Date(today);
    defaultEnd.setUTCDate(defaultEnd.getUTCDate() + 1);
    const defaultStart = new Date(today);
    defaultStart.setUTCDate(defaultStart.getUTCDate() - 6);

    const startDate = args.startDate ? isoDateTime(args.startDate) : formatDate(defaultStart);
    const endDate = args.endDate ? isoDateTime(args.endDate) : formatDate(defaultEnd);

    console.log(`Consumindo /timeEntries de ${startDate} até ${endDate}`);

    for (const restaurantId of restaurants) {
      console.log(`\n=== Restaurante: ${restaurantId} ===`);
      const axiosInstance = createAxiosInstance(restaurantId);

      const [employees, timeEntries] = await Promise.all([
        fetchEmployees(axiosInstance),
        fetchTimeEntries(axiosInstance, startDate, endDate),
      ]);

      const employeesByGuid = new Map();
      if (Array.isArray(employees)) {
        employees.forEach((employee) => {
          if (employee.guid) employeesByGuid.set(employee.guid, employee);
          if (employee.externalId && !employeesByGuid.has(employee.externalId)) {
            employeesByGuid.set(employee.externalId, employee);
          }
        });
      }

      const report = buildReport(timeEntries, employeesByGuid);
      printReport(report);
    }
  } catch (error) {
    if (error.response) {
      console.error('Erro da API:', error.response.status, error.response.data || error.response.statusText);
    } else {
      console.error('Erro:', error.message);
    }
    process.exit(1);
  }
})();
