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
  /** Applies the standard rose error styling + aria-invalid. */
  invalid?: boolean;
}

const defaultInputClass = (invalid: boolean) =>
  `w-full bg-sunken inset-shadow-well focus:bg-white dark:focus:bg-[var(--surface-1)] rounded-xl px-3.5 py-1.5 font-bold focus:outline-none focus:ring-1 text-slate-800 dark:text-slate-200 text-xs ${
    invalid
      ? "border-2 border-rose-400 bg-rose-50 focus:ring-rose-200"
      : "border border-slate-200 focus:ring-amber-500/80 focus:border-amber-500"
  }`;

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
  invalid = false,
}) => {
  const autoId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const listId = `suggest-${autoId}`;
  // Dedupe case-insensitively (first spelling wins) so "Room 101"/"room 101"
  // don't appear as two distinct suggestions.
  const seenSuggestionKeys = new Set<string>();
  const unique = suggestions
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((s) => {
      const key = s.toLowerCase();
      if (seenSuggestionKeys.has(key)) return false;
      seenSuggestionKeys.add(key);
      return true;
    });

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
        aria-invalid={invalid || undefined}
        className={inputClassName || defaultInputClass(invalid)}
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
