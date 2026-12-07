import fs from "node:fs";

/** W3C date (YYYY-MM-DD) per sitemap URL, keyed by world id. */
export interface SitemapLastmodFile {
  /** Latest world lastmod; used for the home page `/`. */
  home: string;
  worlds: Record<string, string>;
  /** How this file was produced (for maintainers). */
  source?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isW3cDate(value: string): boolean {
  return DATE_RE.test(value);
}

export function w3cDateFromUnixSeconds(seconds: number): string {
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

export function w3cDateFromIsoTimestamp(iso: string): string {
  const day = iso.slice(0, 10);
  if (!isW3cDate(day)) {
    throw new Error(`sitemap lastmod: invalid ISO timestamp ${iso}`);
  }
  return day;
}

export function maxW3cDate(...dates: string[]): string {
  let max = "";
  for (const date of dates) {
    if (date > max) max = date;
  }
  return max;
}

export function loadSitemapLastmod(filePath: string): SitemapLastmodFile {
  const raw: unknown = JSON.parse(fs.readFileSync(filePath, "utf8"));
  if (!isLastmodFile(raw)) {
    throw new Error(`sitemap lastmod: ${filePath} has an invalid shape`);
  }
  if (!isW3cDate(raw.home)) {
    throw new Error(`sitemap lastmod: home date is invalid`);
  }
  for (const [id, date] of Object.entries(raw.worlds)) {
    if (!id || !isW3cDate(date)) {
      throw new Error(`sitemap lastmod: invalid date for world ${id}`);
    }
  }
  return raw;
}

function isLastmodFile(value: unknown): value is SitemapLastmodFile {
  if (!value || typeof value !== "object") return false;
  if (!("home" in value) || typeof value.home !== "string") return false;
  if (!("worlds" in value) || typeof value.worlds !== "object" || !value.worlds) {
    return false;
  }
  return true;
}