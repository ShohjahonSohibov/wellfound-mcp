import { homedir } from "node:os";
import { join } from "node:path";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { z } from "zod";

export const dataDir = process.env.WELLFOUND_MCP_HOME ?? join(homedir(), ".wellfound-mcp");
export const browserDir = join(dataDir, "browser-profile");
export const shotsDir = join(dataDir, "screenshots");
export const dbPath = join(dataDir, "state.db");
export const profilePath = join(dataDir, "profile.json");

export function ensureDirs(): void {
  for (const d of [dataDir, shotsDir]) {
    if (!existsSync(d)) mkdirSync(d, { recursive: true, mode: 0o700 });
  }
}

/**
 * User-owned file ~/.wellfound-mcp/profile.json.
 * `answers` maps a case-insensitive regex (matched against the screening
 * question text) to the answer to type in.
 */
export const ProfileSchema = z.object({
  resume_path: z.string().optional(),
  default_note: z.string().max(2000).optional(),
  answers: z.record(z.string(), z.string()).default({}),
  max_applies_per_day: z.number().int().min(1).max(50).default(10),
  min_delay_ms: z.number().int().min(500).default(2500),
});
export type Profile = z.infer<typeof ProfileSchema>;

export function loadProfile(): Profile {
  if (!existsSync(profilePath)) return ProfileSchema.parse({});
  return ProfileSchema.parse(JSON.parse(readFileSync(profilePath, "utf8")));
}
