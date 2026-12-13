import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getPostBySlug } from "@/content/api.ts";

export interface PostViewRow {
  slug: string;
  views: number;
}

const slugSchema = z.string().min(1).max(200);

function getSupabaseConfig(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return { url: url.replace(/\/+$/, ""), key };
}

function buildHeaders(key: string, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: key,
    ...extra,
  };
  if (key.startsWith("eyJ")) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

/** Format a view count concisely for cards and archive rows (e.g. `42`, `1,280`, `12.4k`). */
export function formatViews(views: number): string {
  const safe = Math.max(0, Math.floor(views));
  if (safe >= 10_000) {
    return `${(safe / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  return safe.toLocaleString("en-US");
}

/** Format a full view count label for article headers and engagement bars (e.g. `1 view`, `42 views`). */
export function formatViewsLabel(views: number): string {
  const safe = Math.max(0, Math.floor(views));
  return `${safe.toLocaleString("en-US")} ${safe === 1 ? "view" : "views"}`;
}

/** Fetch the current view count for a single post slug. */
export const getPostViews = createServerFn({ method: "GET" })
  .inputValidator(slugSchema)
  .handler(async ({ data: slug }): Promise<number> => {
    if (!getPostBySlug(slug)) return 0;

    const cfg = getSupabaseConfig();
    if (!cfg) return 0;

    try {
      const res = await fetch(
        `${cfg.url}/rest/v1/post_view_counts?slug=eq.${encodeURIComponent(slug)}&select=views&limit=1`,
        {
          headers: buildHeaders(cfg.key),
        },
      );
      if (!res.ok) {
        console.error(`[views] getPostViews failed (${res.status})`);
        return 0;
      }
      const rows = (await res.json()) as Array<{ views?: number | string }>;
      const val = rows[0]?.views;
      const parsed = typeof val === "number" ? val : Number(val ?? 0);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    } catch (err) {
      console.error("[views] getPostViews error:", err);
      return 0;
    }
  });

/** Fetch view counts for all posts in one request, keyed by slug. */
export const getAllPostViews = createServerFn({ method: "GET" }).handler(
  async (): Promise<Record<string, number>> => {
    const cfg = getSupabaseConfig();
    if (!cfg) return {};

    try {
      const res = await fetch(`${cfg.url}/rest/v1/post_view_counts?select=slug,views`, {
        headers: buildHeaders(cfg.key),
      });
      if (!res.ok) {
        console.error(`[views] getAllPostViews failed (${res.status})`);
        return {};
      }
      const rows = (await res.json()) as Array<{ slug: string; views: number | string }>;
      const map: Record<string, number> = {};
      for (const row of rows) {
        if (!row?.slug) continue;
        const parsed = typeof row.views === "number" ? row.views : Number(row.views ?? 0);
        if (Number.isFinite(parsed) && parsed >= 0) {
          map[row.slug] = parsed;
        }
      }
      return map;
    } catch (err) {
      console.error("[views] getAllPostViews error:", err);
      return {};
    }
  },
);

/** Atomically increment the view count for a valid post slug and return the updated count. */
export const recordPostView = createServerFn({ method: "POST" })
  .inputValidator(slugSchema)
  .handler(async ({ data: slug }): Promise<number> => {
    if (!getPostBySlug(slug)) return 0;

    const cfg = getSupabaseConfig();
    if (!cfg) return 0;

    try {
      const res = await fetch(`${cfg.url}/rest/v1/rpc/increment_post_view`, {
        method: "POST",
        headers: buildHeaders(cfg.key, { "Content-Type": "application/json" }),
        body: JSON.stringify({ post_slug: slug }),
      });
      if (!res.ok) {
        console.error(`[views] recordPostView failed (${res.status})`);
        return 0;
      }
      const raw = (await res.json()) as number | string;
      const parsed = typeof raw === "number" ? raw : Number(raw ?? 0);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    } catch (err) {
      console.error("[views] recordPostView error:", err);
      return 0;
    }
  });
