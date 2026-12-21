# wellfound-mcp

A local [MCP](https://modelcontextprotocol.io) server for **job seekers on Wellfound**: search jobs, apply, keep a ledger of what you applied to, and update your profile and resume. Works with Claude Desktop, Claude Code, Cursor and any MCP client that supports stdio.

> **Status: experimental (v0.1).** Wellfound has no public API, so this drives a real Chromium browser with Playwright.
>
> | Part | Status |
> |---|---|
> | `search_jobs`, `get_job` | Verified against live pages (Dec 2026) |
> | `apply_to_job` form detection (dry run) | Selectors checked against the real application modal. The same modal flow was run by hand in a logged-in browser (submit shows **Scheduled** with a ~5 min Undo, then Pending); **the server's own submit path has not been run**. Forms with radio buttons, selects or relocation/location blocks are not handled: the tool aborts and reports them instead of guessing |
> | `update_profile`, `upload_resume` | Dry-run selectors checked against the live pages (bio and "what I've built" textareas; the Resume / CV page input). **Saving and uploading have not been run**, and the profile page shows no Save button until text changes, so the save step is unconfirmed |
> | Guards and ledger | Unit-tested |
>
> Expect selectors to need fixing as Wellfound changes its frontend. Issues and PRs welcome.

## Why it is built this way

- **Runs on your machine over stdio.** Your session lives in a local browser profile (`~/.wellfound-mcp/browser-profile`). No cookie goes in a URL, no server holds your login.
- **You log in yourself.** `wellfound_login` opens a visible browser; you type the password and solve CAPTCHA/2FA. Credentials never pass through the model.
- **Apply is a dry run by default.** `apply_to_job` shows the note and screening answers it would send. Nothing is submitted until you pass `confirm: true`.
- **Guards:** never applies twice to one job (local SQLite ledger), a daily cap (default 10), random delays between actions, unanswered screening questions abort the submit.

## Tools

| Tool | What it does | Writes to Wellfound? |
|---|---|---|
| `wellfound_login` | Visible browser for you to sign in | no |
| `wellfound_status` | Login state, applications today vs cap, profile.json check | no |
| `wellfound_logout` | Deletes the saved browser session | no |
| `search_jobs` | Role, location, remote filters | no |
| `get_job` | Full description, Apply button present? | no |
| `apply_to_job` | Dry run, or submit with `confirm: true` | only with confirm |
| `list_applications` | Local ledger of what was submitted | no |
| `update_profile` (experimental) | `bio` (max 160) and `what_ive_built` (max 1000) | only with confirm |
| `upload_resume` (experimental) | .pdf/.doc/.docx/.txt up to 10 MB; **replaces** your current resume | only with confirm |

## Install

Requires Node 22.5+ (uses the built-in `node:sqlite`).

```bash
git clone https://github.com/ShohjahonSohibov/wellfound-mcp.git
cd wellfound-mcp
npm install
npx playwright install chromium
npm run build
```

Add to your MCP client:

```json
{
  "mcpServers": {
    "wellfound": {
      "command": "node",
      "args": ["/absolute/path/to/wellfound-mcp/dist/index.js"]
    }
  }
}
```

Then ask your assistant to run `wellfound_login` once.

## Your standing answers: `~/.wellfound-mcp/profile.json`

```json
{
  "resume_path": "/Users/me/Documents/cv.pdf",
  "default_note": "Hi, I'm a backend engineer with 5 years of .NET and Go...",
  "max_applies_per_day": 10,
  "min_delay_ms": 2500,
  "answers": {
    "notice period": "2 weeks",
    "salary|compensation": "$90k",
    "work authori[sz]ation|visa": "I am authorised to work in ..."
  }
}
```

Each key in `answers` is a case-insensitive regex matched against the screening question text. First match wins. A question with no match stops the submit and is returned to you.

## Environment

| Variable | Default | Purpose |
|---|---|---|
| `WELLFOUND_MCP_HOME` | `~/.wellfound-mcp` | browser profile, ledger, screenshots, profile.json |
| `WELLFOUND_PROFILE_URL` | `https://wellfound.com/profile/edit` | page used by `update_profile` |
| `WELLFOUND_RESUME_URL` | `https://wellfound.com/profile/edit/resume` | page used by `upload_resume` |

## Risks, read before use

- **Terms of service.** Automating a logged-in Wellfound account may violate their terms and can get the account limited or banned. Use the dry run, keep the cap low, and consider a test account first. You are responsible for how you use this.
- **Fragility.** Any frontend change on wellfound.com can break the selectors. Failed steps save a screenshot to `~/.wellfound-mcp/screenshots/`.
- **Prompt injection.** Job descriptions are untrusted text read by your model. Keep `confirm` under your control and review dry runs before confirming.
- **Not affiliated** with Wellfound or AngelList.

## Development

```bash
npm test    # typecheck + unit tests (guards, ledger)
```

## License

MIT, see [LICENSE](LICENSE). Design credits in [NOTICE](NOTICE).
