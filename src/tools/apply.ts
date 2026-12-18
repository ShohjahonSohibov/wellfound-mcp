import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Page } from "playwright";
import { goto, newPage, screenshot } from "../browser.js";
import { loadProfile } from "../config.js";
import { canApply, jitterMs, jobIdFromUrl, matchAnswer, sleep } from "../guards.js";
import type { Store } from "../store.js";
import { fail, ok, safe } from "./util.js";

interface Field {
  question: string;
  kind: "textarea" | "input";
  index: number;
}

/** Visible text fields inside the application dialog (or the page form as fallback). */
async function readFields(page: Page): Promise<{ scopeSel: string; fields: Field[] }> {
  // Wellfound renders several [role=dialog] nodes and the first is empty: pick the one with fields.
  const dialogSel = "[role=dialog]:has(textarea), [role=dialog]:has(input[type=text])";
  const scopeSel = (await page.locator(dialogSel).count()) > 0 ? dialogSel : "form:has(textarea)";
  const fields = await page.evaluate((sel) => {
    const root = document.querySelector(sel);
    if (!root) return [];
    const out: { question: string; kind: "textarea" | "input"; index: number }[] = [];
    const els = Array.from(root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea, input[type=text], input:not([type])"));
    els.forEach((el, index) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const label =
        el.getAttribute("aria-label") ||
        (el.id ? document.querySelector(`label[for="${el.id}"]`)?.textContent : "") ||
        el.closest("label")?.textContent ||
        el.getAttribute("placeholder") ||
        el.parentElement?.previousElementSibling?.textContent ||
        "";
      out.push({ question: label.trim(), kind: el.tagName === "TEXTAREA" ? "textarea" : "input", index });
    });
    return out;
  }, scopeSel);
  return { scopeSel, fields };
}

export function registerApplyTools(server: McpServer, store: Store): void {
  server.registerTool(
    "apply_to_job",
    {
      description:
        "Apply to a Wellfound job. DRY RUN by default: opens the job, finds the Apply form, reports the note and " +
        "screening questions it would send, and sends nothing. Pass confirm=true to submit. Refuses to apply twice " +
        "to the same job and enforces a daily cap. Unanswered screening questions abort the submit and are returned " +
        "so you can add rules to ~/.wellfound-mcp/profile.json.",
      inputSchema: {
        url: z.string().url().describe("https://wellfound.com/jobs/<id>-<slug>"),
        note: z.string().max(2000).optional().describe("message to the hiring team; falls back to default_note in profile.json"),
        confirm: z.boolean().default(false).describe("false = dry run, true = really submit"),
      },
    },
    safe(async ({ url, note, confirm }) => {
      const id = jobIdFromUrl(url);
      if (!id) return fail("not a wellfound.com/jobs/<id> URL");
      if (store.has(id)) return ok({ status: "already_applied", id });

      const profile = loadProfile();
      if (confirm && !canApply(store.countToday(), profile.max_applies_per_day)) {
        return fail(`daily cap of ${profile.max_applies_per_day} applications reached; try tomorrow (UTC)`);
      }
      const message = note ?? profile.default_note ?? "";

      const page = await newPage();
      try {
        await goto(page, url);
        const title = (await page.locator("h1").first().textContent().catch(() => null))?.trim() ?? null;
        const applyBtn = page.getByRole("button", { name: /^apply/i }).first();
        if ((await applyBtn.count()) === 0) {
          const shot = await screenshot(page, "no-apply-button");
          return fail("no Apply button found (closed job, already applied, or not logged in)", { screenshot: shot });
        }
        await sleep(jitterMs(profile.min_delay_ms));
        await applyBtn.click();
        await page.waitForTimeout(1200);

        const { scopeSel, fields } = await readFields(page);
        if (fields.length === 0) {
          const shot = await screenshot(page, "no-form");
          return fail("clicked Apply but found no form fields (external ATS or layout changed)", { screenshot: shot });
        }

        // Every field is a question (often the company's own, e.g. "What interests you about ...?").
        // Answer from profile.json rules first; the first unmatched textarea gets the note.
        let noteUsed = false;
        const plan = fields.map((f) => {
          const a = matchAnswer(f.question, profile.answers);
          if (a !== null) return { ...f, value: a, source: "profile" as const };
          if (f.kind === "textarea" && !noteUsed && message.trim() !== "") {
            noteUsed = true;
            return { ...f, value: message, source: "note" as const };
          }
          return { ...f, value: null, source: "missing" as const };
        });
        const missing = plan.filter((p) => p.source === "missing").map((p) => p.question);

        const summary = {
          id,
          url,
          title,
          note: message,
          fields: plan.map((p) => ({ question: p.question, value: p.value, source: p.source })),
        };

        if (!confirm) {
          return ok({ status: "dry_run", would_submit: missing.length === 0, missing_answers: missing, ...summary });
        }
        if (missing.length > 0) {
          return ok({ status: "needs_input", missing_answers: missing, ...summary });
        }

        const scope = page.locator(scopeSel).first();
        const els = scope.locator("textarea, input[type=text], input:not([type])");
        for (const p of plan) {
          await els.nth(p.index).fill(p.value ?? "");
          await sleep(jitterMs(300));
        }
        await sleep(jitterMs(profile.min_delay_ms));
        await scope.getByRole("button", { name: /^(send|submit|apply)/i }).last().click();
        await page.waitForTimeout(2500);

        const body = (await page.locator("body").innerText()).slice(0, 4000);
        const sent = /application (sent|submitted)|you('| ha)ve applied|^applied$/im.test(body);
        const shot = await screenshot(page, sent ? "submitted" : "unconfirmed");
        if (!sent) {
          return fail("clicked submit but could not confirm the application was sent; check the screenshot", { screenshot: shot });
        }
        store.record({ job_id: id, url, title, company: null, status: "submitted", note: message });
        return ok({ status: "submitted", screenshot: shot, ...summary });
      } finally {
        await page.close().catch(() => undefined);
      }
    }),
  );

  server.registerTool(
    "list_applications",
    {
      description: "List applications this server submitted (local ledger, newest first).",
      inputSchema: { limit: z.number().int().min(1).max(200).default(50) },
    },
    safe(async ({ limit }) => ok({ appliedToday: store.countToday(), applications: store.list(limit) })),
  );
}
