import express from 'express';
import path from 'path';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import crypto from 'crypto';
import type { ResultSetHeader } from 'mysql2/promise';
import { WebSocketServer, WebSocket } from 'ws';

// Load environment variables from .env
dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json());

// =====================================================================
// DATABASE CONFIGURATION & DUAL-MODE CONTROLLER
// =====================================================================

interface User {
  user_id: string;
  user_name: string;
  username: string;
  role: string;
  password?: string;
}

export function hashPassword(password: string): string {
  return crypto.createHash('sha256').update(password).digest('hex');
}

export function verifyPassword(passwordInput: string, storedHash: string): boolean {
  if (!storedHash) return false;
  const computedHash = hashPassword(passwordInput);
  return computedHash === storedHash || passwordInput === storedHash;
}

const MOCK_USERS: User[] = [
  {
    user_id: 'USR-001',
    user_name: 'Smart Lock Owner',
    username: 'owner',
    password: hashPassword('owner123'),
    role: 'Door Owner'
  }
];

let currentSessionUser: User | null = null;

interface IncidentLog {
  log_id: number;
  timestamp: string;
  received_counter: number;
  access_status: 'SUCCESS' | 'REPLAY_ATTACK';
}

interface ExecutedQuery {
  id: number;
  timestamp: string;
  sql: string;
  params: string;
}

interface MonitorState {
  state_id: string;
  gate_status: 'LOCKED' | 'UNLOCKED';
  last_accepted_counter: number;
  system_mode: 'STATIC' | 'ROLLING';
  updated_at?: string;
}

interface LiveTelemetryStream {
  received_counter: number;
  access_status: 'SUCCESS' | 'REPLAY_ATTACK';
  raw_buffer: string;
  aes_block: string;
  hmac_tag: string;
  timestamp?: string;
}

const DEFAULT_GATE_ID = 'GATE-01';
const DEFAULT_DEVICE_ID = 'TX-802';
const DEFAULT_USER_ID = 'USR-001';
const DEFAULT_USER_NAME = 'Smart Lock Owner';
const DEFAULT_USER_ROLE = 'Door Owner';
const DEFAULT_ROLLING_COUNTER = 1;
let system_mode: 'STATIC' | 'ROLLING' = 'ROLLING';
let gate_status: 'LOCKED' | 'UNLOCKED' = 'LOCKED';
let last_accepted_counter = DEFAULT_ROLLING_COUNTER;

let liveTelemetryStream: LiveTelemetryStream | null = null;
let lastTelemetryAt: number | null = null;
let lastSentTelemetryStatus: 'CONNECTED' | 'DISCONNECTED' | 'NO_DATA' = 'NO_DATA';

const TELEMETRY_STALE_MS = 5000;

let useRealMySQL = false;
let dbPool: mysql.Pool | null = null;

// Test and initialize MySQL connection pool (compatible with Laragon)
async function checkAndInitMySQL() {
  const host = process.env.DB_HOST || '127.0.0.1';
  const port = Number(process.env.DB_PORT || 3306);
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASSWORD || '';
  const database = process.env.DB_NAME || 'smart_gate';

  console.log(`[DATABASE] Attempting real MySQL connection to: ${user}@${host}:${port}/${database}...`);
  try {
    const tempPool = mysql.createPool({
      host,
      port,
      user,
      password,
      database,
      connectionLimit: 10,
      connectTimeout: 2000, // 2 seconds fast timeout to prevent freezing the preview environment
      waitForConnections: true,
      queueLimit: 0
    });

    // Test a basic query to ensure server is listening and database exists
    await tempPool.query('SELECT 1');
    dbPool = tempPool;
    useRealMySQL = true;
    console.log('[DATABASE] MySQL Connection Successful! Running in production-grade MySQL mode.');
    logQuery('-- SYSTEM STATUS: CONNECTED TO REAL MYSQL (LARAGON) --');
  } catch (error: any) {
    console.warn(`[DATABASE] MySQL Connection Refused: ${error.message}`);
    console.warn('[DATABASE] MySQL is unavailable. Start Laragon and verify the .env database settings.');
    useRealMySQL = false;
  }
}

// Log SQL statements to the real EXECUTED_QUERY table when the database is available.
function logQuery(sql: string, params: any = null) {
  if (!useRealMySQL || !dbPool) {
    return;
  }

  const formattedParams = params ? JSON.stringify(params) : 'None';
  void dbPool.query('INSERT INTO EXECUTED_QUERY (sql_query, params) VALUES (?, ?)', [sql, formattedParams])
    .catch(err => console.error('[DATABASE-LOG] Error inserting to EXECUTED_QUERY table:', err.message));
}

async function ensureBootstrapData() {
  if (!useRealMySQL || !dbPool) {
    return;
  }

  try {
    for (const u of MOCK_USERS) {
      const hashedPassword = u.password && u.password.length === 64 ? u.password : hashPassword(u.password || 'owner123');
      await dbPool.query(
        'INSERT INTO `USER` (`user_id`, `user_name`, `username`, `password`, `role`) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE `user_name` = VALUES(`user_name`), `password` = VALUES(`password`), `role` = VALUES(`role`)',
        [u.user_id, u.user_name, u.username, hashedPassword, u.role]
      );
    }

    await dbPool.query(
      'INSERT INTO `MONITOR_STATE` (`state_id`, `gate_status`, `last_accepted_counter`, `system_mode`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `gate_status` = VALUES(`gate_status`), `last_accepted_counter` = VALUES(`last_accepted_counter`), `system_mode` = VALUES(`system_mode`)',
      [DEFAULT_GATE_ID, gate_status, last_accepted_counter, system_mode]
    );
  } catch (err: any) {
    console.warn('[DATABASE] Bootstrap data warning:', err.message);
  }
}

async function authenticateUser(usernameInput: string, passwordInput: string): Promise<Omit<User, 'password'> | null> {
  if (useRealMySQL && dbPool) {
    try {
      const [rows] = await dbPool.query(
        'SELECT user_id, user_name, username, role, password FROM `USER` WHERE `username` = ? LIMIT 1',
        [usernameInput]
      );
      const row = (rows as any[])[0];
      if (row && row.password && verifyPassword(passwordInput, row.password)) {
        return {
          user_id: row.user_id,
          user_name: row.user_name,
          username: row.username,
          role: row.role
        };
      }
    } catch (err: any) {
      console.warn('[DATABASE] Error authenticating against MySQL:', err.message);
    }
  }

  // Fallback to mock users array
  const match = MOCK_USERS.find(
    u => u.username.toLowerCase() === usernameInput.toLowerCase() && u.password && verifyPassword(passwordInput, u.password)
  );
  if (match) {
    const { password, ...userWithoutPassword } = match;
    return userWithoutPassword;
  }
  return null;
}

async function loadLastTelemetryFromDB() {
  if (!useRealMySQL || !dbPool) {
    return;
  }

  try {
    const [rows] = await dbPool.query(
      'SELECT timestamp, received_counter, access_status, raw_buffer, aes_block, hmac_tag FROM LIVE_TELEMETRY ORDER BY telemetry_id DESC LIMIT 1'
    );
    const row = (rows as any[])[0];
    if (row) {
      const timestampStr = new Date(row.timestamp).toISOString().replace('T', ' ').substring(0, 19);
      liveTelemetryStream = {
        received_counter: Number(row.received_counter),
        access_status: row.access_status,
        raw_buffer: row.raw_buffer || '',
        aes_block: row.aes_block || '',
        hmac_tag: row.hmac_tag || '',
        timestamp: timestampStr
      };
      // Mark as stale so telemetry status = DISCONNECTED (not NO_DATA).
      // The frontend will still show the cached packet data from liveTelemetryStream.
      lastTelemetryAt = Date.now() - TELEMETRY_STALE_MS - 1;
      console.log('[DATABASE] Loaded last telemetry packet from LIVE_TELEMETRY table.');
    }
  } catch (error: any) {
    console.error('[DATABASE] Failed to load last telemetry from MySQL:', error.message);
  }
}


// =====================================================================
// WEBSOCKET SERVER & EVENT BROADCASTING
// =====================================================================

const wsClients = new Set<WebSocket>();

function setupWebSocket(server: any) {
  const wss = new WebSocketServer({ server });

  wss.on('connection', (ws) => {
    console.log(`[WEBSOCKET] Client connected. Total clients: ${wsClients.size + 1}`);
    wsClients.add(ws);

    ws.on('close', () => {
      wsClients.delete(ws);
      console.log(`[WEBSOCKET] Client disconnected. Total clients: ${wsClients.size}`);
    });

    ws.on('error', (error) => {
      console.error(`[WEBSOCKET] Client error: ${error.message}`);
      wsClients.delete(ws);
    });
  });

  // Periodically check if telemetry link status has changed (e.g. timed out to DISCONNECTED)
  setInterval(() => {
    const currentStatus = getTelemetryStatus();
    if (currentStatus !== lastSentTelemetryStatus) {
      lastSentTelemetryStatus = currentStatus;
      broadcast({
        type: 'TELEMETRY_STATUS_UPDATE',
        telemetry_status: currentStatus
      });
    }
  }, 1000);
}

function broadcast(data: any) {
  const message = JSON.stringify(data);
  for (const client of wsClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  }
}

async function getIncidentLogs(limit = 50): Promise<IncidentLog[]> {
  if (!useRealMySQL || !dbPool) {
    throw new Error('MySQL database is not connected');
  }

  const [rows] = await dbPool.query(
    'SELECT log_id, timestamp, received_counter, access_status FROM INCIDENT_LOG ORDER BY log_id DESC LIMIT ?',
    [limit]
  );

  return (rows as any[]).map((row) => ({
    log_id: Number(row.log_id),
    timestamp: new Date(row.timestamp).toISOString().replace('T', ' ').substring(0, 19),
    received_counter: Number(row.received_counter),
    access_status: row.access_status
  }));
}

async function getExecutedQueries(limit = 25): Promise<ExecutedQuery[]> {
  if (!useRealMySQL || !dbPool) {
    throw new Error('MySQL database is not connected');
  }

  const [rows] = await dbPool.query(
    'SELECT id, timestamp, sql_query AS `sql`, params FROM EXECUTED_QUERY ORDER BY id DESC LIMIT ?',
    [limit]
  );

  return (rows as any[]).map((row) => ({
    id: Number(row.id),
    timestamp: new Date(row.timestamp).toLocaleTimeString(),
    sql: row.sql,
    params: row.params
  }));
}

async function getMonitorState(): Promise<MonitorState> {
  if (!useRealMySQL || !dbPool) {
    throw new Error('MySQL database is not connected');
  }

  const [rows] = await dbPool.query(
    'SELECT state_id, gate_status, last_accepted_counter, system_mode, updated_at FROM MONITOR_STATE WHERE state_id = ? LIMIT 1',
    [DEFAULT_GATE_ID]
  );

  const row = (rows as any[])[0];
  if (!row) {
    return {
      state_id: DEFAULT_GATE_ID,
      gate_status,
      last_accepted_counter,
      system_mode,
    };
  }

  return {
    state_id: row.state_id,
    gate_status: row.gate_status,
    last_accepted_counter: Number(row.last_accepted_counter),
    system_mode: row.system_mode,
    updated_at: row.updated_at ? new Date(row.updated_at).toISOString().replace('T', ' ').substring(0, 19) : undefined
  };
}

async function setMonitorState(nextState: Partial<MonitorState>) {
  if (!useRealMySQL || !dbPool) {
    return;
  }

  const current = await getMonitorState();
  const merged = {
    gate_status: nextState.gate_status ?? current.gate_status,
    last_accepted_counter: nextState.last_accepted_counter ?? current.last_accepted_counter,
    system_mode: nextState.system_mode ?? current.system_mode,
  };

  await dbPool.query(
    'INSERT INTO `MONITOR_STATE` (`state_id`, `gate_status`, `last_accepted_counter`, `system_mode`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `gate_status` = VALUES(`gate_status`), `last_accepted_counter` = VALUES(`last_accepted_counter`), `system_mode` = VALUES(`system_mode`)',
    [DEFAULT_GATE_ID, merged.gate_status, merged.last_accepted_counter, merged.system_mode]
  );
}

// =====================================================================
// DATA ACCESS GETTERS (UNIFIED INTERFACE FOR DUAL-MODE)
// =====================================================================

function getTelemetryStatus() {
  if (!liveTelemetryStream || !lastTelemetryAt) {
    return 'NO_DATA' as const;
  }

  return Date.now() - lastTelemetryAt > TELEMETRY_STALE_MS
    ? ('DISCONNECTED' as const)
    : ('CONNECTED' as const);
}

function formatIncomingHex(value: string | undefined) {
  if (!value) {
    return '';
  }

  return value.startsWith('0x') ? value.toUpperCase() : '0x' + value.toUpperCase();
}

// Global timeout reference to manage consistent door auto-relocking without overlapping races
let relockTimeoutId: NodeJS.Timeout | null = null;

function triggerAutoRelock() {
  if (relockTimeoutId) {
    clearTimeout(relockTimeoutId);
  }
  relockTimeoutId = setTimeout(async () => {
    if (gate_status === 'UNLOCKED') {
      gate_status = 'LOCKED';
      console.log('[AUTO-RELOCK] Solenoid deadbolt secured successfully');
      try {
        await setMonitorState({ gate_status: 'LOCKED' });
        broadcast({ type: 'GATE_STATUS_UPDATE', gate_status: 'LOCKED' });
      } catch (e: any) {
        console.error('[AUTO-RELOCK] Failed to auto-relock in database:', e.message);
      }
    }
    relockTimeoutId = null;
  }, 5000);
}

// =====================================================================
// AUTHENTICATION & USER MANAGEMENT API ENDPOINTS
// =====================================================================

// POST /api/login
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ success: false, error: 'Username and password are required' });
  }

  const user = await authenticateUser(username, password);
  if (!user) {
    return res.status(401).json({ success: false, error: 'Invalid username or password' });
  }

  currentSessionUser = user;
  logQuery(`-- USER LOGGED IN: ${user.username} (${user.role}) --`);
  return res.json({ success: true, user });
});

// POST /api/logout
app.post('/api/logout', (req, res) => {
  if (currentSessionUser) {
    logQuery(`-- USER LOGGED OUT: ${currentSessionUser.username} --`);
  }
  currentSessionUser = null;
  return res.json({ success: true, message: 'Logged out successfully' });
});

// GET /api/me
app.get('/api/me', (req, res) => {
  return res.json({ success: true, user: currentSessionUser });
});

// GET /api/users
app.get('/api/users', async (req, res) => {
  if (useRealMySQL && dbPool) {
    try {
      const [rows] = await dbPool.query('SELECT user_id, user_name, username, role FROM `USER`');
      return res.json({ success: true, users: rows });
    } catch (err: any) {
      console.warn('[DATABASE] Failed to read users from MySQL:', err.message);
    }
  }
  const mockCleanUsers = MOCK_USERS.map(({ password, ...u }) => u);
  return res.json({ success: true, users: mockCleanUsers });
});

// =====================================================================
// REST API ENDPOINTS
// =====================================================================

// 1. GET /api/gate-status
app.get('/api/gate-status', async (req, res) => {
  if (!useRealMySQL || !dbPool) {
    return res.status(503).json({ error: 'MySQL database is not connected' });
  }

  const sql = `SELECT state_id, gate_status, last_accepted_counter, system_mode, updated_at FROM MONITOR_STATE WHERE state_id = '${DEFAULT_GATE_ID}' LIMIT 1;`;
  logQuery(sql);

  const monitorState = await getMonitorState();

  res.json({
    gate_id: DEFAULT_GATE_ID,
    last_accepted_counter: monitorState.last_accepted_counter,
    gate_status: monitorState.gate_status,
    last_packet: liveTelemetryStream,
    telemetry_status: getTelemetryStatus(),
    system_mode: monitorState.system_mode
  });
});

// POST /api/system-mode
app.post('/api/system-mode', (req, res) => {
  const { mode } = req.body;
  if (mode === 'STATIC' || mode === 'ROLLING') {
    system_mode = mode;
    logQuery(`-- SYSTEM PROTOCOL SWITCHED TO ${mode} --`);
    void setMonitorState({ system_mode: mode });
    broadcast({ type: 'SYSTEM_MODE_UPDATE', system_mode: mode });
    res.json({ system_mode });
  } else {
    res.status(400).json({ error: 'Invalid mode' });
  }
});

// 2. GET /api/logs
app.get('/api/logs', async (req, res) => {
  if (!useRealMySQL || !dbPool) {
    return res.status(503).json({ error: 'MySQL database is not connected' });
  }

  const sql = `SELECT log_id, timestamp, received_counter, access_status FROM INCIDENT_LOG ORDER BY log_id DESC;`;
  logQuery(sql);

  try {
    return res.json(await getIncidentLogs(50));
  } catch (e: any) {
    console.error('[DATABASE] Failed to read incident logs from MySQL:', e.message);
    return res.status(500).json({ error: 'Failed to read incident logs' });
  }
});

// GET /api/stream
app.get('/api/stream', async (req, res) => {
  try {
    const monitorState = await getMonitorState();
    res.json({
      liveTelemetryStream,
      last_accepted_counter: monitorState.last_accepted_counter,
      gate_status: monitorState.gate_status,
      system_mode: monitorState.system_mode,
      telemetry_status: getTelemetryStatus()
    });
  } catch (error: any) {
    console.error('[API] Failed to load stream state:', error.message);
    res.status(503).json({ error: 'Stream state is unavailable' });
  }
});

// 3. POST /api/logs (Receiver callback endpoint triggered by the ESP32 receiver / RF Interceptor)
app.post('/api/logs', (req, res) => {
  console.log('[API-POST-LOGS] Received body:', JSON.stringify(req.body, null, 2));
  if (!useRealMySQL || !dbPool) {
    return res.status(503).json({ error: 'MySQL database is not connected' });
  }

  const raw_counter = req.body.counter !== undefined ? req.body.counter : req.body.received_counter;
  const raw_verdict = req.body.verdict !== undefined ? req.body.verdict : req.body.access_status;
  const { raw_buffer, aes_block, hmac_tag, mode } = req.body;

  if (raw_counter === undefined || !raw_verdict) {
    return res.status(400).json({ error: 'Missing required payload parameters' });
  }

  // Send IMMEDIATE response to the ESP32 to prevent any read timeout or lag
  res.json({ message: 'Event received, processing in background' });

  // Execute database writes and websocket broadcasts asynchronously in the background
  void (async () => {
    try {
      const counterNum = Number(raw_counter);
      const access_status: 'SUCCESS' | 'REPLAY_ATTACK' = (raw_verdict === 'GRANTED' || raw_verdict === 'SUCCESS') ? 'SUCCESS' : 'REPLAY_ATTACK';

      // Automatically sync local system mode to hardware mode if reported
      if (mode) {
        const hardwareMode = mode.toUpperCase();
        if (hardwareMode === 'STATIC' || hardwareMode === 'ROLLING') {
          system_mode = hardwareMode;
        }
      }

      // Execute INSERT query into INCIDENT_LOG
      const sqlInsert = `INSERT INTO INCIDENT_LOG (received_counter, access_status) VALUES (?, ?);`;
      logQuery(sqlInsert, [counterNum, access_status]);

      const [result] = await dbPool!.query<ResultSetHeader>('INSERT INTO INCIDENT_LOG (received_counter, access_status) VALUES (?, ?)', [counterNum, access_status]);
      const newLogId = result.insertId;

      // INSERT into LIVE_TELEMETRY
      const formattedRaw = raw_buffer ? formatIncomingHex(raw_buffer) : null;
      const formattedAes = aes_block ? formatIncomingHex(aes_block) : null;
      const formattedHmac = hmac_tag ? formatIncomingHex(hmac_tag) : null;
      const sqlTelemetryInsert = `INSERT INTO LIVE_TELEMETRY (received_counter, access_status, raw_buffer, aes_block, hmac_tag, mode, reason, uptime_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?);`;
      logQuery(sqlTelemetryInsert, [counterNum, access_status, formattedRaw, formattedAes, formattedHmac, mode || null, req.body.reason || null, req.body.uptime_ms || null]);
      await dbPool!.query(
        'INSERT INTO LIVE_TELEMETRY (received_counter, access_status, raw_buffer, aes_block, hmac_tag, mode, reason, uptime_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [counterNum, access_status, formattedRaw, formattedAes, formattedHmac, mode || null, req.body.reason || null, req.body.uptime_ms || null]
      );

      const timestampStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
      const newLog: IncidentLog = {
        log_id: newLogId,
        timestamp: timestampStr,
        received_counter: counterNum,
        access_status: access_status
      };

      liveTelemetryStream = {
        received_counter: counterNum,
        access_status: access_status,
        raw_buffer: formatIncomingHex(raw_buffer),
        aes_block: formatIncomingHex(aes_block),
        hmac_tag: formatIncomingHex(hmac_tag),
        timestamp: timestampStr
      };
      lastTelemetryAt = Date.now();
      lastSentTelemetryStatus = 'CONNECTED';
      last_accepted_counter = counterNum;

      // If status is SUCCESS, update gate_status to UNLOCKED and last_accepted_counter
      if (access_status === 'SUCCESS') {
        gate_status = 'UNLOCKED';
        // Auto-relock after 5 seconds using unified timer manager
        triggerAutoRelock();
      } else {
        gate_status = 'LOCKED';
      }

      await setMonitorState({
        gate_status,
        last_accepted_counter,
        system_mode,
      });

      broadcast({
        type: 'NEW_LOG',
        log: newLog,
        gate_status,
        last_accepted_counter,
        system_mode,
        liveTelemetryStream,
        telemetry_status: 'CONNECTED'
      });
      console.log(`[API-POST-LOGS] Successfully processed event ID #${newLogId} in background.`);
    } catch (e: any) {
      console.error('[API-POST-LOGS] Error inserting telemetry/log in background:', e.message);
    }
  })();
});

// 4. POST /api/reset
app.post('/api/reset', async (req, res) => {
  system_mode = 'ROLLING';
  if (relockTimeoutId) {
    clearTimeout(relockTimeoutId);
    relockTimeoutId = null;
  }

  if (!useRealMySQL || !dbPool) {
    return res.status(503).json({ error: 'MySQL database is not connected' });
  }

  try {
    await dbPool.query('TRUNCATE TABLE INCIDENT_LOG');
    await dbPool.query('TRUNCATE TABLE EXECUTED_QUERY');
    await dbPool.query('TRUNCATE TABLE LIVE_TELEMETRY');
    gate_status = 'LOCKED';
    last_accepted_counter = DEFAULT_ROLLING_COUNTER;
    liveTelemetryStream = null;
    lastTelemetryAt = null;
    lastSentTelemetryStatus = 'NO_DATA';
    await setMonitorState({ gate_status, last_accepted_counter, system_mode });
    console.log('[DATABASE] MySQL data reset successfully.');
    broadcast({ type: 'RESET' });
  } catch (e: any) {
    console.error('[DATABASE] Failed to reset real MySQL database:', e.message);
    return res.status(500).json({ error: 'Failed to reset database' });
  }

  res.json({ message: 'Environment restored' });
});

// 5. GET /api/queries
app.get('/api/queries', async (req, res) => {
  if (!useRealMySQL || !dbPool) {
    return res.status(503).json({ error: 'MySQL database is not connected' });
  }

  try {
    return res.json(await getExecutedQueries(25));
  } catch (e: any) {
    console.error('[DATABASE] Failed to load executed queries from MySQL:', e.message);
    return res.status(500).json({ error: 'Failed to load executed queries' });
  }
});

// 6. POST /api/force-lock
app.post('/api/force-lock', async (req, res) => {
  if (!useRealMySQL || !dbPool) {
    return res.status(503).json({ error: 'MySQL database is not connected' });
  }

  const sqlLock = `UPDATE SMART_GATE_RECEIVER SET gate_status = 'LOCKED' WHERE gate_id = '${DEFAULT_GATE_ID}';`;
  logQuery(sqlLock);
  gate_status = 'LOCKED';
  await setMonitorState({ gate_status });
  if (relockTimeoutId) {
    clearTimeout(relockTimeoutId);
    relockTimeoutId = null;
  }
  broadcast({ type: 'GATE_STATUS_UPDATE', gate_status: 'LOCKED' });
  res.json({ message: 'Gate manually locked', gate_status: 'LOCKED' });
});

// Serve static HTML/JS from the root folder or Vite Dev Server
async function setupFrontend() {
  // Execute connection attempt to Real MySQL
  await checkAndInitMySQL();
  await ensureBootstrapData();
  await loadLastTelemetryFromDB();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Bind to port 3000 and 0.0.0.0 as required by the reverse proxy infrastructure
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Passive Smart Lock Gateway Dashboard server listening on port ${PORT}`);
    logQuery('-- PASSIVE MONITORING GATEWAY SYSTEM ONLINE --');
    logQuery('-- STANDBY: REAL-TIME WEBSOCKET STREAM ENFORCEABLE --');
  });

  setupWebSocket(server);
}

setupFrontend();
