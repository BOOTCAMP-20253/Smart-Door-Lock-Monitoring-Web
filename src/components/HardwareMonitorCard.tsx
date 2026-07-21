import React from 'react';
import { motion } from 'motion/react';
import { Wifi, ShieldAlert, ShieldCheck, RefreshCw, Key, Radio, Lock, Unlock } from 'lucide-react';

interface HardwareMonitorCardProps {
  systemMode: 'STATIC' | 'ROLLING';
  activeEvent: 'STANDBY' | 'BUTTON_AUTH' | 'BUTTON_REPLAY';
  gateStatus: string;
}

export const HardwareMonitorCard: React.FC<HardwareMonitorCardProps> = ({
  systemMode,
  activeEvent,
  gateStatus,
}) => {
  // Determine text sub-header content
  let statusText = 'Listening for RF packet signal...';
  let statusColor = 'text-slate-400';
  let isPulsing = true;

  if (activeEvent === 'BUTTON_AUTH') {
    statusText = 'Valid Token Received - Access Granted';
    statusColor = 'text-emerald-400 font-bold';
    isPulsing = false;
  } else if (activeEvent === 'BUTTON_REPLAY') {
    if (systemMode === 'STATIC') {
      statusText = 'Replay Successful - Access Granted (Vulnerable)';
      statusColor = 'text-amber-400 font-bold';
    } else {
      statusText = 'Replay Attack Detected - Blocked';
      statusColor = 'text-rose-400 font-bold';
    }
    isPulsing = false;
  }

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 shadow-sm font-mono text-xs flex flex-col justify-between h-full transition-colors">
      {/* Card Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-4 pb-2 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <Radio className="w-4 h-4 text-[#0284C7] dark:text-[#38BDF8] animate-pulse" />
          <span className="text-[#0B1B3D] dark:text-slate-100 font-semibold uppercase tracking-wider">
            ESP32 Remote Monitor
          </span>
        </div>
        
        {/* System Mode Badge */}
        <div>
          {systemMode === 'STATIC' ? (
            <motion.span
              animate={{ opacity: [1, 0.7, 1] }}
              transition={{ duration: 1.5, repeat: Infinity }}
              className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 shadow-[0_0_8px_rgba(245,158,11,0.05)]"
            >
              MODE: VULNERABLE STATIC
            </motion.span>
          ) : (
            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-[#0284C7]/10 dark:bg-[#0284C7]/20 text-[#0284C7] dark:text-[#38BDF8] border border-[#0284C7]/20 dark:border-[#0284C7]/40 shadow-[0_0_10px_rgba(2,132,199,0.1)]">
              MODE: ANTI-REPLAY SECURE (HMAC + AES)
            </span>
          )}
        </div>
      </div>

      {/* Grid of buttons representing hardware transmitters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 my-3">
        {/* Button 1: AUTHORIZED REMOTE USER */}
        <motion.div
          id="hardware-btn-auth"
          className={`flex flex-col justify-center items-center p-5 rounded-lg border-2 text-center transition-all duration-300 h-28 ${
            activeEvent === 'BUTTON_AUTH'
              ? 'border-emerald-600 text-white font-bold bg-emerald-600 shadow-[0_0_20px_rgba(5,150,105,0.3)]'
              : 'border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-800/50 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-600 dark:hover:text-slate-300'
          }`}
          animate={
            activeEvent === 'BUTTON_AUTH'
              ? {
                  scale: [1, 1.04, 1, 1.04, 1],
                  backgroundColor: '#059669',
                }
              : { scale: 1 }
          }
          transition={{ duration: 1.2, repeat: activeEvent === 'BUTTON_AUTH' ? Infinity : 0 }}
        >
          <div className="flex items-center justify-center w-8 h-8 rounded-full mb-2 bg-black/5 dark:bg-white/5">
            <ShieldCheck className={`w-5 h-5 ${activeEvent === 'BUTTON_AUTH' ? 'text-white' : 'text-slate-400 dark:text-slate-500'}`} />
          </div>
          <span className="text-[10px] uppercase font-bold tracking-wider leading-tight">
            AUTHORIZED USER
          </span>
          <span className="text-[9px] opacity-75 mt-0.5">TX-802 REMOTE</span>
        </motion.div>

        {/* Button 2: ATTACKER REPLAY TRIGGER */}
        <motion.div
          id="hardware-btn-replay"
          className={`flex flex-col justify-center items-center p-5 rounded-lg border-2 text-center transition-all duration-300 h-28 ${
            activeEvent === 'BUTTON_REPLAY'
              ? systemMode === 'STATIC'
                ? 'border-amber-500 text-white font-bold bg-amber-500 shadow-[0_0_20px_rgba(245,158,11,0.3)]'
                : 'border-rose-600 text-white font-bold bg-rose-600 shadow-[0_0_20px_rgba(220,38,38,0.3)]'
              : 'border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-800/50 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-600 dark:hover:text-slate-300'
          }`}
          animate={
            activeEvent === 'BUTTON_REPLAY'
              ? systemMode === 'STATIC'
                ? {
                    scale: [1, 1.04, 1, 1.04, 1],
                    backgroundColor: '#F59E0B',
                  }
                : {
                    x: [-3, 3, -3, 3, -2, 2, -1, 1, 0],
                    backgroundColor: '#DC2626',
                  }
              : { x: 0, scale: 1 }
          }
          transition={{ duration: systemMode === 'STATIC' ? 1.2 : 0.4, repeat: activeEvent === 'BUTTON_REPLAY' && systemMode === 'STATIC' ? Infinity : 0 }}
        >
          <div className="flex items-center justify-center w-8 h-8 rounded-full mb-2 bg-black/5 dark:bg-white/5">
            {activeEvent === 'BUTTON_REPLAY' && systemMode === 'STATIC' ? (
              <ShieldCheck className="w-5 h-5 text-white" />
            ) : (
              <ShieldAlert className={`w-5 h-5 ${activeEvent === 'BUTTON_REPLAY' ? 'text-white' : 'text-slate-400 dark:text-slate-500'}`} />
            )}
          </div>
          <span className="text-[10px] uppercase font-bold tracking-wider leading-tight">
            ATTACKER REPLAY
          </span>
          <span className="text-[9px] opacity-75 mt-0.5">ESP32 / CC1101 CAPTURE</span>
        </motion.div>
      </div>

      {/* Physical Solenoid Deadbolt State Visualizer */}
      <div className="bg-slate-50 dark:bg-slate-800/50 p-3.5 rounded-lg border border-slate-200 dark:border-slate-700/80 mb-3 flex items-center justify-between">
        <div className="flex flex-col">
          <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold tracking-wider">Physical Lock Actuator</span>
          <span className="text-[9px] text-slate-400 dark:text-slate-500 mt-0.5">Solenoid Deadbolt Status</span>
        </div>
        <div className="flex items-center">
          <span
            id="monitor-gate-status-pill"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-black rounded-md uppercase tracking-wider transition-all duration-300 ${
              gateStatus === 'UNLOCKED'
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shadow-[0_0_12px_rgba(16,185,129,0.05)]'
                : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/30 shadow-[0_0_12px_rgba(239,68,68,0.05)]'
            }`}
          >
            {gateStatus === 'UNLOCKED' ? (
              <>
                <Unlock className="w-3 h-3 text-emerald-600 dark:text-emerald-400 animate-bounce" />
                UNLOCKED / ACCESS GRANTED
              </>
            ) : (
              <>
                <Lock className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                LOCKED / SECURE
              </>
            )}
          </span>
        </div>
      </div>

      {/* Sub-header Dynamic Text */}
      <div className="mt-2 bg-slate-50 dark:bg-slate-800/50 rounded border border-slate-200 dark:border-slate-700/80 p-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          {isPulsing && (
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#0284C7]/70 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-[#0284C7]"></span>
            </span>
          )}
          <span className={`text-[11px] leading-relaxed tracking-wide ${statusColor}`}>
            {statusText}
          </span>
        </div>
        <span className="text-[9px] text-slate-400 dark:text-slate-500 uppercase tracking-wider">
          {activeEvent}
        </span>
      </div>
    </div>
  );
};
