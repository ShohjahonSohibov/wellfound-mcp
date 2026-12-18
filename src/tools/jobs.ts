import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { goto, newPage } from "../browser.js";
import { jobIdFromUrl, searchUrl } from "../guards.js";
import { fail, ok, safe } from "./util.js";

export function registerJobTools(server: McpServer): void {
  server.registerTool(
    "search_jobs",
    {
      description:
        "Search Wellfound startup jobs by role, optional location, optional remote-only. " +
        "Read-only. Returns id, url, title and the listing text of each result.",
      inputSchema: {
        role: z.string().min(2).describe("e.g. 'backend engineer'"),
        location: z.string().optional().describe("city or country, ignored when remote=true"),
        remote: z.boolean().default(false),
        limit: z.number().int().min(1).max(50).default(20),
      },
    },
    safe(async ({ role, location, remote, limit }) => {
      const url = searchUrl(role, location, remote);
      const page = await newPage();
      try {
        await goto(page, url);
        // Lazy-loaded list: scroll a few times.
        for (let i = 0; i < 4; i++) {
          await page.mouse.wheel(0, 2500);
          await page.waitForTimeout(600);
        }
        const rows = await page.evaluate(() => {
          const seen = new Map<string, { id: string; url: string; title: string; text: string }>();
          for (const a of Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href*='/jobs/']"))) {
            const m = /\/jobs\/(\d+)/.exec(a.href);
            if (!m || seen.has(m[1])) continue;
            // Climb to the largest ancestor that still holds only this job's link.
            const idsIn = (el: Element) =>
              new Set(Array.from(el.querySelectorAll<HTMLAnchorElement>("a[href*='/jobs/']")).map((x) => /\/jobs\/(\d+)/.exec(x.href)?.[1]));
            let box: HTMLElement = a;
            while (box.parentElement && box.parentElement !== document.body) {
              const ids = idsIn(box.parentElement);
              if (ids.size > 1) break;
              box = box.parentElement;
            }
            seen.set(m[1], {
              id: m[1],
              url: a.href.split("?")[0],
              title: (a.textContent ?? "").trim().slice(0, 200),
              text: (box?.innerText ?? "").replace(/\s+\n/g, "\n").trim().slice(0, 600),
            });
          }
          return Array.from(seen.values());
        });
        if (rows.length === 0) {
          return fail("no results parsed; page layout may have changed or you are not logged in", {
            searched: url,
          });
        }
        return ok({ searched: url, count: Math.min(rows.length, limit), jobs: rows.slice(0, limit) });
      } finally {
        await page.close().catch(() => undefined);
      }
    }),
  );

  server.registerTool(
    "get_job",
    {
      description: "Read one Wellfound job page: title, full description text, and whether an Apply button is present.",
      inputSchema: { url: z.string().url().describe("https://wellfound.com/jobs/<id>-<slug>") },
    },
    safe(async ({ url }) => {
      const id = jobIdFromUrl(url);
      if (!id) return fail("not a wellfound.com/jobs/<id> URL");
      const page = await newPage();
      try {
        await goto(page, url);
        const data = await page.evaluate(() => {
          const btns = Array.from(document.querySelectorAll("button, a")).map((b) => (b.textContent ?? "").trim());
          return {
            title: document.querySelector("h1")?.textContent?.trim() ?? document.title,
            text: ((document.querySelector("main") as HTMLElement | null)?.innerText ?? document.body.innerText)
              .replace(/\n{3,}/g, "\n\n")
              .slice(0, 8000),
            hasApply: btns.some((t) => /^apply/i.test(t)),
            alreadyApplied: btns.some((t) => /^applied/i.test(t)),
          };
        });
        return ok({ id, url, ...data });
      } finally {
        await page.close().catch(() => undefined);
      }
    }),
  );
}
