"use client";

import React from "react";

/**
 * Accepts any icon component (lucide icons or local FC wrappers).
 */
export type SidebarIcon = React.ComponentType<{ className?: string }>;

/**
 * The one shared leaf-item renderer for every role sidebar.
 * Owns the canonical active recipe (`sidebar-active-item`), the unified
 * inactive/hover state, icon accent and count badge — the styles every
 * dashboard must agree on. Item *lists* and grouping stay role-local.
 *
 * Rendered inside a `.sidebar-role-*` nav, the active icon and badge
 * automatically take the role accent (globals.css remaps the amber
 * utilities per role).
 */
export interface SidebarNavItemProps {
  id: string;
  label: string;
  icon: SidebarIcon;
  active: boolean;
  collapsed: boolean;
  /** When set the item renders as an `<a>` (real URL, ctrl/cmd-click passthrough). */
  href?: string;
  /** Pending-approvals style badge count; hidden when 0. */
  count?: number;
  /** Task-based hint shown as tooltip and read by screen readers (e.g. "Log lessons taught"). */
  description?: string;
  onSelect?: (id: string) => void;
  /** Hover/focus prefetch hook. */
  onHover?: (id: string) => void;
}

const INACTIVE_ITEM =
  "text-slate-600 hover:text-slate-900 hover:bg-slate-100/80";

export function SidebarNavItem({
  id,
  label,
  icon: Icon,
  active,
  collapsed,
  href,
  count = 0,
  description,
  onSelect,
  onHover,
}: SidebarNavItemProps) {
  const accessibleLabel = `${label}${description ? `. ${description}` : ""}${count > 0 ? `. ${count} pending` : ""}`;
  const shared = `sidebar-nav-btn relative w-full flex items-center rounded-xl text-xs font-bold tracking-tight cursor-pointer group ${
    collapsed ? "justify-center px-0 py-2" : "justify-start gap-2.5 px-2.5 py-1.5 text-left"
  } ${active ? "sidebar-active-item" : INACTIVE_ITEM}`;

  const inner = (
    <>
      <div className="sidebar-icon-chip relative h-7 w-7 shrink-0">
        <Icon
          className={`sidebar-nav-icon h-4 w-4 shrink-0 ${
            active ? "text-amber-400" : ""
          }`}
        />
        {collapsed && count > 0 && (
          <span className="absolute -top-0.5 -right-0.5 block h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-white" />
        )}
      </div>
      {collapsed && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
        >
          {label}
        </span>
      )}
      {!collapsed && <span className="truncate">{label}</span>}
      {!collapsed && count > 0 && (
        <span
          className={`ml-auto text-[10px] font-bold px-2 py-0.5 rounded-full ${
            active ? "bg-amber-500 text-slate-950 font-black" : "bg-rose-500 text-white"
          }`}
        >
          {count}
        </span>
      )}
    </>
  );

  if (href) {
    return (
      <a
        href={href}
        aria-label={accessibleLabel}
        title={description || (collapsed ? label : undefined)}
        onMouseEnter={() => onHover?.(id)}
        onFocus={() => onHover?.(id)}
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey || e.button === 1) return;
          e.preventDefault();
          onSelect?.(id);
        }}
        className={shared}
        aria-current={active ? "page" : undefined}
      >
        {inner}
      </a>
    );
  }

  return (
    <button
      type="button"
      aria-label={accessibleLabel}
      title={description || (collapsed ? label : undefined)}
      onMouseEnter={() => onHover?.(id)}
      onFocus={() => onHover?.(id)}
      onClick={() => onSelect?.(id)}
      className={shared}
      aria-current={active ? "page" : undefined}
    >
      {inner}
    </button>
  );
}
