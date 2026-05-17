//leia o arquivo maitland.json e tente extrair o host, clientId e clientSecret para usar na autenticação
const fs = require('fs');
const path = require('path');
const axios = require('axios');

const CONFIG_FILE = 'maitland.json';
const DEFAULT_AUTH_URL = 'https://ws-api.toasttab.com/authentication/v1/authentication/login';
const DEFAULT_BASE_URL = 'https://ws-api.toasttab.com/labor/v1';

function readConfig() {
  const configPath = path.resolve(process.cwd(), CONFIG_FILE);
  if (!fs.existsSync(configPath)) {
    console.error(`Erro: arquivo ${CONFIG_FILE} não encontrado`);
    process.exit(1);
  }

  try {
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (error) {
    console.error(`Erro ao ler ${CONFIG_FILE}:`, error.message);
    process.exit(1);
  }
}

function writeConfig(config) {
  const configPath = path.resolve(process.cwd(), CONFIG_FILE);
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', 'utf8');
  console.log(`✓ Token salvo em ${CONFIG_FILE}`);
}

async function requestToken(config) {
  const authUrl = config.authUrl || DEFAULT_AUTH_URL;
  const clientId = config.clientId;
  const clientSecret = config.clientSecret;
  const userAccessType = config.userAccessType;

  if (!clientId || !clientSecret || !userAccessType) {
    console.error('Erro: clientId, clientSecret e userAccessType são obrigatórios no arquivo de configuração');
    process.exit(1);
  }

  try {
    console.log(`Autenticando em ${authUrl}...`);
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

    console.log('✓ Token obtido com sucesso');
    return token;
  } catch (error) {
    if (error.response) {
      console.error('Erro na autenticação:', error.response.status);
      console.error(JSON.stringify(error.response.data, null, 2));
    } else {
      console.error('Erro:', error.message);
    }
    process.exit(1);
  }
}

function createAxiosInstance(config, token) {
  const baseUrl = config.baseUrl || DEFAULT_BASE_URL;
  const restaurantId = config.restaurantId || config.restaurantExternalId;

  if (!restaurantId) {
    console.error('Erro: restaurantId ou restaurantExternalId é obrigatório no arquivo de configuração');
    process.exit(1);
  }

  return axios.create({
    baseURL: baseUrl,
    headers: {
      'Content-Type': 'application/json',
      'Toast-Restaurant-External-ID': restaurantId,
      Authorization: `Bearer ${token}`,
    },
    timeout: 15000,
  });
}

function formatDate(date) {
  return date.toISOString().replace(/\.\d{3}Z$/, '.000-0000');
}

function fixDateString(dateValue) {
  if (!dateValue) return null;
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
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

async function fetchEmployees(axiosInstance) {
  try {
    console.log('Buscando funcionários...');
    const response = await axiosInstance.get('/employees');
    return response.data;
  } catch (error) {
    console.error('Erro ao buscar funcionários:', error.message);
    throw error;
  }
}

async function fetchTimeEntries(axiosInstance, startDate, endDate) {
  try {
    console.log(`Buscando registros de ponto de ${startDate} até ${endDate}...`);
    const params = {
      startDate,
      endDate,
      includeMissedBreaks: true,
      includeArchived: false,
    };

    const response = await axiosInstance.get('/timeEntries', { params });
    return response.data;
  } catch (error) {
    console.error('Erro ao buscar registros de ponto:', error.message);
    throw error;
  }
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
    // Ler configuração
    const config = readConfig();
    console.log(`\n=== Loja: ${config.name || 'Maitland'} ===\n`);

    // Fazer login
    const token = await requestToken(config);

    // Salvar token na configuração
    config.accessToken = token;
    writeConfig(config);

    // Criar instância do axios com token
    const axiosInstance = createAxiosInstance(config, token);

    // Definir período (últimos 7 dias)
    const today = new Date();
    const defaultEnd = new Date(today);
    defaultEnd.setUTCDate(defaultEnd.getUTCDate() + 1);
    const defaultStart = new Date(today);
    defaultStart.setUTCDate(defaultStart.getUTCDate() - 6);

    const startDate = formatDate(defaultStart);
    const endDate = formatDate(defaultEnd);

    // Buscar dados
    const [employees, timeEntries] = await Promise.all([
      fetchEmployees(axiosInstance),
      fetchTimeEntries(axiosInstance, startDate, endDate),
    ]);

    // Mapear funcionários
    const employeesByGuid = new Map();
    if (Array.isArray(employees)) {
      employees.forEach((employee) => {
        if (employee.guid) employeesByGuid.set(employee.guid, employee);
        if (employee.externalId && !employeesByGuid.has(employee.externalId)) {
          employeesByGuid.set(employee.externalId, employee);
        }
      });
    }

    // Gerar e exibir relatório
    const report = buildReport(timeEntries, employeesByGuid);
    printReport(report);
  } catch (error) {
    if (error.response) {
      console.error('Erro da API:', error.response.status, error.response.data || error.response.statusText);
    } else {
      console.error('Erro:', error.message);
    }
    process.exit(1);
  }
})();



