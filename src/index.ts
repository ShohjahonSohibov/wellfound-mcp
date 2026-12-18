#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { closeContext } from "./browser.js";
import { Store } from "./store.js";
import { registerApplyTools } from "./tools/apply.js";
import { registerJobTools } from "./tools/jobs.js";
import { registerProfileTools } from "./tools/profile.js";
import { registerSessionTools } from "./tools/session.js";

const store = new Store();
const server = new McpServer({ name: "wellfound-mcp", version: "0.1.0" });

registerSessionTools(server, store);
registerJobTools(server);
registerApplyTools(server, store);
registerProfileTools(server);

async function shutdown(): Promise<void> {
  await closeContext();
  store.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await server.connect(new StdioServerTransport());
// stdout is the protocol channel; log to stderr only.
console.error("wellfound-mcp ready (stdio)");
