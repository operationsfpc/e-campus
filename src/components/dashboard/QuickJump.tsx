"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";

export interface QuickJumpTab {
  id: string;
  label: string;
  desc: string;
}

/**
 * One Ctrl/Cmd-K quick-jump implementation for every workspace sidebar.
 * Handles the shortcut (works while typing), Escape, filtering and Enter-to-open.
 */
export function useQuickJump() {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuery("");
        setIsOpen(true);
      } else if (e.key === "Escape") {
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const open = () => {
    setQuery("");
    setIsOpen(true);
  };

  return { isOpen, setIsOpen, query, setQuery, open };
}

export function QuickJumpTrigger({
  onOpen,
  collapsed,
}: {
  onOpen: () => void;
  collapsed: boolean;
}) {
  if (collapsed) {
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label="Jump to a section (Ctrl or Command K)"
        title="Jump to a section (Ctrl/⌘K)"
        className="mb-3 mx-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer transition-colors"
      >
        <Search className="h-4 w-4" />
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Jump to a section (Ctrl or Command K)"
      className="mb-3 flex w-full shrink-0 items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 px-3 py-2 text-xs font-bold text-slate-500 dark:text-slate-300 hover:text-slate-900 hover:border-slate-300 dark:hover:text-white cursor-pointer transition-colors"
    >
      <Search className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">Jump to a section</span>
      <kbd className="ml-auto shrink-0 rounded bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 px-1.5 py-0.5 text-[10px] font-black text-slate-500">
        Ctrl K
      </kbd>
    </button>
  );
}

export function QuickJumpPalette({
  isOpen,
  onClose,
  tabs,
  query,
  setQuery,
  onSelect,
  placeholderHint,
}: {
  isOpen: boolean;
  onClose: () => void;
  tabs: QuickJumpTab[];
  query: string;
  setQuery: (value: string) => void;
  onSelect: (id: string) => void;
  placeholderHint?: string;
}) {
  const matches = useMemo(() => {
    const q = query.toLowerCase().trim();
    return tabs.filter((t) => !q || `${t.label} ${t.desc}`.toLowerCase().includes(q));
  }, [tabs, query]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-slate-950/50 p-4 pt-24"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Jump to a section"
        className="w-full max-w-md rounded-2xl bg-white p-3 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && matches[0]) {
              onSelect(matches[0].id);
              onClose();
            }
          }}
          placeholder="Jump to a section… (Esc to close)"
          aria-label="Search sections"
          className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
        />
        <div className="mt-2 max-h-[50vh] overflow-y-auto">
          {matches.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                onSelect(t.id);
                onClose();
              }}
              className="flex w-full flex-col rounded-xl px-3 py-2 text-left hover:bg-amber-50 cursor-pointer"
            >
              <span className="text-xs font-black text-slate-800">{t.label}</span>
              <span className="text-[11px] text-slate-400 font-medium">{t.desc}</span>
            </button>
          ))}
          {matches.length === 0 && (
            <p className="px-3 py-4 text-xs text-slate-400 font-semibold">
              No section matches “{query}”. {placeholderHint || "Try a different word."}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
