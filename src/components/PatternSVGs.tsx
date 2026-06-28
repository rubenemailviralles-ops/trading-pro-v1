import React from 'react';

// SVG 1: Breakout Pattern
export const BreakoutPatternSVG: React.FC<{ className?: string }> = ({ className = "w-full h-full" }) => {
  return (
    <svg viewBox="0 0 400 240" className={`${className} bg-zinc-900 rounded-lg border border-zinc-800 p-2`} fill="none" xmlns="http://www.w3.org/2000/svg">
      {/* Grid Lines */}
      <path d="M 0 40 L 400 40" stroke="#1e293b" strokeWidth="1" strokeDasharray="4" />
      <path d="M 0 100 L 400 100" stroke="#1e293b" strokeWidth="1" strokeDasharray="4" />
      <path d="M 0 160 L 400 160" stroke="#1e293b" strokeWidth="1" strokeDasharray="4" />
      <path d="M 0 220 L 400 220" stroke="#1e293b" strokeWidth="1" strokeDasharray="4" />
      
      {/* Resistance Level */}
      <line x1="40" y1="90" x2="360" y2="90" stroke="#ef4444" strokeWidth="2" strokeDasharray="6 4" />
      <text x="50" y="80" fill="#ef4444" fontSize="10" fontFamily="monospace" fontWeight="bold">RESISTANCE LEVEL</text>
      
      {/* Candlesticks & Price Action */}
      {/* Candle 1 (Red) */}
      <line x1="60" y1="120" x2="60" y2="180" stroke="#f43f5e" strokeWidth="2" />
      <rect x="52" y="130" width="16" height="40" fill="#f43f5e" rx="2" />
      {/* Candle 2 (Green) */}
      <line x1="90" y1="110" x2="90" y2="160" stroke="#10b981" strokeWidth="2" />
      <rect x="82" y="120" width="16" height="30" fill="#10b981" rx="2" />
      {/* Candle 3 (Red) */}
      <line x1="120" y1="130" x2="120" y2="190" stroke="#f43f5e" strokeWidth="2" />
      <rect x="112" y="140" width="16" height="40" fill="#f43f5e" rx="2" />
      
      {/* Approaching Resistance */}
      {/* Candle 4 (Green) */}
      <line x1="150" y1="95" x2="150" y2="140" stroke="#10b981" strokeWidth="2" />
      <rect x="142" y="105" width="16" height="25" fill="#10b981" rx="2" />
      {/* Candle 5 (Red Rejection) */}
      <line x1="180" y1="92" x2="180" y2="150" stroke="#f43f5e" strokeWidth="2" />
      <rect x="172" y="98" width="16" height="35" fill="#f43f5e" rx="2" />
      
      {/* The Build Up */}
      {/* Candle 6 (Green) */}
      <line x1="210" y1="96" x2="210" y2="135" stroke="#10b981" strokeWidth="2" />
      <rect x="202" y="102" width="16" height="20" fill="#10b981" rx="2" />
      {/* Candle 7 (Green Accumulation) */}
      <line x1="240" y1="90" x2="240" y2="125" stroke="#10b981" strokeWidth="2" />
      <rect x="232" y="92" width="16" height="20" fill="#10b981" rx="2" />
      
      {/* BREAKOUT CANDLE */}
      <line x1="270" y1="50" x2="270" y2="105" stroke="#10b981" strokeWidth="3" />
      <rect x="262" y="55" width="16" height="37" fill="#10b981" rx="2" stroke="#34d399" strokeWidth="1" />
      
      {/* Retest */}
      {/* Candle 9 (Small red retest) */}
      <line x1="300" y1="80" x2="300" y2="98" stroke="#f43f5e" strokeWidth="2" />
      <rect x="292" y="84" width="16" height="8" fill="#f43f5e" rx="1" />
      
      {/* Continuation */}
      {/* Candle 10 (Explosive Green) */}
      <line x1="330" y1="20" x2="330" y2="85" stroke="#10b981" strokeWidth="2" />
      <rect x="322" y="25" width="16" height="50" fill="#10b981" rx="2" />

      {/* Breakout Target & Action Visuals */}
      <circle cx="270" cy="73" r="16" fill="#10b981" fillOpacity="0.2" stroke="#10b981" strokeWidth="1" strokeDasharray="2 2" />
      <path d="M 270 120 L 270 95" stroke="#10b981" strokeWidth="2" markerEnd="url(#arrow)" />
      <text x="245" y="132" fill="#10b981" fontSize="9" fontFamily="monospace" fontWeight="bold">BUY BREAKOUT</text>
      
      {/* Target Level */}
      <line x1="320" y1="25" x2="380" y2="25" stroke="#10b981" strokeWidth="1.5" />
      <text x="345" y="18" fill="#10b981" fontSize="8" fontFamily="monospace">TAKE PROFIT</text>
    </svg>
  );
};

// SVG 2: Reversal Double Bottom Pattern
export const ReversalPatternSVG: React.FC<{ className?: string }> = ({ className = "w-full h-full" }) => {
  return (
    <svg viewBox="0 0 400 240" className={`${className} bg-zinc-900 rounded-lg border border-zinc-800 p-2`} fill="none" xmlns="http://www.w3.org/2000/svg">
      {/* Grid Lines */}
      <path d="M 0 40 L 400 40" stroke="#1e293b" strokeWidth="1" strokeDasharray="4" />
      <path d="M 0 100 L 400 100" stroke="#1e293b" strokeWidth="1" strokeDasharray="4" />
      <path d="M 0 160 L 400 160" stroke="#1e293b" strokeWidth="1" strokeDasharray="4" />
      <path d="M 0 220 L 400 220" stroke="#1e293b" strokeWidth="1" strokeDasharray="4" />

      {/* Support Line */}
      <line x1="40" y1="180" x2="360" y2="180" stroke="#10b981" strokeWidth="2" strokeDasharray="6 4" />
      <text x="280" y="195" fill="#10b981" fontSize="9" fontFamily="monospace" fontWeight="bold">SUPPORT ZONE</text>

      {/* Candlestick sequence for Double Bottom */}
      {/* Downtrend */}
      <line x1="50" y1="80" x2="50" y2="130" stroke="#f43f5e" strokeWidth="2" />
      <rect x="42" y="90" width="16" height="30" fill="#f43f5e" rx="2" />
      
      {/* Bottom 1 */}
      <line x1="80" y1="130" x2="80" y2="185" stroke="#f43f5e" strokeWidth="2" />
      <rect x="72" y="140" width="16" height="38" fill="#f43f5e" rx="2" />
      
      {/* Relief Bounce */}
      <line x1="110" y1="110" x2="110" y2="155" stroke="#10b981" strokeWidth="2" />
      <rect x="102" y="120" width="16" height="25" fill="#10b981" rx="2" />

      <line x1="140" y1="95" x2="140" y2="130" stroke="#10b981" strokeWidth="2" />
      <rect x="132" y="100" width="16" height="20" fill="#10b981" rx="2" />

      {/* Second wave down */}
      <line x1="170" y1="110" x2="170" y2="160" stroke="#f43f5e" strokeWidth="2" />
      <rect x="162" y="115" width="16" height="35" fill="#f43f5e" rx="2" />

      {/* Bottom 2 (Retest, rejects Support Zone beautifully) */}
      <line x1="200" y1="140" x2="200" y2="182" stroke="#f43f5e" strokeWidth="2" />
      <rect x="192" y="145" width="16" height="30" fill="#f43f5e" rx="2" />
      {/* long tail wick hitting support */}
      <line x1="200" y1="175" x2="200" y2="180" stroke="#10b981" strokeWidth="2.5" />

      {/* Bounce Off Bottom 2 */}
      <line x1="230" y1="115" x2="230" y2="165" stroke="#10b981" strokeWidth="2" />
      <rect x="222" y="125" width="16" height="30" fill="#10b981" rx="2" />

      {/* Strong reversal candle */}
      <line x1="260" y1="80" x2="260" y2="135" stroke="#10b981" strokeWidth="2.5" />
      <rect x="252" y="85" width="16" height="40" fill="#10b981" rx="2" />

      {/* Neckline Breakout */}
      <line x1="110" y1="100" x2="310" y2="100" stroke="#e2e8f0" strokeWidth="1.5" strokeDasharray="3 3" />
      <text x="115" y="93" fill="#e2e8f0" fontSize="8" fontFamily="monospace">NECKLINE LEVEL</text>

      {/* Breakout Candle through neckline */}
      <line x1="290" y1="45" x2="290" y2="110" stroke="#10b981" strokeWidth="2.5" />
      <rect x="282" y="55" width="16" height="45" fill="#10b981" rx="2" />

      {/* Follow through */}
      <line x1="320" y1="20" x2="320" y2="70" stroke="#10b981" strokeWidth="2" />
      <rect x="312" y="25" width="16" height="35" fill="#10b981" rx="2" />

      {/* Labels */}
      <text x="55" y="205" fill="#ef4444" fontSize="8" fontFamily="monospace" fontWeight="bold">1ST BOTTOM</text>
      <text x="180" y="205" fill="#10b981" fontSize="8" fontFamily="monospace" fontWeight="bold">2ND BOTTOM (ENTRY)</text>
      <path d="M 200 215 L 200 188" stroke="#10b981" strokeWidth="1" />
      
      {/* Target Marker */}
      <circle cx="290" cy="50" r="14" fill="#3b82f6" fillOpacity="0.2" stroke="#3b82f6" strokeWidth="1" strokeDasharray="3 1" />
      <text x="305" y="53" fill="#3b82f6" fontSize="9" fontFamily="monospace" fontWeight="bold">TRIGGER</text>
    </svg>
  );
};

// SVG 3: Trend Re-entry (Pullback)
export const TrendPullbackSVG: React.FC<{ className?: string }> = ({ className = "w-full h-full" }) => {
  return (
    <svg viewBox="0 0 400 240" className={`${className} bg-zinc-900 rounded-lg border border-zinc-800 p-2`} fill="none" xmlns="http://www.w3.org/2000/svg">
      {/* Grid Lines */}
      <path d="M 0 40 L 400 40" stroke="#1e293b" strokeWidth="1" strokeDasharray="4" />
      <path d="M 0 100 L 400 100" stroke="#1e293b" strokeWidth="1" strokeDasharray="4" />
      <path d="M 0 160 L 400 160" stroke="#1e293b" strokeWidth="1" strokeDasharray="4" />
      <path d="M 0 220 L 400 220" stroke="#1e293b" strokeWidth="1" strokeDasharray="4" />

      {/* Exponential Moving Average (EMA) 50 Ribbon */}
      <path d="M 20 200 C 100 170, 180 140, 260 110 C 310 95, 360 70, 400 45" stroke="#3b82f6" strokeWidth="3" fill="none" strokeLinecap="round" />
      <text x="60" y="165" fill="#3b82f6" fontSize="10" fontFamily="monospace" fontWeight="bold">50 EMA SUPPORT TREND</text>

      {/* Price Candlesticks following Trend */}
      {/* Candle 1 (Green) */}
      <line x1="50" y1="130" x2="50" y2="185" stroke="#10b981" strokeWidth="2" />
      <rect x="42" y="140" width="16" height="35" fill="#10b981" rx="2" />

      {/* Candle 2 (Green) */}
      <line x1="80" y1="100" x2="80" y2="155" stroke="#10b981" strokeWidth="2" />
      <rect x="72" y="110" width="16" height="35" fill="#10b981" rx="2" />

      {/* Local High / Rejection */}
      {/* Candle 3 (Red) */}
      <line x1="110" y1="90" x2="110" y2="140" stroke="#f43f5e" strokeWidth="2" />
      <rect x="102" y="98" width="16" height="30" fill="#f43f5e" rx="2" stroke="#ef4444" strokeWidth="0.5" />

      {/* Candle 4 (Red Pullback) */}
      <line x1="140" y1="110" x2="140" y2="158" stroke="#f43f5e" strokeWidth="2" />
      <rect x="132" y="115" width="16" height="30" fill="#f43f5e" rx="2" />

      {/* Candle 5 (Red EMA Touchdown) */}
      <line x1="170" y1="125" x2="170" y2="175" stroke="#f43f5e" strokeWidth="2" />
      <rect x="162" y="130" width="16" height="35" fill="#f43f5e" rx="2" />
      {/* wick bouncing off EMA */}
      <circle cx="170" cy="172" r="4" fill="#3b82f6" />

      {/* Candle 6 (Green Confirmation Reversal) */}
      <line x1="200" y1="115" x2="200" y2="168" stroke="#10b981" strokeWidth="2" />
      <rect x="192" y="125" width="16" height="35" fill="#10b981" rx="2" />

      {/* Candle 7 (High Volume Green Breakout) */}
      <line x1="230" y1="80" x2="230" y2="135" stroke="#10b981" strokeWidth="2.5" />
      <rect x="222" y="85" width="16" height="42" fill="#10b981" rx="2" />

      {/* Candle 8 (Continued Uptrend) */}
      <line x1="260" y1="55" x2="260" y2="110" stroke="#10b981" strokeWidth="2" />
      <rect x="252" y="60" width="16" height="40" fill="#10b981" rx="2" />

      {/* Highlights */}
      <circle cx="170" cy="150" r="14" fill="#10b981" fillOpacity="0.15" stroke="#10b981" strokeWidth="1" strokeDasharray="3" />
      <text x="135" y="195" fill="#10b981" fontSize="9" fontFamily="monospace" fontWeight="bold">EMA TOUCHDOWN</text>
      
      {/* Trigger & Arrow */}
      <path d="M 200 185 L 200 162" stroke="#10b981" strokeWidth="1.5" />
      <text x="185" y="195" fill="#10b981" fontSize="8" fontFamily="monospace" fontWeight="bold">BUY CONFIRM</text>
    </svg>
  );
};
