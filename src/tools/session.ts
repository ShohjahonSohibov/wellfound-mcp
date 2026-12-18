import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { interactiveLogin, isLoggedIn, wipeSession } from "../browser.js";
import { dataDir, loadProfile, profilePath } from "../config.js";
import type { Store } from "../store.js";
import { ok, safe } from "./util.js";

export function registerSessionTools(server: McpServer, store: Store): void {
  server.registerTool(
    "wellfound_login",
    {
      description:
        "Opens a visible browser window on this machine. Log in to Wellfound yourself (CAPTCHA and 2FA included); " +
        "the session is saved in a local browser profile. No password is ever passed through the model.",
      inputSchema: { wait_seconds: z.number().int().min(30).max(600).default(180) },
    },
    safe(async ({ wait_seconds }) => {
      const loggedIn = await interactiveLogin(wait_seconds);
      return ok({ loggedIn, hint: loggedIn ? "session saved" : "timed out before login finished" });
    }),
  );

  server.registerTool(
    "wellfound_status",
    {
      description: "Report login state, today's application count vs cap, and whether profile.json is set up.",
      inputSchema: {},
    },
    safe(async () => {
      const profile = loadProfile();
      return ok({
        loggedIn: await isLoggedIn(),
        appliedToday: store.countToday(),
        dailyCap: profile.max_applies_per_day,
        profileFile: profilePath,
        hasResumePath: Boolean(profile.resume_path),
        hasDefaultNote: Boolean(profile.default_note),
        answerRules: Object.keys(profile.answers).length,
        dataDir,
      });
    }),
  );

  server.registerTool(
    "wellfound_logout",
    {
      description: "Delete the saved browser session (cookies) from this machine. The application ledger is kept.",
      inputSchema: {},
    },
    safe(async () => {
      await wipeSession();
      return ok({ status: "session_deleted" });
    }),
  );
}
