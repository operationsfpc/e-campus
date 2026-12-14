"use client";

import React from "react";
import { AlertTriangle, RotateCw, ArrowLeft } from "lucide-react";

interface TabErrorBoundaryProps {
  /** Human label for the tab, e.g. "Exam Marks Entry". Used in the recovery card and the log line. */
  title?: string;
  children: React.ReactNode;
}

interface TabErrorBoundaryState {
  error: Error | null;
}

/**
 * Keeps one failing dashboard tab from white-screening the whole route.
 *
 * `src/app/error.tsx` replaces the entire segment — sidebar included — so a render
 * exception inside a lazily-loaded tab (a stale chunk after a deploy, or a null
 * field in one row of API data) makes the whole ERP look broken. This boundary
 * degrades that to an inline card that keeps the shell usable.
 *
 * Remount it per tab (`key={activeTab}`) so navigating away clears the error.
 */
export class TabErrorBoundary extends React.Component<TabErrorBoundaryProps, TabErrorBoundaryState> {
  state: TabErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): TabErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(
      `[tab-error-boundary] ${this.props.title || "tab"} crashed`,
      error,
      info.componentStack
    );
  }

  private handleRetry = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="p-4 sm:p-6">
        <div className="max-w-xl mx-auto bg-white border border-rose-100 rounded-2xl shadow-card p-6 text-center">
          <div className="h-11 w-11 mx-auto rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mb-3">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h2 className="text-sm font-black text-slate-900">
            {this.props.title ? `${this.props.title} could not be displayed` : "This tab could not be displayed"}
          </h2>
          <p className="text-xs text-slate-500 font-medium mt-1">
            The rest of the dashboard still works — retry this tab, or switch to another one.
          </p>
          <p className="mt-2 text-[10.5px] font-mono text-rose-700 bg-rose-50 border border-rose-100 rounded-lg px-2.5 py-1.5 break-words">
            {error.message || String(error)}
          </p>
          <div className="flex items-center justify-center gap-2 mt-4">
            <button
              type="button"
              onClick={this.handleRetry}
              className="px-4 py-2 min-h-[40px] rounded-xl btn-gradient border border-amber-500/30 hover:border-amber-500/60 text-white text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5"
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span>Try again</span>
            </button>
            <button
              type="button"
              onClick={() => window.history.back()}
              className="px-4 py-2 min-h-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Go back</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
