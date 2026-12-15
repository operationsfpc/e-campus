"use client";

import React, { useRef, useState } from "react";
import { X } from "lucide-react";
import { isValidSectionToken } from "@/lib/utils";

export interface SectionListEditorProps {
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  maxSections?: number;
  ariaLabel?: string;
}

/**
 * Chip editor for course sections. Replaces comma-separated text entry:
 * add via Enter/comma/paste, remove via chip × or Backspace on empty draft,
 * duplicates and invalid codes are rejected inline instead of being silently
 * swallowed. Hosts serialize with serializeSections() for storage.
 * Pre-existing tokens are displayed as-is (lenient load) — the token rule
 * only gates newly added codes.
 */
export const SectionListEditor: React.FC<SectionListEditorProps> = ({
  value,
  onChange,
  disabled = false,
  maxSections = 12,
  ariaLabel = "Sections",
}) => {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const addTokens = (raw: string[]) => {
    const accepted: string[] = [];
    let failure: string | null = null;
    for (const piece of raw) {
      const token = piece.trim().toUpperCase();
      if (!token) continue;
      if (!isValidSectionToken(token)) {
        if (!failure) failure = `"${token}" is not a valid section code — use 1–4 characters (letters, numbers, - or &), no spaces.`;
        continue;
      }
      if (value.includes(token) || accepted.includes(token)) {
        if (!failure) failure = `Section ${token} is already added.`;
        continue;
      }
      if (value.length + accepted.length >= maxSections) {
        failure = `A course can have at most ${maxSections} sections.`;
        break;
      }
      accepted.push(token);
    }
    if (accepted.length) {
      onChange([...value, ...accepted]);
      setDraft("");
    }
    setError(failure);
  };

  const commitDraft = () => {
    if (draft.trim()) addTokens(draft.split(/[,;/]+/));
  };

  const removeToken = (token: string) => {
    onChange(value.filter((t) => t !== token));
    setError(null);
    inputRef.current?.focus();
  };

  const quickSets: string[][] = [
    ["A", "B"],
    ["A", "B", "C"],
    ["A", "B", "C", "D"],
  ];

  return (
    <div className="space-y-1.5">
      <div
        className={`flex min-h-[38px] flex-wrap items-center gap-1.5 rounded-xl border bg-sunken px-2 py-1.5 transition-colors focus-within:border-amber-400 focus-within:bg-white focus-within:ring-1 focus-within:ring-amber-500/80 dark:focus-within:bg-[var(--surface-1)] ${
          error ? "border-rose-300" : "border-slate-200"
        } ${disabled ? "opacity-60" : "cursor-text"}`}
        onClick={() => inputRef.current?.focus()}
      >
        {value.map((token) => (
          <span
            key={token}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-extrabold text-amber-800 dark:text-amber-300"
          >
            {token}
            <button
              type="button"
              aria-label={`Remove section ${token}`}
              disabled={disabled}
              onClick={(e) => {
                e.stopPropagation();
                removeToken(token);
              }}
              className="cursor-pointer rounded p-0.5 hover:bg-amber-500/20 disabled:opacity-40"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          type="text"
          aria-label={`${ariaLabel} — add a section code`}
          aria-invalid={Boolean(error)}
          disabled={disabled}
          value={draft}
          placeholder={value.length ? "Add section…" : "Type a section code, e.g. A"}
          onChange={(e) => {
            setDraft(e.target.value.toUpperCase());
            if (error) setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              commitDraft();
            } else if (e.key === "Backspace" && !draft && value.length) {
              removeToken(value[value.length - 1]);
            }
          }}
          onBlur={commitDraft}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text");
            if (/[,;/\s]/.test(text.trim())) {
              e.preventDefault();
              addTokens(text.split(/[,;/\s]+/));
            }
          }}
          className="min-w-[110px] flex-1 bg-transparent px-1 py-0.5 text-xs font-bold uppercase text-slate-800 outline-none placeholder:font-semibold placeholder:normal-case placeholder:text-slate-400 disabled:opacity-60 dark:text-slate-200"
        />
      </div>
      {error && (
        <p role="alert" className="text-[11px] font-bold text-rose-600">
          {error}
        </p>
      )}
      {value.length === 0 && !disabled && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-slate-400">Quick add:</span>
          {quickSets.map((set) => (
            <button
              key={set.join("")}
              type="button"
              onClick={() => {
                onChange([...set]);
                setError(null);
              }}
              className="cursor-pointer rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-bold text-slate-600 hover:border-amber-400 hover:text-amber-700 dark:bg-[var(--surface-1)] dark:text-slate-300"
            >
              {set.join(" · ")}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default SectionListEditor;
