import { chromium, type BrowserContext, type Page } from "playwright";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { browserDir, ensureDirs, shotsDir } from "./config.js";
import { sleep } from "./guards.js";

let ctx: BrowserContext | null = null;
let ctxHeadless = true;

/** One persistent Chromium profile; your login lives in it, on your machine only. */
export async function getContext(headless = true): Promise<BrowserContext> {
  if (ctx && ctxHeadless === headless) return ctx;
  await closeContext();
  ensureDirs();
  ctx = await chromium.launchPersistentContext(browserDir, {
    headless,
    // WELLFOUND_BROWSER_CHANNEL=chrome uses your installed Google Chrome instead of Playwright's Chromium.
    channel: process.env.WELLFOUND_BROWSER_CHANNEL || undefined,
    viewport: { width: 1280, height: 900 },
  });
  ctxHeadless = headless;
  return ctx;
}

export async function closeContext(): Promise<void> {
  if (ctx) {
    await ctx.close().catch(() => undefined);
    ctx = null;
  }
}

export async function newPage(): Promise<Page> {
  const c = await getContext(true);
  return c.newPage();
}

export function isChallenge(title: string, url: string): boolean {
  return /just a moment|attention required|verify you are human/i.test(title) || /\/cdn-cgi\//.test(url);
}

export async function goto(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
  const title = await page.title();
  if (isChallenge(title, page.url())) {
    throw new Error("Cloudflare challenge. Run wellfound_login to pass it in a visible browser.");
  }
}

export async function screenshot(page: Page, label: string): Promise<string> {
  const file = join(shotsDir, `${Date.now()}-${label.replace(/[^a-z0-9_-]/gi, "")}.png`);
  await page.screenshot({ path: file, fullPage: true }).catch(() => undefined);
  return file;
}

/** Logged in when /login redirects away from the login page. */
export async function isLoggedIn(): Promise<boolean> {
  const page = await newPage();
  try {
    await goto(page, "https://wellfound.com/login");
    return !/\/login|\/sign_in|\/signup/.test(new URL(page.url()).pathname);
  } finally {
    await page.close().catch(() => undefined);
  }
}

/** Opens a visible browser so you can log in and pass CAPTCHA/2FA yourself. */
export async function interactiveLogin(waitSeconds: number): Promise<boolean> {
  const c = await getContext(false);
  const page = await c.newPage();
  await page.goto("https://wellfound.com/login", { waitUntil: "domcontentloaded" });
  await page.bringToFront().catch(() => undefined);
  const deadline = Date.now() + waitSeconds * 1000;
  let ok = false;
  while (Date.now() < deadline) {
    await sleep(2000);
    try {
      const path = new URL(page.url()).pathname;
      if (!/\/login|\/sign_in|\/signup|cdn-cgi/.test(path) && !isChallenge(await page.title(), page.url())) {
        ok = true;
        break;
      }
    } catch {
      /* page closed by user */
      break;
    }
  }
  await closeContext(); // flush cookies to disk, back to headless next call
  return ok;
}

export async function wipeSession(): Promise<void> {
  await closeContext();
  rmSync(browserDir, { recursive: true, force: true });
}
