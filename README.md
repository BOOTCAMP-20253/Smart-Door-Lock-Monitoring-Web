# Anti-Replay Attack Smart Door Lock

A full-stack web application implementing a secure smart door lock system with advanced anti-replay attack protection using cryptographic techniques (rolling counters, AES encryption, and HMAC validation).

## 📋 Project Overview

This project demonstrates a robust authentication system that prevents unauthorized access through replay attacks. The system uses a dual-mode architecture combining **static** and **rolling counter** authentication modes to protect against malicious actors who attempt to reuse previously captured transmission signals.

### Key Features

- **Anti-Replay Protection**: Uses rolling counters and cryptographic validation to prevent replay attacks
- **Dual-Mode System**: 
  - **STATIC Mode**: Uses fixed HMAC for testing
  - **ROLLING Mode**: Uses incrementing counters for production security
- **Hardware Monitoring**: Real-time telemetry of device status and authentication events
- **Incident Logging**: Comprehensive audit trail of all access attempts and security events
- **MySQL Database**: Persistent storage with configurable connection (Laragon compatible)
- **Real-time Dashboard**: Live UI displaying system status, gate status, and incoming signals

## 🏗️ Architecture

### Frontend
- **Framework**: React 19 with TypeScript
- **Build Tool**: Vite
- **Styling**: Tailwind CSS
- **UI Components**: Lucide icons, Motion animations
- **State Management**: React hooks

### Backend
- **Framework**: Express.js with TypeScript
- **Cryptography**: 
  - AES encryption for data transmission
  - HMAC for integrity verification
  - Rolling counters for replay attack prevention
- **Database**: MySQL with connection pooling
- **Dual Mode**: Supports both mock in-memory and real MySQL backends

### Database Schema

The system manages 5 main tables:

1. **USER**: System users and administrators.
2. **LIVE_TELEMETRY**: Stores the latest hardware-reported packets (parsed raw buffers, AES blocks, and HMAC tags).
3. **MONITOR_STATE**: Tracks lock status, the last accepted rolling counter, and system mode.
4. **INCIDENT_LOG**: Records all access attempts (success/replay attempts).
5. **EXECUTED_QUERY**: Audit trail of database operations.

## 🚀 Getting Started

### Prerequisites

- Node.js 18+ 
- npm or yarn
- MySQL 5.7+ (optional, system works without it)
- Laragon (recommended for Windows local development)

### Installation

1. **Clone the repository**
   ```bash
   git clone <repository-url>
   cd anti-replay-attack-smart-door-lock
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Set up environment variables** (optional)
   
   Create a `.env` file in the root directory:
   ```env
   DB_HOST=
   DB_PORT=
   DB_USER=
   DB_PASSWORD=
   DB_NAME=
   
   ```

4. **Set up the database** (optional)
   
   If using MySQL, import the schema:
   ```bash
   mysql -u root -p smart_gate < schema.sql
   ```

### Development

Start the development server:
```bash
npm run dev
```

The application will be available at `http://localhost:3000`

### Building for Production

```bash
npm run build
npm run start
```

## 🔐 Security Mechanisms

### 1. Rolling Counter
- Increments with each valid transmission
- Prevents replay of old signals
- Synchronized between transmitter and receiver

### 2. AES Encryption
- Encrypts the rolling counter
- Uses 128-bit secret key (16 bytes)
- Protects data during transmission

### 3. HMAC Validation
- Ensures message integrity
- Validates authenticity of incoming signals
- Uses SHA-256 hashing algorithm

### 4. Incident Logging
- Records all access attempts
- Tracks failed authentication/replay attempts
- Maintains audit trail for security analysis

## 📊 System Workflow

1. **Transmitter** (Remote/Device)
   - Increments rolling counter
   - Encrypts counter with AES key
   - Computes HMAC tag
   - Sends encrypted packet to receiver

2. **Receiver** (Smart Gate)
   - Receives encrypted packet
   - Validates HMAC signature
   - Decrypts counter with AES key
   - Compares counter with last accepted value
   - Grants access only if counter > last accepted counter
   - Updates gate status and logs incident

3. **Detection**
   - If counter ≤ last accepted counter → **REPLAY_ATTACK** detected
   - If counter > last accepted counter → **SUCCESS** (gate unlocks)

## 🎮 UI Components

### Main Dashboard
- System mode indicator (STATIC/ROLLING)
- Gate status display (LOCKED/UNLOCKED)
- Live telemetry stream
- Authentication event history

### Hardware Monitor Card
- Real-time signal visualization
- Counter comparison display
- Encryption/decryption indicators
- HMAC validation status

### Event Triggers
- **Button Auth**: Simulate legitimate authentication
- **Button Replay**: Simulate replay attack attempt
- **Reset**: Clear state and restart system

## 📝 API Endpoints

### `GET /api/gate-status`
Retrieve current monitor gate status, system mode, and active telemetry stream state.

**Response**:
```json
{
  "gate_id": "GATE-01",
  "last_accepted_counter": 1,
  "gate_status": "LOCKED",
  "last_packet": null,
  "telemetry_status": "NO_DATA",
  "system_mode": "ROLLING"
}
```

### `POST /api/system-mode`
Toggle between static and rolling counter authentication protocols.

**Body**:
```json
{
  "mode": "STATIC|ROLLING"
}
```

### `GET /api/logs`
Retrieve up to 50 latest incident logs (audit trail) from the SQL database.

**Response**:
```json
[
  {
    "log_id": 12,
    "timestamp": "2026-07-15 19:40:02",
    "received_counter": 5,
    "access_status": "SUCCESS"
  }
]
```

### `GET /api/stream`
Retrieve the current live state of the UI-connected telemetry stream data.

### `POST /api/logs`
The receiver callback endpoint triggered by the ESP32 Hardware Receiver / RF Interceptor.

**Body**:
```json
{
  "counter": 5,
  "verdict": "SUCCESS",
  "raw_buffer": "0x...",
  "aes_block": "0x...",
  "hmac_tag": "0x...",
  "mode": "ROLLING"
}
```

### `POST /api/reset`
Truncate all database logs and restore initial conditions (`LOCKED` status, counter `1`, mode `ROLLING`).

### `GET /api/queries`
Fetch the 25 most recent database queries executed (audit log).

### `POST /api/force-lock`
Manually override the gate status to `LOCKED`.

## 🧪 Testing

### Static Mode
- Uses hardcoded HMAC values
- Useful for initial testing without database
- No counter validation

### Rolling Mode
- Full replay attack prevention
- Requires counter synchronization
- Production-grade security

### Simulating Replay Attack
1. Set system to ROLLING mode
2. Click "Transmit Auth" to establish baseline
3. Click "Replay" to send the same signal again
4. Observe REPLAY_ATTACK in incident logs

## 📊 Monitoring & Telemetry

The dashboard provides real-time telemetry including:
- **Telemetry Link Status**: Shows the status of the connection to the actual ESP32 hardware receiver. 
  - `CONNECTED`: Active telemetry packet received from ESP32 within the last 5 seconds.
  - `DISCONNECTED`: No telemetry packet from ESP32 received in the last 5 seconds (timed out/stale stream), or server connection lost.
  - `NO_DATA`: No telemetry packets received since the server started.
- **WebSocket Real-time Sync**: Establishes a persistent, bi-directional connection between the server and the frontend. The WebSocket is critical for pushing real-time updates directly to the dashboard client. The moment a new packet arrives at `/api/logs` from the ESP32 receiver, the server broadcasts it via WebSocket to instantly update the UI (showing raw hex buffers, AES blocks, HMAC validation status, door lock state transitions, and audit logs) without requiring page refreshes or database polling.
- **Log Data**:
  - Raw binary buffers received
  - AES encrypted blocks
  - HMAC computation tags
  - Timestamp of events
  - Access status (`SUCCESS` / `REPLAY_ATTACK`)

## 🔧 Configuration

### Default Door Owner Credentials

- **Username**: `owner`
- **Password**: `owner123`
- **Role**: `Door Owner`
- **User ID**: `USR-001`
- **Gate ID**: `GATE-01`

### Environment-Specific Settings

Edit `server.ts` to customize:
- Default counter values
- Secret keys
- Mode initialization
- MySQL connection parameters

## 📦 Dependencies

### Runtime
- **express**: Web framework
- **react**: UI library
- **mysql2**: Database driver
- **crypto**: Node.js cryptography
- **dotenv**: Environment management
- **lucide-react**: Icon library
- **motion**: Animation library
- **tailwindcss**: CSS framework

### Development
- **typescript**: Type safety
- **vite**: Build tool
- **tsx**: TypeScript execution
- **esbuild**: JavaScript bundler

## 🐛 Troubleshooting

### MySQL Connection Issues
- Ensure MySQL is running
- Check `.env` credentials
- Verify database `smart_gate` exists
- System falls back to in-memory mode if MySQL unavailable

### Port Already in Use
```bash
# Find process using port 3000
lsof -i :3000
# Kill process
kill -9 <PID>
```

### Build Errors
```bash
npm run clean
npm install
npm run build
```

## 📚 Learning Resources

This project demonstrates:
- Cryptographic fundamentals (AES, HMAC, rolling counters)
- React state management and real-time updates
- Express.js REST API design
- Database schema design
- Security best practices for IoT/embedded systems
- Full-stack TypeScript development

## 📄 License

This project is part of a semester project for educational purposes.

## 👥 Contributors
- [@salwanettaa](https://github.com/salwanettaa)
- [@zaraa001](https://github.com/zaraa001)
- [@wilskipor-lgtm](https://github.com/wilskipor-lgtm)
---

**Note**: This is a demonstration/educational project. For production deployment of smart locks, additional security measures should be implemented including TLS/SSL, device authentication, physical tampering detection, and professional security audits.
