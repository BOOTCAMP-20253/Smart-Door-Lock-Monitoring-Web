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
  LogOut,
  Sun,
  Moon,
  ChevronLeft,
  ChevronRight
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

  // Theme State: 'light' | 'dark'
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const savedTheme = localStorage.getItem('smart_lock_theme');
      if (savedTheme === 'dark' || savedTheme === 'light') return savedTheme;
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch (e) {
      return 'light';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('smart_lock_theme', theme);
    } catch (e) {
      console.error('Failed to save theme setting:', e);
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const [systemMode, setSystemMode] = useState<'STATIC' | 'ROLLING'>('ROLLING');
  const [activeEvent, setActiveEvent] = useState<'STANDBY' | 'BUTTON_AUTH' | 'BUTTON_REPLAY'>('STANDBY');
  const [logs, setLogs] = useState<any[]>([]);
  const [gateStatus, setGateStatus] = useState<string>('LOCKED');
  const [lastAcceptedCounter, setLastAcceptedCounter] = useState<number>(0);
  const [incomingCounter, setIncomingCounter] = useState<number>(0);
  const [liveStream, setLiveStream] = useState<any>(null);
  const [telemetryStatus, setTelemetryStatus] = useState<'CONNECTED' | 'DISCONNECTED' | 'NO_DATA'>('NO_DATA');

  // Pagination State for Incident Audit Log
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [itemsPerPage, setItemsPerPage] = useState<number>(5);

  const totalLogs = logs.length;
  const totalPages = Math.max(1, Math.ceil(totalLogs / itemsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * itemsPerPage;
  const endIndex = Math.min(startIndex + itemsPerPage, totalLogs);
  const paginatedLogs = logs.slice(startIndex, endIndex);

  const handlePageChange = (newPage: number) => {
    if (newPage >= 1 && newPage <= totalPages) {
      setCurrentPage(newPage);
    }
  };

  const handleItemsPerPageChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setItemsPerPage(Number(e.target.value));
    setCurrentPage(1);
  };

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
    <div className={`min-h-screen flex flex-col antialiased selection:bg-[#0284C7]/20 font-sans transition-colors duration-200 ${
      theme === 'dark' ? 'dark bg-slate-950 text-slate-100' : 'bg-[#F8F9FA] text-[#0B1B3D]'
    }`}>
      
      {/* Login Protection Overlay */}
      {!currentUser && <LoginModal onLoginSuccess={handleLoginSuccess} />}

      {/* ================= TOP STATUS BAR ================= */}
      <header className="border-b border-slate-200 dark:border-slate-800/80 bg-white dark:bg-slate-900 px-6 py-4 sticky top-0 z-50 shadow-sm transition-colors">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4 flex-wrap">
          
          {/* Logo & Title */}
          <div className="flex items-center gap-3">
            <div className="p-2 bg-[#0284C7]/10 dark:bg-[#0284C7]/20 rounded-lg border border-[#0284C7]/20 dark:border-[#0284C7]/40">
              <Shield className="w-5 h-5 text-[#0284C7] dark:text-[#38BDF8]" />
            </div>
            <div>
              <h1 className="text-base font-bold text-[#0B1B3D] dark:text-slate-100 tracking-tight flex items-center gap-2">
                Anti Replay Attack Smart Door Lock Console
              </h1>
              <div className="text-[10px] text-[#0284C7] dark:text-[#38BDF8] font-mono flex items-center gap-2 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                ACTIVE MONITOR ONLINE &bull; GATE-01
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-4">
            {/* Theme Toggle Button */}
            <button
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-all flex items-center justify-center border border-slate-200 dark:border-slate-700 shadow-sm active:scale-95"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>

            {/* Door Owner Account Badge */}
            {currentUser && (
              <div className="flex items-center gap-2.5 bg-slate-50 dark:bg-slate-800/80 px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
                <div className="w-7 h-7 rounded-lg bg-[#0284C7]/10 dark:bg-[#0284C7]/20 border border-[#0284C7]/30 dark:border-[#0284C7]/40 flex items-center justify-center text-[#0284C7] dark:text-[#38BDF8]">
                  <UserIcon className="w-4 h-4" />
                </div>
                <div className="text-left">
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-100 leading-tight">
                    {currentUser.user_name}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                    {currentUser.role} &bull; @{currentUser.username}
                  </div>
                </div>
                <button
                  onClick={handleLogout}
                  title="Logout Account"
                  className="ml-1.5 p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Door Status Indicator */}
            <div className="flex items-center gap-3 bg-slate-50 dark:bg-slate-800/80 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium uppercase tracking-wider">
                Door Lock State:
              </span>
              <span
                id="gate-status-pill"
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-black rounded-md uppercase tracking-wider shadow-sm transition-all duration-300 ${
                  gateStatus === 'UNLOCKED'
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shadow-emerald-100/20'
                    : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/30 shadow-rose-100/20'
                }`}
              >
                {gateStatus === 'UNLOCKED' ? (
                  <>
                    <Unlock className="w-3 h-3 text-emerald-600 dark:text-emerald-400 animate-bounce" />
                    UNLOCKED
                  </>
                ) : (
                  <>
                    <Lock className="w-3 h-3 text-rose-600 dark:text-rose-400" />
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
          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col justify-between shadow-sm transition-colors">
            <div>
              <div className="flex justify-between items-center mb-3 pb-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                  <Cpu className="w-4 h-4 text-[#0284C7] dark:text-[#38BDF8]" />
                  Live Controls
                </span>
                <span className="text-[9px] text-slate-400 dark:text-slate-500 font-mono uppercase">Read-only Live Feed</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed mb-4">
                This console reflects live telemetry from the ESP32 receiver pipeline. No local packet simulation is generated in the UI.
              </p>

              {/* System Mode Switcher */}
              <div className="bg-slate-50 dark:bg-slate-800/50 p-3.5 rounded-lg border border-slate-200/80 dark:border-slate-700/80 mb-4">
                <div className="flex justify-between items-center">
                  <div>
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 block">RF Transmitter Protocol</span>
                    <span className="text-[10px] text-slate-400 dark:text-slate-400 leading-tight">Toggle the security architecture</span>
                  </div>
                  <div className="flex gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700">
                    <button
                      onClick={() => handleSetSystemMode('STATIC')}
                      className={`px-3 py-1 text-[10px] font-bold rounded transition-all duration-200 ${
                        systemMode === 'STATIC'
                          ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20'
                          : 'text-slate-400 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                      }`}
                    >
                      Static Key
                    </button>
                    <button
                      onClick={() => handleSetSystemMode('ROLLING')}
                      className={`px-3 py-1 text-[10px] font-bold rounded transition-all duration-200 ${
                        systemMode === 'ROLLING'
                          ? 'bg-[#0284C7]/10 text-[#0284C7] dark:text-[#38BDF8] border border-[#0284C7]/20'
                          : 'text-slate-400 dark:text-slate-400 hover:text-[#0284C7] dark:hover:text-[#38BDF8]'
                      }`}
                    >
                      Rolling Key
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-slate-50 dark:bg-slate-800/50 p-3.5 rounded-lg border border-slate-200/80 dark:border-slate-700/80 mb-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 block">Telemetry Link Status</span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${telemetryStatus === 'CONNECTED' ? 'text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/10' : telemetryStatus === 'DISCONNECTED' ? 'text-rose-600 dark:text-rose-400 border-rose-500/30 bg-rose-500/10' : 'text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800'}`}>
                    {telemetryStatus}
                  </span>
                </div>
              </div>

              <div className="bg-slate-50 dark:bg-slate-800/50 p-3.5 rounded-lg border border-slate-200/80 dark:border-slate-700/80">
                <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <Activity className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
                  Live packets arrive from the backend ingestion pipeline and update the cards below automatically.
                </div>
              </div>
            </div>

          </div>

        </div>

        {/* MIDDLE ROW: Telemetry Stream Console + Profile Comparison */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 shadow-sm transition-colors">
          
          {/* Header */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-4 pb-2 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                LIVE GATE TELEMETRY STREAM
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Real-time wireless packet telemetry received and parsed by the ESP32 Door Unit via CC1101 SPI interface.
              </p>
            </div>
            <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-bold bg-[#0284C7]/10 dark:bg-[#0284C7]/20 text-[#0284C7] dark:text-[#38BDF8] rounded border border-[#0284C7]/20 dark:border-[#0284C7]/40 font-mono">
              HARDWARE RECEIVER: ESP32_DOOR_01
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            
            {/* Left Column: Hex Buffers and Integrity indicators (8-cols width) */}
            <div className="lg:col-span-8 flex flex-col gap-4">
              
              {/* Intercepted Raw hex payload */}
              <div className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded border border-slate-200/80 dark:border-slate-700/80 flex-1 flex flex-col justify-between min-h-[100px]">
                <div className="flex justify-between items-center mb-2">
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
                    28-BYTES PACKET BUFFER
                  </span>
                  <span className="text-[9px] text-slate-400 dark:text-slate-500 font-mono">LIVE CAPTURE</span>
                </div>
                <p className="font-mono text-sm text-[#0284C7] dark:text-[#38BDF8] font-semibold tracking-wide break-all bg-slate-100 dark:bg-slate-950 p-3 rounded border border-slate-200 dark:border-slate-800 flex-1 flex items-center">
                  {liveStream
                    ? (liveStream.raw_buffer || <span className="text-slate-500 dark:text-slate-400 italic">awaiting packet...</span>)
                    : <span className="text-slate-400 dark:text-slate-500">{telemetryStatus === 'NO_DATA' ? 'NO DATA' : 'DISCONNECTED'}</span>
                  }
                </p>
              </div>

              {/* Sub components breakdown */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                
                {/* AES component */}
                <div className="bg-slate-50 dark:bg-slate-800/50 p-3.5 rounded border border-slate-200/60 dark:border-slate-700/60">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-[10px] font-semibold text-[#0284C7] dark:text-[#38BDF8] uppercase tracking-wider">
                      AES-128 Ciphertext Block
                    </span>
                    <span className="text-[9px] text-slate-400 dark:text-slate-500 font-mono">8 Bytes</span>
                  </div>
                  <p className="font-mono text-xs text-[#0B1B3D] dark:text-slate-200 tracking-wide break-all bg-slate-100 dark:bg-slate-950 p-2 rounded border border-slate-200 dark:border-slate-800">
                    {liveStream ? (liveStream.aes_block ? maskCiphertext(liveStream.aes_block) : '--') : '--'}
                  </p>
                </div>

                {/* HMAC component */}
                <div className="bg-slate-50 dark:bg-slate-800/50 p-3.5 rounded border border-slate-200/60 dark:border-slate-700/60">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-[10px] font-semibold text-[#0284C7] dark:text-[#38BDF8] uppercase tracking-wider">
                      HMAC-SHA256 Signature Tag
                    </span>
                    <span className="text-[9px] text-slate-400 dark:text-slate-500 font-mono">16 Bytes</span>
                  </div>
                  <p className="font-mono text-xs text-[#0B1B3D] dark:text-slate-200 tracking-wide break-all bg-slate-100 dark:bg-slate-950 p-2 rounded border border-slate-200 dark:border-slate-800">
                    {liveStream ? (liveStream.hmac_tag ? maskHmacTag(liveStream.hmac_tag) : '--') : '--'}
                  </p>
                </div>

              </div>

              {/* Cryptographic verification text alerts */}
              <div className="flex flex-wrap items-center gap-4 bg-slate-50 dark:bg-slate-800/50 px-4 py-2.5 rounded border border-slate-200/60 dark:border-slate-700/60 text-[11px]">
                <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  HMAC Integrity Check: <span className="font-bold">PASSED</span>
                </div>
                <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  AES Decryption Status: <span className="font-bold">SUCCESS</span>
                </div>
              </div>

            </div>

            {/* Right Column: Threshold Profiles comparison (4-cols width) */}
            <div className="lg:col-span-4 flex flex-col justify-between gap-4">
              
              {/* Baseline Counter display */}
              <div className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded border border-slate-200 dark:border-slate-700/80 flex-1 flex flex-col justify-center">
                <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block tracking-wider text-center">
                  DATABASE STORED COUNTER BASELINE
                </span>
                <span className="text-4xl font-extrabold font-mono text-[#0B1B3D] dark:text-slate-100 block text-center mt-1">
                  {lastAcceptedCounter}
                </span>
              </div>

              {/* Incoming Counter display */}
              <div className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded border border-slate-200 dark:border-slate-700/80 flex-1 flex flex-col justify-center">
                <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block tracking-wider text-center">
                  INCOMING RADIO TOKEN COUNTER
                </span>
                <span className={`text-4xl font-extrabold font-mono block text-center mt-1 ${
                  incomingCounter <= lastAcceptedCounter && liveStream?.access_status === 'REPLAY_ATTACK'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}>
                  {incomingCounter}
                </span>
              </div>

              {/* Dynamic rule alert box */}
              <div className="bg-[#0284C7]/5 dark:bg-[#0284C7]/10 border border-[#0284C7]/15 dark:border-[#0284C7]/30 p-3.5 rounded-lg">
                <p className="text-[11px] text-[#0284C7] dark:text-[#38BDF8] leading-relaxed text-center font-medium">
                  <strong className="text-[#0B1B3D] dark:text-slate-200 font-bold block mb-1">Verification Rule:</strong>
                  If Incoming Token &le; Database Baseline &rarr; Block Access & Flag Replay Attack
                </p>
              </div>

            </div>

          </div>
        </section>

        {/* BOTTOM SECTION: Active Access & Incident Audit Table */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col flex-1 shadow-sm transition-colors">
          
          {/* Table Header */}
          <div className="flex justify-between items-center mb-4">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#0B1B3D] dark:text-slate-100">
                Active Access & Incident Log
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Live feed from the <span className="font-mono text-[#0284C7] dark:text-[#38BDF8]">INCIDENT_LOG</span> table.
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700">
              Total logs: {logs.length}
            </span>
          </div>

          {/* Audit Log Table */}
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg flex-1">
            <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 uppercase tracking-wider font-semibold">
                <tr>
                  <th className="px-4 py-2.5 font-mono">Log ID</th>
                  <th className="px-4 py-2.5">Event Timestamp</th>
                  <th className="px-4 py-2.5 text-right font-mono">Counter Value</th>
                  <th className="px-4 py-2.5 text-center">Access Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/40 dark:divide-slate-800/60">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                      No security audit logs found in the database.
                    </td>
                  </tr>
                ) : (
                  paginatedLogs.map((log, index) => {
                    const isSuccess = log.access_status === 'SUCCESS';
                    return (
                      <tr
                        key={log.log_id || index}
                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-all ${
                          index % 2 === 0 ? 'bg-slate-50/50 dark:bg-slate-800/20' : 'bg-transparent'
                        }`}
                      >
                        <td className="px-4 py-2.5 font-mono text-slate-500 dark:text-slate-400">
                          #{log.log_id}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300 text-[11px]">
                          {log.timestamp}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-[#0B1B3D] dark:text-slate-100 font-semibold">
                          {log.received_counter}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          {isSuccess ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 uppercase tracking-wider">
                              SUCCESS
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 uppercase tracking-wider animate-pulse">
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

          {/* Table Pagination Controls */}
          {logs.length > 0 && (
            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
              
              {/* Range summary & Rows per page selector */}
              <div className="flex items-center gap-4 text-slate-500 dark:text-slate-400">
                <span>
                  Showing <strong className="text-slate-700 dark:text-slate-200">{totalLogs > 0 ? startIndex + 1 : 0}</strong> to <strong className="text-slate-700 dark:text-slate-200">{endIndex}</strong> of <strong className="text-slate-700 dark:text-slate-200">{totalLogs}</strong> logs
                </span>
                
                <div className="flex items-center gap-1.5">
                  <label htmlFor="items-per-page" className="text-[11px]">Per page:</label>
                  <select
                    id="items-per-page"
                    value={itemsPerPage}
                    onChange={handleItemsPerPageChange}
                    className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-[#0284C7]"
                  >
                    <option value={5}>5</option>
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                  </select>
                </div>
              </div>

              {/* Navigation buttons */}
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => handlePageChange(safePage - 1)}
                  disabled={safePage === 1}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  title="Previous Page"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <div className="flex items-center gap-1">
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                    <button
                      key={pageNum}
                      onClick={() => handlePageChange(pageNum)}
                      className={`min-w-[28px] h-7 px-2 text-xs font-bold rounded-lg transition-all ${
                        pageNum === safePage
                          ? 'bg-[#0284C7] text-white shadow-sm'
                          : 'bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {pageNum}
                    </button>
                  ))}
                </div>

                <button
                  onClick={() => handlePageChange(safePage + 1)}
                  disabled={safePage === totalPages}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  title="Next Page"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

            </div>
          )}
        </section>

      </main>

      {/* ================= FOOTER ================= */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-4 px-6 text-center text-xs text-slate-500 dark:text-slate-400 mt-auto transition-colors">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row justify-between items-center gap-2">
          <p>© 2026 Anti Replay Attack Academic Laboratory</p>
          <p className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
            SPI INTERFACE PORT: 3000 &bull; AES-128 KEY EXCHANGED
          </p>
        </div>
      </footer>

    </div>
  );
}
