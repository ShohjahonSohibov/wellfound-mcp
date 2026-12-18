import { z } from "zod";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { goto, newPage, screenshot } from "../browser.js";
import { loadProfile } from "../config.js";
import { isAllowedResume } from "../guards.js";
import { fail, ok, safe } from "./util.js";

const PROFILE_URL = process.env.WELLFOUND_PROFILE_URL ?? "https://wellfound.com/profile/edit";
const RESUME_URL = process.env.WELLFOUND_RESUME_URL ?? "https://wellfound.com/profile/edit/resume";

export function registerProfileTools(server: McpServer): void {
  server.registerTool(
    "update_profile",
    {
      description:
        "EXPERIMENTAL. Update the 'Your bio' line (max 160 chars) and/or 'what I've built' text (max 1000 chars) on " +
        "your Wellfound profile. Dry run by default (reports which fields exist and their limits, sends nothing); " +
        "confirm=true types the text and tries to save. Does not echo your current profile text.",
      inputSchema: {
        bio: z.string().max(160).optional().describe("short tagline shown under your name"),
        what_ive_built: z.string().max(1000).optional().describe("longer free text about what you built"),
        confirm: z.boolean().default(false),
      },
    },
    safe(async ({ bio, what_ive_built, confirm }) => {
      if (bio === undefined && what_ive_built === undefined) return fail("give bio and/or what_ive_built");
      const page = await newPage();
      try {
        await goto(page, PROFILE_URL);
        const bioEl = page.locator("textarea[name=bio]").first();
        const wibEl = page.locator("textarea[name=whatIveBuilt]").first();
        const found = { bio: (await bioEl.count()) > 0, what_ive_built: (await wibEl.count()) > 0 };
        if ((bio !== undefined && !found.bio) || (what_ive_built !== undefined && !found.what_ive_built)) {
          const shot = await screenshot(page, "profile-fields-missing");
          return fail("profile fields not found (not logged in, or layout changed)", { found, screenshot: shot });
        }
        if (!confirm) {
          return ok({
            status: "dry_run",
            found,
            maxLength: {
              bio: found.bio ? await bioEl.getAttribute("maxlength") : null,
              what_ive_built: found.what_ive_built ? await wibEl.getAttribute("maxlength") : null,
            },
            wouldSet: { bio: bio ?? null, what_ive_built: what_ive_built ?? null },
          });
        }
        if (bio !== undefined) await bioEl.fill(bio);
        if (what_ive_built !== undefined) await wibEl.fill(what_ive_built);
        // The page has no visible Save button until something changes; look for one after typing.
        const save = page.getByRole("button", { name: /^save/i }).first();
        await page.waitForTimeout(800);
        if ((await save.count()) === 0) {
          const shot = await screenshot(page, "profile-no-save-button");
          return fail("typed the text but found no Save button, so it was NOT saved; check the screenshot", { screenshot: shot });
        }
        await save.click();
        await page.waitForTimeout(2000);
        const shot = await screenshot(page, "profile-saved");
        return ok({ status: "save_clicked", note: "verify on your profile page", screenshot: shot });
      } finally {
        await page.close().catch(() => undefined);
      }
    }),
  );

  server.registerTool(
    "upload_resume",
    {
      description:
        "EXPERIMENTAL. Upload a resume (.pdf/.doc/.docx/.txt, max 10 MB) on the Wellfound 'Resume / CV' page. Uses " +
        "`path`, else resume_path from ~/.wellfound-mcp/profile.json. Dry run by default; confirm=true uploads and " +
        "REPLACES the resume currently on your profile.",
      inputSchema: {
        path: z.string().optional(),
        confirm: z.boolean().default(false),
      },
    },
    safe(async ({ path, confirm }) => {
      const configured = loadProfile().resume_path;
      if (!path && !configured) return fail("no path given and no resume_path in profile.json");
      const file = resolve(path ?? configured ?? "");
      if (!existsSync(file)) return fail(`file not found: ${file}`);
      const problem = isAllowedResume(file, statSync(file).size);
      if (problem) return fail(problem);

      const page = await newPage();
      try {
        await goto(page, RESUME_URL);
        // Only the resume input: /profile/edit also has a photo input, which must never receive a CV.
        const input = page.locator("input[type=file][accept*='pdf']").first();
        if ((await input.count()) === 0) {
          const shot = await screenshot(page, "no-resume-input");
          return fail("resume file input not found (not logged in, or layout changed)", { screenshot: shot });
        }
        const accept = await input.getAttribute("accept");
        if (!confirm) {
          return ok({ status: "dry_run", file, size: statSync(file).size, accept, url: RESUME_URL });
        }
        await input.setInputFiles(file);
        await page.waitForTimeout(3000);
        const shot = await screenshot(page, "resume-uploaded");
        const name = file.split("/").pop() ?? "";
        const shown = await page.getByText(name, { exact: false }).count();
        return ok({
          status: shown > 0 ? "uploaded" : "upload_unconfirmed",
          note: shown > 0 ? undefined : "file name not visible on the page; check the screenshot",
          file,
          screenshot: shot,
        });
      } finally {
        await page.close().catch(() => undefined);
      }
    }),
  );
}
