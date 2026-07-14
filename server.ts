import express from 'express';
import path from 'path';
import crypto from 'crypto';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import type { ResultSetHeader } from 'mysql2/promise';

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
  role: string;
}

interface RemoteTransmitter {
  device_id: string;
  rolling_counter: number;
  aes_secret_key: string;
}

interface SmartGateReceiver {
  gate_id: string;
  last_accepted_counter: number;
  hmac_secret_key: string;
  gate_status: 'LOCKED' | 'UNLOCKED';
}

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
const DEFAULT_USER_NAME = 'Admin Operator';
const DEFAULT_USER_ROLE = 'Admin';
const DEFAULT_ROLLING_COUNTER = 104;
const DEFAULT_AES_SECRET_KEY = '3a4f89b2c1d0e5f6a7b8c9d0e1f2a3b4';
const DEFAULT_HMAC_SECRET_KEY = '9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c';

let transmitterCache: RemoteTransmitter | null = null;
let receiverCache: SmartGateReceiver | null = null;

let system_mode: 'STATIC' | 'ROLLING' = 'ROLLING';

let liveTelemetryStream: LiveTelemetryStream | null = null;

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

  await dbPool.query(
    'INSERT INTO `USER` (`user_id`, `user_name`, `role`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `user_name` = VALUES(`user_name`), `role` = VALUES(`role`)',
    [DEFAULT_USER_ID, DEFAULT_USER_NAME, DEFAULT_USER_ROLE]
  );

  await dbPool.query(
    'INSERT INTO `REMOTE_TRANSMITTER` (`device_id`, `rolling_counter`, `aes_secret_key`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `rolling_counter` = VALUES(`rolling_counter`), `aes_secret_key` = VALUES(`aes_secret_key`)',
    [DEFAULT_DEVICE_ID, DEFAULT_ROLLING_COUNTER, DEFAULT_AES_SECRET_KEY]
  );

  await dbPool.query(
    'INSERT INTO `SMART_GATE_RECEIVER` (`gate_id`, `last_accepted_counter`, `hmac_secret_key`, `gate_status`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `last_accepted_counter` = VALUES(`last_accepted_counter`), `hmac_secret_key` = VALUES(`hmac_secret_key`), `gate_status` = VALUES(`gate_status`)',
    [DEFAULT_GATE_ID, DEFAULT_ROLLING_COUNTER, DEFAULT_HMAC_SECRET_KEY, 'LOCKED']
  );

  transmitterCache = {
    device_id: DEFAULT_DEVICE_ID,
    rolling_counter: DEFAULT_ROLLING_COUNTER,
    aes_secret_key: DEFAULT_AES_SECRET_KEY
  };

  receiverCache = {
    gate_id: DEFAULT_GATE_ID,
    last_accepted_counter: DEFAULT_ROLLING_COUNTER,
    hmac_secret_key: DEFAULT_HMAC_SECRET_KEY,
    gate_status: 'LOCKED'
  };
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

// =====================================================================
// DATA ACCESS GETTERS (UNIFIED INTERFACE FOR DUAL-MODE)
// =====================================================================

async function getTransmitterConfig(): Promise<RemoteTransmitter> {
  if (useRealMySQL && dbPool) {
    try {
      const [rows]: any = await dbPool.query('SELECT device_id, rolling_counter, aes_secret_key FROM REMOTE_TRANSMITTER LIMIT 1');
      if (rows && rows.length > 0) {
        transmitterCache = {
          device_id: rows[0].device_id,
          rolling_counter: Number(rows[0].rolling_counter),
          aes_secret_key: rows[0].aes_secret_key
        };
        return transmitterCache;
      }
      return {
        device_id: DEFAULT_DEVICE_ID,
        rolling_counter: DEFAULT_ROLLING_COUNTER,
        aes_secret_key: DEFAULT_AES_SECRET_KEY
      };
    } catch (e) {
      console.error('Failed to fetch transmitter from MySQL', e);
    }
  }

  if (transmitterCache) {
    return transmitterCache;
  }

  return {
    device_id: DEFAULT_DEVICE_ID,
    rolling_counter: DEFAULT_ROLLING_COUNTER,
    aes_secret_key: DEFAULT_AES_SECRET_KEY
  };
}

async function getReceiverConfig(): Promise<SmartGateReceiver> {
  if (useRealMySQL && dbPool) {
    try {
      const [rows]: any = await dbPool.query('SELECT gate_id, last_accepted_counter, hmac_secret_key, gate_status FROM SMART_GATE_RECEIVER LIMIT 1');
      if (rows && rows.length > 0) {
        receiverCache = {
          gate_id: rows[0].gate_id,
          last_accepted_counter: Number(rows[0].last_accepted_counter),
          hmac_secret_key: rows[0].hmac_secret_key,
          gate_status: rows[0].gate_status
        };
        return receiverCache;
      }
      return {
        gate_id: DEFAULT_GATE_ID,
        last_accepted_counter: DEFAULT_ROLLING_COUNTER,
        hmac_secret_key: DEFAULT_HMAC_SECRET_KEY,
        gate_status: 'LOCKED'
      };
    } catch (e) {
      console.error('Failed to fetch receiver from MySQL', e);
    }
  }

  if (receiverCache) {
    return receiverCache;
  }

  return {
    gate_id: DEFAULT_GATE_ID,
    last_accepted_counter: DEFAULT_ROLLING_COUNTER,
    hmac_secret_key: DEFAULT_HMAC_SECRET_KEY,
    gate_status: 'LOCKED'
  };
}

// Generate valid cryptographic payload matching RTL-SDR capturing specifications (Step 10: AES-128-CTR + truncated HMAC-SHA256)
async function computeCryptographicPacket(counter: number, accessStatus: 'SUCCESS' | 'REPLAY_ATTACK'): Promise<LiveTelemetryStream> {
  const timestampStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
  
  try {
    const tx = await getTransmitterConfig();
    const rx = await getReceiverConfig();

    // 1. Prepare dataBlock (8 bytes)
    const dataBlock = Buffer.alloc(8);
    dataBlock.writeUInt32BE(counter, 0);
    dataBlock[4] = 0x01; // CMD_OPEN
    dataBlock[5] = 0x5A; // MAGIC_0
    dataBlock[6] = 0xC3; // MAGIC_1
    dataBlock[7] = 0x7E; // MAGIC_2

    // 2. Prepare Nonce/IV (16 bytes)
    const nonce = Buffer.alloc(16);
    nonce.writeUInt32BE(counter, 0);

    // 3. Encrypt dataBlock using AES-128-CTR with aesKey and nonce
    const aesKey = Buffer.from(tx.aes_secret_key, 'hex');
    const cipher = crypto.createCipheriv('aes-128-ctr', aesKey, nonce);
    const ciphertext = Buffer.concat([cipher.update(dataBlock), cipher.final()]);

    // 4. Calculate HMAC-SHA256 of hmacInput (12 bytes)
    const hmacInput = Buffer.alloc(12);
    hmacInput.writeUInt32BE(counter, 0);
    ciphertext.copy(hmacInput, 4);

    const hmacKey = Buffer.from(rx.hmac_secret_key, 'hex');
    const hmac = crypto.createHmac('sha256', hmacKey);
    hmac.update(hmacInput);
    const fullHmac = hmac.digest();
    
    // Truncate HMAC to 16 bytes (first 16 bytes)
    const truncatedHmac = fullHmac.subarray(0, 16);

    // 5. Final Packet is 28 bytes: Counter (4 bytes) + Ciphertext (8 bytes) + Truncated HMAC (16 bytes)
    const plainCounter = Buffer.alloc(4);
    plainCounter.writeUInt32BE(counter, 0);

    const rawBufferBuf = Buffer.concat([plainCounter, ciphertext, truncatedHmac]);

    return {
      raw_buffer: '0x' + rawBufferBuf.toString('hex').toUpperCase(),
      aes_block: '0x' + ciphertext.toString('hex').toUpperCase(),
      hmac_tag: '0x' + truncatedHmac.toString('hex').toUpperCase(),
      received_counter: counter,
      access_status: accessStatus,
      timestamp: timestampStr
    };
  } catch (err) {
    console.error('Cryptographic calculation failed:', err);
    // Fallback if anything goes wrong
    return {
      raw_buffer: '0x' + '00'.repeat(28),
      aes_block: '0x' + '00'.repeat(8),
      hmac_tag: '0x' + '00'.repeat(16),
      received_counter: counter,
      access_status: accessStatus,
      timestamp: timestampStr
    };
  }
}

// Initialize the default telemetry payload state
async function initializeTelemetry() {
  try {
    const rx = await getReceiverConfig();
    liveTelemetryStream = await computeCryptographicPacket(rx.last_accepted_counter, 'SUCCESS');
  } catch (error) {
    console.error('Failed to initialize telemetry state:', error);
    liveTelemetryStream = null;
  }
}

// Global timeout reference to manage consistent door auto-relocking without overlapping races
let relockTimeoutId: NodeJS.Timeout | null = null;

function triggerAutoRelock() {
  if (relockTimeoutId) {
    clearTimeout(relockTimeoutId);
  }
  relockTimeoutId = setTimeout(async () => {
    const rx = await getReceiverConfig();
    if (rx.gate_status === 'UNLOCKED') {
      const sqlLock = `UPDATE SMART_GATE_RECEIVER SET gate_status = 'LOCKED' WHERE gate_id = '${DEFAULT_GATE_ID}'; -- AUTO RELOCK`;
      logQuery(sqlLock);
      
      if (useRealMySQL && dbPool) {
        try {
          await dbPool.query('UPDATE SMART_GATE_RECEIVER SET gate_status = "LOCKED" WHERE gate_id = ?', [DEFAULT_GATE_ID]);
        } catch (e: any) {
          console.error('[DATABASE] Auto relock query failed in MySQL:', e.message);
        }
      }
      
      receiverCache = {
        ...rx,
        gate_status: 'LOCKED'
      };
      console.log('[AUTO-RELOCK] Solenoid deadbolt secured successfully');
    }
    relockTimeoutId = null;
  }, 5000);
}

// =====================================================================
// REST API ENDPOINTS
// =====================================================================

// 1. GET /api/gate-status
app.get('/api/gate-status', async (req, res) => {
  if (!useRealMySQL || !dbPool) {
    return res.status(503).json({ error: 'MySQL database is not connected' });
  }

  const sql = `SELECT gate_id, last_accepted_counter, hmac_secret_key, gate_status FROM SMART_GATE_RECEIVER LIMIT 1;`;
  logQuery(sql);

  const tx = await getTransmitterConfig();
  const rx = await getReceiverConfig();
  const packet = liveTelemetryStream ?? await computeCryptographicPacket(rx.last_accepted_counter, 'SUCCESS');

  res.json({
    gate_id: rx.gate_id,
    last_accepted_counter: rx.last_accepted_counter,
    gate_status: rx.gate_status,
    hmac_secret_key: rx.hmac_secret_key,
    aes_secret_key: tx.aes_secret_key,
    last_packet: packet,
    system_mode: system_mode
  });
});

// POST /api/system-mode
app.post('/api/system-mode', (req, res) => {
  const { mode } = req.body;
  if (mode === 'STATIC' || mode === 'ROLLING') {
    system_mode = mode;
    logQuery(`-- SYSTEM PROTOCOL SWITCHED TO ${mode} --`);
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
    const rx = await getReceiverConfig();
    res.json({
      liveTelemetryStream,
      last_accepted_counter: rx.last_accepted_counter,
      gate_status: rx.gate_status,
      system_mode: system_mode
    });
  } catch (error: any) {
    console.error('[API] Failed to load stream state:', error.message);
    res.status(503).json({ error: 'Stream state is unavailable' });
  }
});

// 3. POST /api/logs (Receiver callback endpoint triggered by the ESP32 receiver / RF Interceptor)
app.post('/api/logs', async (req, res) => {
  if (!useRealMySQL || !dbPool) {
    return res.status(503).json({ error: 'MySQL database is not connected' });
  }

  const raw_counter = req.body.counter !== undefined ? req.body.counter : req.body.received_counter;
  const raw_verdict = req.body.verdict !== undefined ? req.body.verdict : req.body.access_status;
  const { raw_buffer, aes_block, hmac_tag, mode } = req.body;

  if (raw_counter === undefined || !raw_verdict) {
    return res.status(400).json({ error: 'Missing required payload parameters' });
  }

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

  let insertResult: ResultSetHeader;
  try {
    const [result] = await dbPool.query<ResultSetHeader>('INSERT INTO INCIDENT_LOG (received_counter, access_status) VALUES (?, ?)', [counterNum, access_status]);
    insertResult = result;
  } catch (e: any) {
    console.error('[DATABASE] MySQL log insert failure:', e.message);
    return res.status(500).json({ error: 'Failed to write incident log' });
  }

  const newLogId = insertResult.insertId;
  const timestampStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const newLog: IncidentLog = {
    log_id: newLogId,
    timestamp: timestampStr,
    received_counter: counterNum,
    access_status: access_status
  };

  // Compute fallback live telemetry variables if they are not supplied in the payload
  const computed = await computeCryptographicPacket(counterNum, access_status);

  // Standardize incoming hex values from ESP32 (which doesn't prefix with "0x")
  const formatHex = (str: string | undefined, fallback: string) => {
    const val = str !== undefined ? str : fallback;
    if (!val) return '';
    return val.startsWith('0x') ? val.toUpperCase() : '0x' + val.toUpperCase();
  };

  liveTelemetryStream = {
    received_counter: counterNum,
    access_status: access_status,
    raw_buffer: formatHex(raw_buffer, computed.raw_buffer),
    aes_block: formatHex(aes_block, computed.aes_block),
    hmac_tag: formatHex(hmac_tag, computed.hmac_tag),
    timestamp: timestampStr
  };

  // If status is SUCCESS, update gate_status to UNLOCKED and last_accepted_counter
  if (access_status === 'SUCCESS') {
    const sqlUpdateReceiver = `UPDATE SMART_GATE_RECEIVER SET gate_status = 'UNLOCKED', last_accepted_counter = ? WHERE gate_id = '${DEFAULT_GATE_ID}';`;
    logQuery(sqlUpdateReceiver, [counterNum]);
    
    try {
      await dbPool.query('UPDATE SMART_GATE_RECEIVER SET gate_status = "UNLOCKED", last_accepted_counter = ? WHERE gate_id = ?', [counterNum, DEFAULT_GATE_ID]);
      await dbPool.query('UPDATE REMOTE_TRANSMITTER SET rolling_counter = ? WHERE device_id = ?', [counterNum, DEFAULT_DEVICE_ID]);
    } catch (e: any) {
      console.error('[DATABASE] MySQL success state update failure:', e.message);
      return res.status(500).json({ error: 'Failed to update door state' });
    }

    receiverCache = {
      ...(await getReceiverConfig()),
      gate_status: 'UNLOCKED',
      last_accepted_counter: counterNum
    };
    transmitterCache = {
      ...(await getTransmitterConfig()),
      rolling_counter: counterNum
    };

    // Auto-relock after 5 seconds using unified timer manager
    triggerAutoRelock();
  } else {
    // If it's a replay attack, standard system forces state to LOCKED to preserve integrity
    const sqlLockReceiver = `UPDATE SMART_GATE_RECEIVER SET gate_status = 'LOCKED' WHERE gate_id = '${DEFAULT_GATE_ID}';`;
    logQuery(sqlLockReceiver);
    
    try {
      await dbPool.query('UPDATE SMART_GATE_RECEIVER SET gate_status = "LOCKED" WHERE gate_id = ?', [DEFAULT_GATE_ID]);
    } catch (e: any) {
      console.error('[DATABASE] MySQL secure lock failure:', e.message);
      return res.status(500).json({ error: 'Failed to lock door' });
    }

    receiverCache = {
      ...(await getReceiverConfig()),
      gate_status: 'LOCKED'
    };
  }

  const currentReceiver = await getReceiverConfig();

  res.json({
    message: 'Event ingested successfully',
    log: newLog,
    gate_status: currentReceiver.gate_status,
    last_accepted_counter: currentReceiver.last_accepted_counter,
    system_mode: system_mode
  });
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
    const rx = await getReceiverConfig();
    const tx = await getTransmitterConfig();

    await dbPool.query('TRUNCATE TABLE INCIDENT_LOG');
    await dbPool.query('TRUNCATE TABLE EXECUTED_QUERY');
    await dbPool.query('UPDATE SMART_GATE_RECEIVER SET gate_status = "LOCKED", last_accepted_counter = ? WHERE gate_id = ?', [tx.rolling_counter, rx.gate_id]);
    await dbPool.query('UPDATE REMOTE_TRANSMITTER SET rolling_counter = ? WHERE device_id = ?', [tx.rolling_counter, tx.device_id]);

    receiverCache = {
      ...rx,
      gate_status: 'LOCKED',
      last_accepted_counter: tx.rolling_counter
    };
    transmitterCache = {
      ...tx,
      rolling_counter: tx.rolling_counter
    };

    liveTelemetryStream = await computeCryptographicPacket(tx.rolling_counter, 'SUCCESS');
    console.log('[DATABASE] MySQL data reset successfully.');
  } catch (e: any) {
    console.error('[DATABASE] Failed to reset real MySQL database:', e.message);
    return res.status(500).json({ error: 'Failed to reset database' });
  }

  await initializeTelemetry();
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

  try {
    await dbPool.query('UPDATE SMART_GATE_RECEIVER SET gate_status = "LOCKED" WHERE gate_id = ?', [DEFAULT_GATE_ID]);
  } catch (e: any) {
    console.error('[DATABASE] MySQL force lock failure:', e.message);
    return res.status(500).json({ error: 'Failed to lock door' });
  }

  receiverCache = {
    ...(await getReceiverConfig()),
    gate_status: 'LOCKED'
  };
  if (relockTimeoutId) {
    clearTimeout(relockTimeoutId);
    relockTimeoutId = null;
  }
  res.json({ message: 'Gate manually locked', gate_status: 'LOCKED' });
});

// Serve static HTML/JS from the root folder or Vite Dev Server
async function setupFrontend() {
  // Execute connection attempt to Real MySQL
  await checkAndInitMySQL();
  await ensureBootstrapData();
  await initializeTelemetry();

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
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Passive Smart Lock Gateway Dashboard server listening on port ${PORT}`);
    logQuery('-- PASSIVE MONITORING GATEWAY SYSTEM ONLINE --');
    logQuery('-- STANDBY: POLLING /api/logs FOR INCOMING TELEMETRY --');
  });
}

setupFrontend();
