"use client";

import { useCallback, useEffect, useRef, useState } from "react";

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
  const prevRouteTabRef = useRef<T>(routeTab);

  // Sync only when the Next.js route param itself changes (initial load,
  // router.push, <Link>, or notification jump). Never compare against the tab
  // set by handleTabChange / popstate, because window.history.pushState does
  // not synchronously update useParams() and would snap activeTab right back
  // to the previous tab while leaving the URL changed.
  useEffect(() => {
    if (routeTab !== prevRouteTabRef.current) {
      prevRouteTabRef.current = routeTab;
      setActiveTab(routeTab);
    }
  }, [routeTab]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const baseSegments = basePath.split("/").filter(Boolean);
    const onPopState = () => {
      const parts = window.location.pathname.split("/").filter(Boolean);
      if (!baseSegments.every((seg, i) => parts[i] === seg)) return;
      const rawTab = parts[baseSegments.length] || "";
      setActiveTab(normalize(rawTab));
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
      setActiveTab(canonicalTab);
      if (typeof window === "undefined") return;
      const targetUrl = `${basePath}/${canonicalTab}${suffix}`;
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (currentUrl !== targetUrl) {
        const currentState =
          window.history.state && typeof window.history.state === "object"
            ? window.history.state
            : {};
        window.history.pushState({ ...currentState, tab: canonicalTab }, "", targetUrl);
      }
    },
    [basePath, normalize]
  );

  return { activeTab, setActiveTab, handleTabChange };
}
