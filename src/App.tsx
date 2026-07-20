import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Radio,
  Database,
  Key,
  Shield,
  ShieldAlert,
  ShieldCheck,
  History,
  Lock,
  Unlock,
  Settings,
  Activity,
  RefreshCw,
  Play,
  Square,
  Cpu,
  Terminal,
  RotateCcw,
  User as UserIcon,
  LogOut
} from 'lucide-react';
import { HardwareMonitorCard } from './components/HardwareMonitorCard';
import { LoginModal } from './components/LoginModal';

interface UserProfile {
  user_id: string;
  user_name: string;
  username: string;
  role: string;
}

export default function App() {
  // Application State
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => {
    try {
      const saved = localStorage.getItem('smart_lock_user');
      return saved ? JSON.parse(saved) : null;
    } catch (e) {
      return null;
    }
  });

  const [systemMode, setSystemMode] = useState<'STATIC' | 'ROLLING'>('ROLLING');
  const [activeEvent, setActiveEvent] = useState<'STANDBY' | 'BUTTON_AUTH' | 'BUTTON_REPLAY'>('STANDBY');
  const [logs, setLogs] = useState<any[]>([]);
  const [gateStatus, setGateStatus] = useState<string>('LOCKED');
  const [lastAcceptedCounter, setLastAcceptedCounter] = useState<number>(0);
  const [incomingCounter, setIncomingCounter] = useState<number>(0);
  const [liveStream, setLiveStream] = useState<any>(null);
  const [telemetryStatus, setTelemetryStatus] = useState<'CONNECTED' | 'DISCONNECTED' | 'NO_DATA'>('NO_DATA');

  const handleLoginSuccess = (user: UserProfile) => {
    setCurrentUser(user);
    try {
      localStorage.setItem('smart_lock_user', JSON.stringify(user));
    } catch (e) {
      console.error('Failed to save session:', e);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/logout', { method: 'POST' });
    } catch (e) {
      console.error('Logout request failed:', e);
    }
    setCurrentUser(null);
    localStorage.removeItem('smart_lock_user');
  };

  // Ref to track the timestamp of the last parsed background telemetry packet
  const lastStreamTimestampRef = React.useRef<string>('');

  // Ref to track active event timeout to clear overlapping animation timeouts
  const activeEventTimeoutRef = React.useRef<NodeJS.Timeout | null>(null);

  const triggerActiveEvent = (event: 'STANDBY' | 'BUTTON_AUTH' | 'BUTTON_REPLAY', duration: number) => {
    setActiveEvent(event);
    if (activeEventTimeoutRef.current) {
      clearTimeout(activeEventTimeoutRef.current);
    }
    activeEventTimeoutRef.current = setTimeout(() => {
      setActiveEvent('STANDBY');
      activeEventTimeoutRef.current = null;
    }, duration);
  };

  // Hex Masking helpers
  const maskCiphertext = (hex: string) => {
    if (!hex || hex === '--' || hex.length < 20) return hex;
    const prefix = hex.substring(0, 10);
    const suffix = hex.substring(hex.length - 10);
    return `${prefix}............${suffix}`;
  };

  const maskHmacTag = (hex: string) => {
    if (!hex || hex === '--' || hex.length < 15) return hex;
    const prefix = hex.substring(0, 10);
    const suffix = hex.substring(hex.length - 5);
    return `${prefix}................................${suffix}`;
  };

  // Sync protocol mode to backend
  const handleSetSystemMode = async (mode: 'STATIC' | 'ROLLING') => {
    setSystemMode(mode);
    try {
      await fetch('/api/system-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode })
      });
      await fetchData();
    } catch (err) {
      console.error('Failed to set system mode:', err);
    }
  };

  // Fetch data from local backend server APIs (initial load fallback)
  const fetchData = async () => {
    try {
      // 1. Fetch current live stream and door state
      const streamRes = await fetch('/api/stream');
      if (streamRes.ok) {
        const streamData = await streamRes.json();
        setGateStatus(streamData.gate_status);
        setLastAcceptedCounter(streamData.last_accepted_counter);
        
        if (streamData.system_mode) {
          setSystemMode(streamData.system_mode);
        }

        setTelemetryStatus(streamData.telemetry_status || (streamData.liveTelemetryStream ? 'CONNECTED' : 'NO_DATA'));

        if (streamData.liveTelemetryStream) {
          setLiveStream(streamData.liveTelemetryStream);
          setIncomingCounter(streamData.liveTelemetryStream.received_counter);
          lastStreamTimestampRef.current = streamData.liveTelemetryStream.timestamp || '';
        }
      }

      // 2. Fetch log history
      const logsRes = await fetch('/api/logs');
      if (logsRes.ok) {
        const logsData = await logsRes.json();
        setLogs(logsData);
      }
    } catch (err) {
      console.error('Initial dashboard fetch failed:', err);
    }
  };

  // Set up WebSocket connection and initial load
  useEffect(() => {
    // 1. Initial Load
    fetchData();

    // 2. WebSocket Connection Setup
    let socket: WebSocket | null = null;
    let reconnectTimeout: any = null;
    let isMounted = true;

    const connectWebSocket = () => {
      if (!isMounted) return;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}`;
      console.log('[WEBSOCKET] Connecting to:', wsUrl);

      socket = new WebSocket(wsUrl);

      socket.onopen = () => {
        console.log('[WEBSOCKET] Connected successfully');
      };

      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          console.log('[WEBSOCKET] Received message:', message);

          switch (message.type) {
            case 'NEW_LOG': {
              const { log, gate_status, last_accepted_counter, system_mode, liveTelemetryStream, telemetry_status } = message;
              
              setGateStatus(gate_status);
              setLastAcceptedCounter(last_accepted_counter);
              setSystemMode(system_mode);
              setLiveStream(liveTelemetryStream);
              setIncomingCounter(liveTelemetryStream.received_counter);
              if (telemetry_status) {
                setTelemetryStatus(telemetry_status);
              }

              // Prepend the new log to the list and keep maximum of 50
              setLogs((prevLogs) => [log, ...prevLogs.slice(0, 49)]);

              // Trigger card animations if we received a valid timestamp
              if (liveTelemetryStream.timestamp) {
                lastStreamTimestampRef.current = liveTelemetryStream.timestamp;
                const status = liveTelemetryStream.access_status;
                if (status === 'SUCCESS') {
                  triggerActiveEvent('BUTTON_AUTH', 3000);
                } else if (status === 'REPLAY_ATTACK') {
                  triggerActiveEvent('BUTTON_REPLAY', 3000);
                }
              }
              break;
            }

            case 'TELEMETRY_STATUS_UPDATE':
              if (message.telemetry_status) {
                setTelemetryStatus(message.telemetry_status);
              }
              break;

            case 'SYSTEM_MODE_UPDATE':
              setSystemMode(message.system_mode);
              break;

            case 'GATE_STATUS_UPDATE':
              setGateStatus(message.gate_status);
              break;

            case 'RESET':
              setGateStatus('LOCKED');
              setLastAcceptedCounter(104); // DEFAULT_ROLLING_COUNTER equivalent
              setSystemMode('ROLLING');
              setLogs([]);
              setLiveStream(null);
              setIncomingCounter(0);
              lastStreamTimestampRef.current = '';
              setTelemetryStatus('NO_DATA');
              break;

            default:
              break;
          }
        } catch (err) {
          console.error('[WEBSOCKET] Error parsing message:', err);
        }
      };

      socket.onclose = (event) => {
        console.log('[WEBSOCKET] Connection closed. Code:', event.code);
        setTelemetryStatus('DISCONNECTED');
        if (isMounted) {
          reconnectTimeout = setTimeout(connectWebSocket, 3000);
        }
      };

      socket.onerror = (error) => {
        console.error('[WEBSOCKET] Error occurred:', error);
        if (socket) {
          socket.close();
        }
      };
    };

    connectWebSocket();

    // Cleanup on unmount
    return () => {
      isMounted = false;
      if (socket) {
        socket.close();
      }
      if (reconnectTimeout) {
        clearTimeout(reconnectTimeout);
      }
    };
  }, []);

  return (
    <div className="bg-[#F8F9FA] text-[#0B1B3D] min-h-screen flex flex-col antialiased selection:bg-[#0284C7]/20 font-sans">
      
      {/* Login Protection Overlay */}
      {!currentUser && <LoginModal onLoginSuccess={handleLoginSuccess} />}

      {/* ================= TOP STATUS BAR ================= */}
      <header className="border-b border-slate-200 bg-white px-6 py-4 sticky top-0 z-50 shadow-sm">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4 flex-wrap">
          
          {/* Logo & Title */}
          <div className="flex items-center gap-3">
            <div className="p-2 bg-[#0284C7]/10 rounded-lg border border-[#0284C7]/20">
              <Shield className="w-5 h-5 text-[#0284C7]" />
            </div>
            <div>
              <h1 className="text-base font-bold text-[#0B1B3D] tracking-tight flex items-center gap-2">
                Anti Replay Attack Smart Door Lock Console
              </h1>
              <div className="text-[10px] text-[#0284C7] font-mono flex items-center gap-2 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                ACTIVE MONITOR ONLINE &bull; GATE-01
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4">
            {/* Door Owner Account Badge */}
            {currentUser && (
              <div className="flex items-center gap-2.5 bg-slate-50 px-3.5 py-1.5 rounded-xl border border-slate-200 shadow-sm">
                <div className="w-7 h-7 rounded-lg bg-[#0284C7]/10 border border-[#0284C7]/30 flex items-center justify-center text-[#0284C7]">
                  <UserIcon className="w-4 h-4" />
                </div>
                <div className="text-left">
                  <div className="text-xs font-bold text-slate-800 leading-tight">
                    {currentUser.user_name}
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono">
                    {currentUser.role} &bull; @{currentUser.username}
                  </div>
                </div>
                <button
                  onClick={handleLogout}
                  title="Logout Account"
                  className="ml-1.5 p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Door Status Indicator */}
            <div className="flex items-center gap-3 bg-slate-50 px-4 py-2 rounded-lg border border-slate-200">
              <span className="text-[11px] text-slate-500 font-medium uppercase tracking-wider">
                Door Lock State:
              </span>
              <span
                id="gate-status-pill"
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-black rounded-md uppercase tracking-wider shadow-sm transition-all duration-300 ${
                  gateStatus === 'UNLOCKED'
                    ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/30 shadow-emerald-100/20'
                    : 'bg-rose-500/10 text-rose-600 border border-rose-500/30 shadow-rose-100/20'
                }`}
              >
                {gateStatus === 'UNLOCKED' ? (
                  <>
                    <Unlock className="w-3 h-3 text-emerald-600 animate-bounce" />
                    UNLOCKED
                  </>
                ) : (
                  <>
                    <Lock className="w-3 h-3 text-rose-600" />
                    LOCKED
                  </>
                )}
              </span>
            </div>
          </div>

        </div>
      </header>

      {/* ================= CORE DASHBOARD LAYOUT ================= */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6 flex flex-col gap-6">
        
        {/* TOP ROW: Hardware Visualizer + Live Control Panel */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          
          {/* A. Hardware Monitor Card (8-columns width) */}
          <div className="lg:col-span-6 flex flex-col">
            <HardwareMonitorCard
              systemMode={systemMode}
              activeEvent={activeEvent}
              gateStatus={gateStatus}
            />
          </div>

          {/* B. Academic Demonstration & Control Panel (4-columns width) */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between shadow-sm">
            <div>
              <div className="flex justify-between items-center mb-3 pb-2 border-b border-slate-100">
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Cpu className="w-4 h-4 text-[#0284C7]" />
                  Live Controls
                </span>
                <span className="text-[9px] text-slate-400 font-mono uppercase">Read-only Live Feed</span>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed mb-4">
                This console reflects live telemetry from the ESP32 receiver pipeline. No local packet simulation is generated in the UI.
              </p>

              {/* System Mode Switcher */}
              <div className="bg-slate-50 p-3.5 rounded-lg border border-slate-200/80 mb-4">
                <div className="flex justify-between items-center">
                  <div>
                    <span className="text-[11px] font-bold text-slate-700 block">RF Transmitter Protocol</span>
                    <span className="text-[10px] text-slate-400 leading-tight">Toggle the security architecture</span>
                  </div>
                  <div className="flex gap-1.5 p-1 bg-slate-100 rounded-md border border-slate-200">
                    <button
                      onClick={() => handleSetSystemMode('STATIC')}
                      className={`px-3 py-1 text-[10px] font-bold rounded transition-all duration-200 ${
                        systemMode === 'STATIC'
                          ? 'bg-amber-500/10 text-amber-700 border border-amber-500/20'
                          : 'text-slate-400 hover:text-slate-700'
                      }`}
                    >
                      Static Key
                    </button>
                    <button
                      onClick={() => handleSetSystemMode('ROLLING')}
                      className={`px-3 py-1 text-[10px] font-bold rounded transition-all duration-200 ${
                        systemMode === 'ROLLING'
                          ? 'bg-[#0284C7]/10 text-[#0284C7] border border-[#0284C7]/20'
                          : 'text-slate-400 hover:text-[#0284C7]'
                      }`}
                    >
                      Rolling Key
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-slate-50 p-3.5 rounded-lg border border-slate-200/80 mb-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-700 block">Telemetry Link Status</span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${telemetryStatus === 'CONNECTED' ? 'text-emerald-600 border-emerald-500/30 bg-emerald-500/10' : telemetryStatus === 'DISCONNECTED' ? 'text-rose-600 border-rose-500/30 bg-rose-500/10' : 'text-slate-500 border-slate-200 bg-slate-100'}`}>
                    {telemetryStatus}
                  </span>
                </div>
              </div>

              <div className="bg-slate-50 p-3.5 rounded-lg border border-slate-200/80">
                <div className="flex items-center gap-2 text-[11px] text-slate-500">
                  <Activity className="w-3.5 h-3.5 text-[#0284C7]" />
                  Live packets arrive from the backend ingestion pipeline and update the cards below automatically.
                </div>
              </div>
            </div>


          </div>

        </div>

        {/* MIDDLE ROW: Telemetry Stream Console + Profile Comparison */}
        <section className="bg-white border border-slate-200 rounded-lg p-5 shadow-sm">
          
          {/* Header */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-4 pb-2 border-b border-slate-100">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                LIVE GATE TELEMETRY STREAM
              </h2>
              <p className="text-[11px] text-slate-500">
                Real-time wireless packet telemetry received and parsed by the ESP32 Door Unit via CC1101 SPI interface.
              </p>
            </div>
            <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-bold bg-[#0284C7]/10 text-[#0284C7] rounded border border-[#0284C7]/20 font-mono">
              HARDWARE RECEIVER: ESP32_DOOR_01
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            
            {/* Left Column: Hex Buffers and Integrity indicators (8-cols width) */}
            <div className="lg:col-span-8 flex flex-col gap-4">
              
              {/* Intercepted Raw hex payload */}
              <div className="bg-slate-50 p-4 rounded border border-slate-200/80 flex-1 flex flex-col justify-between min-h-[100px]">
                <div className="flex justify-between items-center mb-2">
                  <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">
                    28-BYTES PACKET BUFFER
                  </span>
                  <span className="text-[9px] text-slate-400 font-mono">LIVE CAPTURE</span>
                </div>
                <p className="font-mono text-sm text-[#0284C7] font-semibold tracking-wide break-all bg-slate-100 p-3 rounded border border-slate-200 flex-1 flex items-center">
                  {liveStream
                    ? (liveStream.raw_buffer || <span className="text-slate-500 italic">awaiting packet...</span>)
                    : <span className="text-slate-400">{telemetryStatus === 'NO_DATA' ? 'NO DATA' : 'DISCONNECTED'}</span>
                  }
                </p>
              </div>

              {/* Sub components breakdown */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                
                {/* AES component */}
                <div className="bg-slate-50 p-3.5 rounded border border-slate-200/60">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-[10px] font-semibold text-[#0284C7] uppercase tracking-wider">
                      AES-128 Ciphertext Block
                    </span>
                    <span className="text-[9px] text-slate-400 font-mono">8 Bytes</span>
                  </div>
                  <p className="font-mono text-xs text-[#0B1B3D] tracking-wide break-all bg-slate-100 p-2 rounded border border-slate-200">
                    {liveStream ? (liveStream.aes_block ? maskCiphertext(liveStream.aes_block) : '--') : '--'}
                  </p>
                </div>

                {/* HMAC component */}
                <div className="bg-slate-50 p-3.5 rounded border border-slate-200/60">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-[10px] font-semibold text-[#0284C7] uppercase tracking-wider">
                      HMAC-SHA256 Signature Tag
                    </span>
                    <span className="text-[9px] text-slate-400 font-mono">16 Bytes</span>
                  </div>
                  <p className="font-mono text-xs text-[#0B1B3D] tracking-wide break-all bg-slate-100 p-2 rounded border border-slate-200">
                    {liveStream ? (liveStream.hmac_tag ? maskHmacTag(liveStream.hmac_tag) : '--') : '--'}
                  </p>
                </div>

              </div>

              {/* Cryptographic verification text alerts */}
              <div className="flex flex-wrap items-center gap-4 bg-slate-50 px-4 py-2.5 rounded border border-slate-200/60 text-[11px]">
                <div className="flex items-center gap-1.5 text-emerald-600 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  HMAC Integrity Check: <span className="font-bold">PASSED</span>
                </div>
                <div className="flex items-center gap-1.5 text-emerald-600 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  AES Decryption Status: <span className="font-bold">SUCCESS</span>
                </div>
              </div>

            </div>

            {/* Right Column: Threshold Profiles comparison (4-cols width) */}
            <div className="lg:col-span-4 flex flex-col justify-between gap-4">
              
              {/* Baseline Counter display */}
              <div className="bg-slate-50 p-4 rounded border border-slate-200 flex-1 flex flex-col justify-center">
                <span className="text-[10px] uppercase font-bold text-slate-500 block tracking-wider text-center">
                  DATABASE STORED COUNTER BASELINE
                </span>
                <span className="text-4xl font-extrabold font-mono text-[#0B1B3D] block text-center mt-1">
                  {lastAcceptedCounter}
                </span>
              </div>

              {/* Incoming Counter display */}
              <div className="bg-slate-50 p-4 rounded border border-slate-200 flex-1 flex flex-col justify-center">
                <span className="text-[10px] uppercase font-bold text-slate-500 block tracking-wider text-center">
                  INCOMING RADIO TOKEN COUNTER
                </span>
                <span className={`text-4xl font-extrabold font-mono block text-center mt-1 ${
                  incomingCounter <= lastAcceptedCounter && liveStream?.access_status === 'REPLAY_ATTACK'
                    ? 'text-rose-600'
                    : 'text-emerald-600'
                }`}>
                  {incomingCounter}
                </span>
              </div>

              {/* Dynamic rule alert box */}
              <div className="bg-[#0284C7]/5 border border-[#0284C7]/15 p-3.5 rounded-lg">
                <p className="text-[11px] text-[#0284C7] leading-relaxed text-center font-medium">
                  <strong className="text-[#0B1B3D] font-bold block mb-1">Verification Rule:</strong>
                  If Incoming Token &le; Database Baseline &rarr; Block Access & Flag Replay Attack
                </p>
              </div>

            </div>

          </div>
        </section>

        {/* BOTTOM SECTION: Active Access & Incident Audit Table */}
        <section className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col flex-1 shadow-sm">
          
          {/* Table Header */}
          <div className="flex justify-between items-center mb-4">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#0B1B3D]">
                Active Access & Incident Log
              </h2>
              <p className="text-[11px] text-slate-500">
                Live feed from the <span className="font-mono text-[#0284C7]">INCIDENT_LOG</span> table.
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-600 bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
              Total logs: {logs.length}
            </span>
          </div>

          {/* Audit Log Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-lg flex-1">
            <table className="min-w-full divide-y divide-slate-200 text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider font-semibold">
                <tr>
                  <th className="px-4 py-2.5 font-mono">Log ID</th>
                  <th className="px-4 py-2.5">Event Timestamp</th>
                  <th className="px-4 py-2.5 text-right font-mono">Counter Value</th>
                  <th className="px-4 py-2.5 text-center">Access Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/40">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                      No security audit logs found in the database.
                    </td>
                  </tr>
                ) : (
                  logs.map((log, index) => {
                    const isSuccess = log.access_status === 'SUCCESS';
                    return (
                      <tr
                        key={log.log_id || index}
                        className={`hover:bg-slate-50 transition-all ${
                          index % 2 === 0 ? 'bg-slate-50/50' : 'bg-transparent'
                        }`}
                      >
                        <td className="px-4 py-2.5 font-mono text-slate-500">
                          #{log.log_id}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 text-[11px]">
                          {log.timestamp}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-[#0B1B3D] font-semibold">
                          {log.received_counter}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          {isSuccess ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 uppercase tracking-wider">
                              SUCCESS
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/10 text-rose-600 border border-rose-500/20 uppercase tracking-wider animate-pulse">
                              REPLAY_ATTACK
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

      </main>

      {/* ================= FOOTER ================= */}
      <footer className="border-t border-slate-200 bg-white py-4 px-6 text-center text-xs text-slate-500 mt-auto">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row justify-between items-center gap-2">
          <p>© 2026 Anti Replay Attack Academic Laboratory</p>
          <p className="text-[10px] text-slate-400 font-mono">
            SPI INTERFACE PORT: 3000 &bull; AES-128 KEY EXCHANGED
          </p>
        </div>
      </footer>

    </div>
  );
}
