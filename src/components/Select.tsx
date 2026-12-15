import React from "react";
import { cn } from "@/lib/utils";
import { ChevronDown } from "lucide-react";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  /** Option list (options-based API). When omitted, `<option>` children are rendered instead. */
  options?: (SelectOption | string)[];
  error?: string;
  className?: string;
  id?: string;
  value?: string | number;
  /** Extra classes applied to the outer wrapper (used by legacy ui/select callers). */
  containerClassName?: string;
}

export const Select: React.FC<SelectProps> = ({
  label,
  options = [],
  error,
  className = "",
  id,
  value,
  containerClassName,
  children,
  ...rest
}) => {
  const selectId = id || label?.toLowerCase().replace(/\s+/g, "-");
  const normalizedOptions: SelectOption[] = [];
  const seenValues = new Set<string>();
  const hasOptions = options.length > 0;
  if (hasOptions) {
    for (const o of options) {
      const opt = typeof o === "string" ? { value: o, label: o } : o;
      if (seenValues.has(String(opt.value))) continue;
      seenValues.add(String(opt.value));
      normalizedOptions.push(opt);
    }
  }
  // A controlled value that is not among the options must stay visible as
  // itself — otherwise the browser shows the first option while state (and
  // what gets submitted) silently keeps the out-of-list value.
  const currentValue = value === undefined || value === null ? "" : String(value);
  const valueMissing = hasOptions && currentValue !== "" && !seenValues.has(currentValue);

  return (
    <div className={cn("space-y-1.5 w-full", containerClassName)}>
      {label && (
        <label
          htmlFor={selectId}
          className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider block"
        >
          {label}
        </label>
      )}
      <div className="relative w-full">
        <select
          id={selectId}
          value={value}
          {...rest}
          className={cn(
            "w-full appearance-none bg-white dark:bg-[var(--surface-well)] border border-slate-200/90 dark:border-slate-800 rounded-2xl pl-3.5 pr-9 py-2 h-9 text-xs",
            "font-bold text-slate-800 dark:text-slate-100 cursor-pointer shadow-2xs",
            "hover:border-slate-300 dark:hover:border-slate-700",
            "focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500",
            "transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed",
            error && "border-rose-400 focus:ring-rose-200",
            className
          )}
        >
          {hasOptions ? (
            <>
              {valueMissing && (
                <option
                  value={currentValue}
                  className="bg-white dark:bg-[var(--surface-well)] text-slate-800 dark:text-slate-100 font-semibold"
                >
                  {currentValue}
                </option>
              )}
              {normalizedOptions.map((opt) => (
                <option
                  key={opt.value}
                  value={opt.value}
                  className="bg-white dark:bg-[var(--surface-well)] text-slate-800 dark:text-slate-100 font-semibold"
                >
                  {opt.label}
                </option>
              ))}
            </>
          ) : (
            children
          )}
        </select>
        <ChevronDown
          className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
          strokeWidth={2.4}
        />
      </div>
      {error && (
        <p className="text-[11px] text-rose-500 font-semibold mt-0.5">{error}</p>
      )}
    </div>
  );
};
export default Select;
