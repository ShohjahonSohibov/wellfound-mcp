/** Pure helpers: no I/O, unit-tested. */

const JOB_URL = /^https:\/\/(www\.)?wellfound\.com\/jobs\/(\d+)(?:[-/?#].*)?$/;

/** Returns the numeric job id for a wellfound.com job URL, or null. */
export function jobIdFromUrl(url: string): string | null {
  const m = JOB_URL.exec(url.trim());
  return m ? m[2] : null;
}

export function canApply(appliedToday: number, cap: number): boolean {
  return appliedToday < cap;
}

/**
 * Returns the answer for the first rule whose regex matches the question.
 * Invalid regexes are skipped, never thrown.
 */
export function matchAnswer(question: string, answers: Record<string, string>): string | null {
  for (const [pattern, answer] of Object.entries(answers)) {
    try {
      if (new RegExp(pattern, "i").test(question)) return answer;
    } catch {
      /* ignore bad pattern */
    }
  }
  return null;
}

export function slug(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function searchUrl(role: string, location?: string, remote?: boolean): string {
  const r = slug(role);
  if (!r) throw new Error("role is required");
  if (remote) return `https://wellfound.com/role/r/${r}`;
  const loc = location ? slug(location) : "";
  return loc ? `https://wellfound.com/role/l/${r}/${loc}` : `https://wellfound.com/role/${r}`;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Base delay plus up to 50% random jitter. */
export function jitterMs(base: number, rand: () => number = Math.random): number {
  return Math.round(base + rand() * base * 0.5);
}

const ALLOWED_RESUME = /\.(pdf|docx?|txt)$/i;
export function isAllowedResume(path: string, sizeBytes: number): string | null {
  if (!ALLOWED_RESUME.test(path)) return "resume must be .pdf, .doc, .docx or .txt";
  if (sizeBytes <= 0) return "resume file is empty";
  if (sizeBytes > 10 * 1024 * 1024) return "resume file is larger than 10 MB";
  return null;
}
