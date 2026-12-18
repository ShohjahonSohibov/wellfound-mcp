import { z } from "zod";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { goto, newPage, screenshot } from "../browser.js";
import { loadProfile } from "../config.js";
import { isAllowedResume } from "../guards.js";
import { fail, ok, safe } from "./util.js";

const PROFILE_URL = process.env.WELLFOUND_PROFILE_URL ?? "https://wellfound.com/profile/edit";

export function registerProfileTools(server: McpServer): void {
  server.registerTool(
    "update_profile",
    {
      description:
        "EXPERIMENTAL. Update your Wellfound headline and/or about text. Dry run by default (reports which form " +
        "fields were found); confirm=true fills and saves. Override the page with WELLFOUND_PROFILE_URL.",
      inputSchema: {
        headline: z.string().max(200).optional(),
        about: z.string().max(3000).optional(),
        confirm: z.boolean().default(false),
      },
    },
    safe(async ({ headline, about, confirm }) => {
      if (headline === undefined && about === undefined) return fail("give headline and/or about");
      const page = await newPage();
      try {
        await goto(page, PROFILE_URL);
        const hl = page.getByLabel(/headline|tagline/i).first();
        const ab = page.getByLabel(/about|bio|summary/i).first();
        const found = { headline: (await hl.count()) > 0, about: (await ab.count()) > 0 };
        if ((headline !== undefined && !found.headline) || (about !== undefined && !found.about)) {
          const shot = await screenshot(page, "profile-fields-missing");
          return fail("profile form fields not found; set WELLFOUND_PROFILE_URL to the right page", { found, screenshot: shot });
        }
        if (!confirm) return ok({ status: "dry_run", found, headline, about });
        if (headline !== undefined) await hl.fill(headline);
        if (about !== undefined) await ab.fill(about);
        await page.getByRole("button", { name: /^save/i }).first().click();
        await page.waitForTimeout(2000);
        const shot = await screenshot(page, "profile-saved");
        return ok({ status: "saved", screenshot: shot });
      } finally {
        await page.close().catch(() => undefined);
      }
    }),
  );

  server.registerTool(
    "upload_resume",
    {
      description:
        "EXPERIMENTAL. Upload a resume (.pdf/.doc/.docx, max 10 MB) to your Wellfound profile. Uses `path`, else " +
        "resume_path from ~/.wellfound-mcp/profile.json. Dry run by default; confirm=true uploads.",
      inputSchema: {
        path: z.string().optional(),
        confirm: z.boolean().default(false),
      },
    },
    safe(async ({ path, confirm }) => {
      const file = resolve(path ?? loadProfile().resume_path ?? "");
      if (!path && !loadProfile().resume_path) return fail("no path given and no resume_path in profile.json");
      if (!existsSync(file)) return fail(`file not found: ${file}`);
      const problem = isAllowedResume(file, statSync(file).size);
      if (problem) return fail(problem);

      const page = await newPage();
      try {
        await goto(page, PROFILE_URL);
        const input = page.locator("input[type=file]").first();
        if ((await input.count()) === 0) {
          const shot = await screenshot(page, "no-file-input");
          return fail("no file input on the profile page; set WELLFOUND_PROFILE_URL", { screenshot: shot });
        }
        if (!confirm) return ok({ status: "dry_run", file, size: statSync(file).size, found_file_input: true });
        await input.setInputFiles(file);
        await page.waitForTimeout(2500);
        const save = page.getByRole("button", { name: /^save/i }).first();
        if ((await save.count()) > 0) await save.click();
        await page.waitForTimeout(1500);
        const shot = await screenshot(page, "resume-uploaded");
        return ok({ status: "uploaded", file, screenshot: shot });
      } finally {
        await page.close().catch(() => undefined);
      }
    }),
  );
}
