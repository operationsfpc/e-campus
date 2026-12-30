/**
 * Shared chart & graphics tint palette — the single source for every colour
 * that must be a concrete hex string (Recharts props, SVG fill/stroke
 * attributes, inline style objects). Class-level colours use the Tailwind
 * utilities / CSS tokens (globals.css), not this module.
 *
 * Values mirror the Tailwind palette so charts and UI stay in the same
 * family. Do not hardcode these hexes in components — import from here.
 */
export const chart = {
  /* Neutrals */
  ink: "#0f172a",        // slate-900 — axis text, line strokes
  ink700: "#334155",     // slate-700
  ink600: "#475569",     // slate-600
  inkMute: "#64748b",    // slate-500
  inkSoft: "#94a3b8",    // slate-400 — muted labels
  line: "#cbd5e1",       // slate-300
  hairline: "#e2e8f0",   // slate-200 — grid lines, soft borders
  mist: "#f1f5f9",       // slate-100
  canvas: "#f8fafc",     // slate-50
  slate800: "#1e293b",
  white: "#ffffff",

  /* Brand / status */
  gold: "#f59e0b",       // amber-500 — brand accent
  goldDeep: "#d97706",   // amber-600
  goldSoft: "#fde68a",   // amber-200
  amber: "#fbbf24",      // amber-400
  goldPale: "#fef3c7",   // amber-100
  emerald: "#10b981",    // emerald-500 — success
  green: "#22c55e",      // green-500
  red: "#ef4444",        // red-500 — danger
  rose: "#f43f5e",       // rose-500
  blue: "#3b82f6",       // blue-500
  violet: "#8b5cf6",     // violet-500
  violet600: "#7c3aed",  // violet-600 — L&D gradient end
  teal: "#14b8a6",       // teal-500

  /* Indigo ramp — info / focus family */
  info: "#4f46e5",       // indigo-600
  indigo: "#6366f1",     // indigo-500
  indigoSoft: "#818cf8", // indigo-400 (dark-mode info)
  indigoDeep: "#4338ca", // indigo-700
  indigo200: "#c7d2fe",
  indigo950: "#1e1b4b",

  /* Red / green soft fills */
  roseSoft: "#fecaca",   // red-200
  redSoft: "#fee2e2",    // red-100
  greenSoft: "#dcfce7",  // green-100
  zinc200: "#e5e7eb",    // slate-200

  /* External platform brand tints (must match the source platforms). */
  leetcode: "#ffa116",
  codeforces: "#00ea64",

  /** Categorical series order for pies / stacked bars. */
  series: ["#f59e0b", "#10b981", "#6366f1", "#f43f5e", "#8b5cf6", "#14b8a6"],
} as const;

export type ChartTint = keyof typeof chart;
