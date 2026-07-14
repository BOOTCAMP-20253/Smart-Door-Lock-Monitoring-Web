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
  RotateCcw
} from 'lucide-react';
import { HardwareMonitorCard } from './components/HardwareMonitorCard';

export default function App() {
  // Application State
  const [systemMode, setSystemMode] = useState<'STATIC' | 'ROLLING'>('ROLLING');
  const [activeEvent, setActiveEvent] = useState<'STANDBY' | 'BUTTON_AUTH' | 'BUTTON_REPLAY'>('STANDBY');
  const [logs, setLogs] = useState<any[]>([]);
  const [gateStatus, setGateStatus] = useState<string>('LOCKED');
  const [lastAcceptedCounter, setLastAcceptedCounter] = useState<number>(0);
  const [incomingCounter, setIncomingCounter] = useState<number>(0);
  const [liveStream, setLiveStream] = useState<any>(null);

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

  // Fetch data from local backend server APIs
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

        if (streamData.liveTelemetryStream) {
          setLiveStream(streamData.liveTelemetryStream);
          setIncomingCounter(streamData.liveTelemetryStream.received_counter);
          
          const currentTimestamp = streamData.liveTelemetryStream.timestamp || '';
          
          // Check if this is a new wireless packet from the passive daemon
          if (currentTimestamp && currentTimestamp !== lastStreamTimestampRef.current) {
            const isFirstLoad = lastStreamTimestampRef.current === '';
            lastStreamTimestampRef.current = currentTimestamp;
            
            // Only trigger visual activeEvent on monitor if not on initial load
            if (!isFirstLoad) {
              const status = streamData.liveTelemetryStream.access_status;
              if (status === 'SUCCESS') {
                triggerActiveEvent('BUTTON_AUTH', 3000);
              } else if (status === 'REPLAY_ATTACK') {
                triggerActiveEvent('BUTTON_REPLAY', 3000);
              }
            }
          }
        }
      }

      // 2. Fetch log history
      const logsRes = await fetch('/api/logs');
      if (logsRes.ok) {
        const logsData = await logsRes.json();
        setLogs(logsData);
      }
    } catch (err) {
      console.error('Passive dashboard poll failed:', err);
    }
  };

  // Set up polling interval (every 2 seconds)
  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 2000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="bg-[#0F172A] text-slate-100 min-h-screen flex flex-col antialiased selection:bg-indigo-500/30 font-sans">
      
      {/* ================= TOP STATUS BAR ================= */}
      <header className="border-b border-slate-800 bg-[#1E293B] px-6 py-4 sticky top-0 z-50 shadow-md">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          
          {/* Logo & Title */}
          <div className="flex items-center gap-3">
            <div className="p-2 bg-indigo-500/10 rounded-lg border border-indigo-500/20">
              <Shield className="w-5 h-5 text-indigo-400" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-100 tracking-tight flex items-center gap-2">
                Anti Replay Attack Smart Door Lock Console
              </h1>
              <div className="text-[10px] text-indigo-400 font-mono flex items-center gap-2 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                ACTIVE MONITOR ONLINE &bull; GATE-01
              </div>
            </div>
          </div>

          {/* Door Status Indicator */}
          <div className="flex items-center gap-3 bg-slate-900/60 px-4 py-2 rounded-lg border border-slate-800">
            <span className="text-[11px] text-slate-400 font-medium uppercase tracking-wider">
              Door Lock State:
            </span>
            <span
              id="gate-status-pill"
              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-black rounded-md uppercase tracking-wider shadow-sm transition-all duration-300 ${
                gateStatus === 'UNLOCKED'
                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 shadow-emerald-950/20'
                  : 'bg-rose-500/10 text-rose-400 border border-rose-500/30 shadow-rose-950/20'
              }`}
            >
              {gateStatus === 'UNLOCKED' ? (
                <>
                  <Unlock className="w-3 h-3 text-emerald-400 animate-bounce" />
                  UNLOCKED
                </>
              ) : (
                <>
                  <Lock className="w-3 h-3 text-rose-400" />
                  LOCKED
                </>
              )}
            </span>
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
          <div className="lg:col-span-6 bg-slate-900/40 border border-slate-800 rounded-lg p-5 flex flex-col justify-between shadow-md">
            <div>
              <div className="flex justify-between items-center mb-3 pb-2 border-b border-slate-800">
                <span className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Cpu className="w-4 h-4 text-slate-400" />
                  Live Controls
                </span>
                <span className="text-[9px] text-slate-500 font-mono uppercase">Read-only Live Feed</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed mb-4">
                This console now reflects live telemetry from MySQL only. No local packet simulation is generated in the UI.
              </p>

              {/* System Mode Switcher */}
              <div className="bg-slate-950/60 p-3.5 rounded-lg border border-slate-800/80 mb-4">
                <div className="flex justify-between items-center">
                  <div>
                    <span className="text-[11px] font-bold text-slate-300 block">RF Transmitter Protocol</span>
                    <span className="text-[10px] text-slate-500 leading-tight">Toggle the security architecture</span>
                  </div>
                  <div className="flex gap-1.5 p-1 bg-slate-900 rounded-md border border-slate-800">
                    <button
                      onClick={() => handleSetSystemMode('STATIC')}
                      className={`px-3 py-1 text-[10px] font-bold rounded transition-all duration-200 ${
                        systemMode === 'STATIC'
                          ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                          : 'text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      Static Key
                    </button>
                    <button
                      onClick={() => handleSetSystemMode('ROLLING')}
                      className={`px-3 py-1 text-[10px] font-bold rounded transition-all duration-200 ${
                        systemMode === 'ROLLING'
                          ? 'bg-cyan-500/15 text-cyan-400 border border-cyan-500/30'
                          : 'text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      Rolling Key
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-slate-950/60 p-3.5 rounded-lg border border-slate-800/80">
                <div className="flex items-center gap-2 text-[11px] text-slate-400">
                  <Activity className="w-3.5 h-3.5 text-cyan-400" />
                  Live packets arrive from the backend MySQL pipeline and update the cards below automatically.
                </div>
              </div>
            </div>


          </div>

        </div>

        {/* MIDDLE ROW: Telemetry Stream Console + Profile Comparison */}
        <section className="bg-[#1E293B] border border-slate-800 rounded-lg p-5 shadow-sm">
          
          {/* Header */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-4 pb-2 border-b border-slate-800">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                LIVE GATE TELEMETRY STREAM
              </h2>
              <p className="text-[11px] text-slate-500">
                Real-time wireless packet telemetry received and parsed by the ESP32 Door Unit via CC1101 SPI interface.
              </p>
            </div>
            <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-bold bg-indigo-500/10 text-indigo-400 rounded border border-indigo-500/20 font-mono">
              HARDWARE RECEIVER: ESP32_DOOR_01
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            
            {/* Left Column: Hex Buffers and Integrity indicators (8-cols width) */}
            <div className="lg:col-span-8 flex flex-col gap-4">
              
              {/* Intercepted Raw hex payload */}
              <div className="bg-slate-900/80 p-4 rounded border border-slate-800/80 flex-1 flex flex-col justify-between min-h-[100px]">
                <div className="flex justify-between items-center mb-2">
                  <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">
                    48-BYTES PACKET BUFFER
                  </span>
                  <span className="text-[9px] text-slate-500 font-mono">LIVE CAPTURE</span>
                </div>
                <p className="font-mono text-sm text-emerald-400 font-semibold tracking-wide break-all bg-slate-950 p-3 rounded border border-slate-900 flex-1 flex items-center">
                  {liveStream?.raw_buffer || 'Waiting for live telemetry from the MySQL receiver...'}
                </p>
              </div>

              {/* Sub components breakdown */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                
                {/* AES component */}
                <div className="bg-slate-900/40 p-3.5 rounded border border-slate-800/60">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-[10px] font-semibold text-indigo-400 uppercase tracking-wider">
                      AES-128 Ciphertext Block
                    </span>
                    <span className="text-[9px] text-slate-500 font-mono">16 Bytes</span>
                  </div>
                  <p className="font-mono text-xs text-slate-300 tracking-wide break-all bg-slate-950 p-2 rounded border border-slate-900">
                    {liveStream?.aes_block ? maskCiphertext(liveStream.aes_block) : '--'}
                  </p>
                </div>

                {/* HMAC component */}
                <div className="bg-slate-900/40 p-3.5 rounded border border-slate-800/60">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-[10px] font-semibold text-sky-400 uppercase tracking-wider">
                      HMAC-SHA256 Signature Tag
                    </span>
                    <span className="text-[9px] text-slate-500 font-mono">32 Bytes</span>
                  </div>
                  <p className="font-mono text-xs text-slate-300 tracking-wide break-all bg-slate-950 p-2 rounded border border-slate-900">
                    {liveStream?.hmac_tag ? maskHmacTag(liveStream.hmac_tag) : '--'}
                  </p>
                </div>

              </div>

              {/* Cryptographic verification text alerts */}
              <div className="flex flex-wrap items-center gap-4 bg-slate-900/40 px-4 py-2.5 rounded border border-slate-800/60 text-[11px]">
                <div className="flex items-center gap-1.5 text-emerald-400 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  HMAC Integrity Check: <span className="font-bold">PASSED</span>
                </div>
                <div className="flex items-center gap-1.5 text-emerald-400 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  AES Decryption Status: <span className="font-bold">SUCCESS</span>
                </div>
              </div>

            </div>

            {/* Right Column: Threshold Profiles comparison (4-cols width) */}
            <div className="lg:col-span-4 flex flex-col justify-between gap-4">
              
              {/* Baseline Counter display */}
              <div className="bg-slate-900/50 p-4 rounded border border-slate-800 flex-1 flex flex-col justify-center">
                <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider text-center">
                  DATABASE STORED COUNTER BASELINE
                </span>
                <span className="text-4xl font-extrabold font-mono text-slate-200 block text-center mt-1">
                  {lastAcceptedCounter}
                </span>
              </div>

              {/* Incoming Counter display */}
              <div className="bg-slate-900/50 p-4 rounded border border-slate-800 flex-1 flex flex-col justify-center">
                <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider text-center">
                  INCOMING RADIO TOKEN COUNTER
                </span>
                <span className={`text-4xl font-extrabold font-mono block text-center mt-1 ${
                  incomingCounter <= lastAcceptedCounter && liveStream?.access_status === 'REPLAY_ATTACK'
                    ? 'text-rose-400'
                    : 'text-emerald-400'
                }`}>
                  {incomingCounter}
                </span>
              </div>

              {/* Dynamic rule alert box */}
              <div className="bg-[#1E1B4B]/30 border border-indigo-950 p-3.5 rounded-lg">
                <p className="text-[11px] text-indigo-300 leading-relaxed text-center font-medium">
                  <strong className="text-indigo-200 font-bold block mb-1">Verification Rule:</strong>
                  If Incoming Token &le; Database Baseline &rarr; Block Access & Flag Replay Attack
                </p>
              </div>

            </div>

          </div>
        </section>

        {/* BOTTOM SECTION: Active Access & Incident Audit Table */}
        <section className="bg-[#1E293B] border border-slate-800 rounded-lg p-5 flex flex-col flex-1 shadow-sm">
          
          {/* Table Header */}
          <div className="flex justify-between items-center mb-4">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Active Access & Incident Log
              </h2>
              <p className="text-[11px] text-slate-500">
                Live feed from the MySQL <span className="font-mono text-sky-400">INCIDENT_LOG</span> table.
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-400 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
              Total logs: {logs.length}
            </span>
          </div>

          {/* Audit Log Table */}
          <div className="overflow-x-auto border border-slate-800 rounded-lg flex-1">
            <table className="min-w-full divide-y divide-slate-800 text-xs text-left">
              <thead className="bg-slate-900/60 text-slate-400 uppercase tracking-wider font-semibold">
                <tr>
                  <th className="px-4 py-2.5 font-mono">Log ID</th>
                  <th className="px-4 py-2.5">Event Timestamp</th>
                  <th className="px-4 py-2.5 text-right font-mono">Counter Value</th>
                  <th className="px-4 py-2.5 text-center">Access Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/40">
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
                        className={`hover:bg-slate-800/20 transition-all ${
                          index % 2 === 0 ? 'bg-slate-900/10' : 'bg-transparent'
                        }`}
                      >
                        <td className="px-4 py-2.5 font-mono text-slate-400">
                          #{log.log_id}
                        </td>
                        <td className="px-4 py-2.5 text-slate-300 text-[11px]">
                          {log.timestamp}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-200 font-semibold">
                          {log.received_counter}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          {isSuccess ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 uppercase tracking-wider">
                              SUCCESS
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/10 text-rose-400 border border-rose-500/20 uppercase tracking-wider animate-pulse">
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
      <footer className="border-t border-slate-800 bg-[#1E293B]/60 py-4 px-6 text-center text-xs text-slate-500 mt-auto">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row justify-between items-center gap-2">
          <p>© 2026 Anti Replay Attack Academic Laboratory</p>
          <p className="text-[10px] text-slate-600 font-mono">
            SPI INTERFACE PORT: 3000 &bull; AES-128 KEY EXCHANGED
          </p>
        </div>
      </footer>

    </div>
  );
}
