"use client";

import React from "react";
import { batchYearsError, batchYearsWarning } from "@/lib/utils";

export interface BatchYearInputsProps {
  startYear: string;
  endYear: string;
  onStartYearChange: (value: string) => void;
  onEndYearChange: (value: string) => void;
  /** Course duration in years — enables the soft end-year cross-check warning. */
  years?: number | null;
  required?: boolean;
  disabled?: boolean;
}

const digitsOnly = (v: string) => v.replace(/[^\d]/g, "").slice(0, 4);

const labelClass = "text-[11px] text-slate-500 uppercase tracking-wider block font-bold";

const inputClass = (invalid: boolean) =>
  `w-full bg-sunken border rounded-xl px-3.5 py-1.5 font-bold focus:outline-none focus:ring-1 text-slate-800 dark:text-slate-200 text-xs transition-colors ${
    invalid
      ? "border-rose-400 bg-rose-50/40 focus:ring-rose-500"
      : "border-slate-200 inset-shadow-well focus:bg-white dark:focus:bg-[var(--surface-1)] focus:ring-amber-500/80 focus:border-amber-500"
  }`;

/**
 * Batch start/end year pair with real validation (was: two free-text boxes).
 * Errors block via batchYearsError (hosts should check it before submit);
 * the duration cross-check is a non-blocking amber warning.
 */
export const BatchYearInputs: React.FC<BatchYearInputsProps> = ({
  startYear,
  endYear,
  onStartYearChange,
  onEndYearChange,
  years,
  required = false,
  disabled = false,
}) => {
  const error = batchYearsError(startYear, endYear);
  const warning = error ? null : batchYearsWarning(startYear, endYear, years);
  const startInvalid = Boolean(error && /start year/i.test(error));
  const endInvalid = Boolean(error && !startInvalid);

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1">
          <label className={labelClass}>
            Batch Start Year{required && <span className="text-rose-500"> *</span>}
          </label>
          <input
            type="text"
            inputMode="numeric"
            maxLength={4}
            aria-label="Batch Start Year"
            aria-invalid={startInvalid}
            disabled={disabled}
            placeholder="e.g. 2026"
            value={startYear}
            onChange={(e) => onStartYearChange(digitsOnly(e.target.value))}
            className={inputClass(startInvalid)}
          />
        </div>
        <div className="space-y-1">
          <label className={labelClass}>
            Batch End Year{required && <span className="text-rose-500"> *</span>}
          </label>
          <input
            type="text"
            inputMode="numeric"
            maxLength={4}
            aria-label="Batch End Year"
            aria-invalid={endInvalid}
            disabled={disabled}
            placeholder="e.g. 2029"
            value={endYear}
            onChange={(e) => onEndYearChange(digitsOnly(e.target.value))}
            className={inputClass(endInvalid)}
          />
        </div>
      </div>
      {error && (
        <p role="alert" className="text-[11px] font-bold text-rose-600">
          {error}
        </p>
      )}
      {!error && warning && <p className="text-[11px] font-semibold text-amber-700">{warning}</p>}
    </div>
  );
};

export default BatchYearInputs;
