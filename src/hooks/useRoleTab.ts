"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * One tab-routing implementation for every role workspace.
 *
 * URLs are the source of truth (`/{role}/[tab]`): the route segment is normalized
 * once, a popstate listener follows browser back/forward, and selecting a tab
 * pushes the new path without a Next.js round-trip. Every `[role]/[tab]` page
 * uses this hook so SME, Fee Manager and L&D stop behaving differently from the
 * rest of the app.
 */
export function useRoleTab<T extends string>(
  basePath: string,
  routeTab: T,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  normalize: (raw: any) => T
) {
  const [activeTab, setActiveTab] = useState<T>(routeTab);
  const [lastRouteTab, setLastRouteTab] = useState<T>(routeTab);

  // Adjust state during render when the URL segment changes (React's recommended
  // pattern instead of a setState-in-effect cascade).
  if (routeTab !== lastRouteTab) {
    setLastRouteTab(routeTab);
    setActiveTab(routeTab);
  }

  useEffect(() => {
    if (typeof window === "undefined") return;
    const baseSegments = basePath.split("/").filter(Boolean);
    const onPopState = () => {
      const parts = window.location.pathname.split("/").filter(Boolean);
      if (!baseSegments.every((seg, i) => parts[i] === seg)) return;
      const rawTab = parts[baseSegments.length] || "";
      const nextTab = normalize(rawTab);
      setLastRouteTab(nextTab);
      setActiveTab(nextTab);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [basePath, normalize]);

  const handleTabChange = useCallback(
    (newTab: string) => {
      const rawTab = String(newTab || "");
      const queryIndex = rawTab.indexOf("?");
      const cleanTab = queryIndex >= 0 ? rawTab.slice(0, queryIndex) : rawTab;
      const suffix = queryIndex >= 0 ? rawTab.slice(queryIndex) : "";
      const canonicalTab = normalize(cleanTab);
      setLastRouteTab(canonicalTab);
      setActiveTab(canonicalTab);
      if (typeof window === "undefined") return;
      const targetUrl = `${basePath}/${canonicalTab}${suffix}`;
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (currentUrl !== targetUrl) {
        window.history.pushState({ tab: canonicalTab }, "", targetUrl);
      }
    },
    [basePath, normalize]
  );

  return { activeTab, setActiveTab, handleTabChange };
}
