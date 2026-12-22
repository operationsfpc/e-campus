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
    const onPopState = () => {
      const parts = window.location.pathname.split("/").filter(Boolean);
      setActiveTab(normalize(parts[1]));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [normalize]);

  const handleTabChange = useCallback(
    (newTab: string) => {
      const cleanTab = newTab.split("?")[0];
      setActiveTab(normalize(cleanTab));
      if (typeof window === "undefined") return;
      const targetUrl = `${basePath}/${cleanTab}`;
      if (window.location.pathname !== targetUrl) {
        const suffix = newTab.includes("?") ? newTab.slice(newTab.indexOf("?")) : "";
        window.history.pushState(null, "", `${targetUrl}${suffix}`);
      }
    },
    [basePath, normalize]
  );

  return { activeTab, setActiveTab, handleTabChange };
}
