import { useEffect, useState } from "react";
import { recordPostView } from "@/lib/views";

// Deduplicate concurrent calls (e.g. React StrictMode double-mount) while still
// delivering the resolved count to the active mount.
const inFlightViews = new Map<string, Promise<number>>();

function hasViewedInSession(slug: string): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.sessionStorage.getItem(`btb:viewed:${slug}`) === "1";
  } catch {
    return false;
  }
}

function markViewedInSession(slug: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(`btb:viewed:${slug}`, "1");
  } catch {
    // Ignore storage failures in private browsing or restricted contexts.
  }
}

/**
 * Display and record a view for an article slug.
 *
 * Starts with the SSR-loaded `initialViews` count, then increments once per
 * browser session on the client so link preloads and crawlers don't inflate counts.
 */
export function usePostViews(slug: string, initialViews: number): number {
  const [views, setViews] = useState(initialViews);

  useEffect(() => {
    setViews(initialViews);
  }, [slug, initialViews]);

  useEffect(() => {
    if (!slug) return;

    let promise = inFlightViews.get(slug);
    if (!promise) {
      if (hasViewedInSession(slug)) return;
      promise = recordPostView({ data: slug })
        .then((nextCount) => {
          if (nextCount > 0) {
            markViewedInSession(slug);
          }
          return nextCount;
        })
        .finally(() => {
          inFlightViews.delete(slug);
        });
      inFlightViews.set(slug, promise);
    }

    let cancelled = false;
    promise
      .then((nextCount) => {
        if (!cancelled && nextCount > 0) {
          setViews((prev) => Math.max(prev, nextCount));
        }
      })
      .catch((err) => {
        console.error("[views] failed to record post view:", err);
      });

    return () => {
      cancelled = true;
    };
  }, [slug]);

  return views;
}
