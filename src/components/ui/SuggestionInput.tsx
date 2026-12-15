"use client";

import React, { useId } from "react";

export interface SuggestionInputProps {
  value: string;
  onChange: (value: string) => void;
  suggestions: string[];
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  required?: boolean;
  maxLength?: number;
  className?: string;
  inputClassName?: string;
  /** Trim surrounding whitespace when the field loses focus. */
  trimOnBlur?: boolean;
}

const DEFAULT_INPUT_CLASS =
  "w-full bg-sunken border border-slate-200 inset-shadow-well focus:bg-white dark:focus:bg-[var(--surface-1)] rounded-xl px-3.5 py-1.5 font-bold focus:outline-none focus:ring-1 focus:ring-amber-500/80 focus:border-amber-500 text-slate-800 dark:text-slate-200 text-xs";

/**
 * Text input with a native suggestion list (datalist). Free text stays allowed
 * (rooms/people are not a hard registry), but known values are one tap away —
 * replacing the copy-pasted datalist blocks in CourseModal and friends.
 */
export const SuggestionInput: React.FC<SuggestionInputProps> = ({
  value,
  onChange,
  suggestions,
  placeholder,
  ariaLabel,
  disabled = false,
  required = false,
  maxLength,
  className,
  inputClassName,
  trimOnBlur = false,
}) => {
  const autoId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const listId = `suggest-${autoId}`;
  const unique = Array.from(new Set(suggestions.map((s) => s.trim()).filter(Boolean)));

  return (
    <div className={className}>
      <input
        type="text"
        list={unique.length > 0 ? listId : undefined}
        aria-label={ariaLabel}
        aria-required={required || undefined}
        required={required}
        disabled={disabled}
        maxLength={maxLength}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={trimOnBlur ? (e) => onChange(e.target.value.trim()) : undefined}
        className={inputClassName || DEFAULT_INPUT_CLASS}
      />
      {unique.length > 0 && (
        <datalist id={listId}>
          {unique.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
    </div>
  );
};

export default SuggestionInput;
