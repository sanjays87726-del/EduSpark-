import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

interface Env {
  MCP_API_TOKEN?: string;
}

const SERVER_VERSION = "0.1.0";
const REPOSITORY = "sanjays87726-del/EduSpark-";

async function constantTimeTokenMatch(received: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(received)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const left = new Uint8Array(a);
  const right = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

const mcpHandler = createMcpHandler(() => {
  const server = new McpServer(
    { name: "eduspark-mcp", version: SERVER_VERSION },
    { capabilities: { tools: {} } },
  );

  server.registerTool(
    "eduspark_get_platform_overview",
    {
      description:
        "Returns repository-verified, non-sensitive EduSpark platform architecture and integration status. It does not query live production systems or expose student data.",
      inputSchema: z.object({}),
    },
    async () => ({
      content: [{
        type: "text",
        text: JSON.stringify({
          product: "EduSpark",
          website: "https://eduspark.live",
          repository: REPOSITORY,
          integration: {
            name: "EduSpark Claude MCP",
            stage: "scaffold",
            liveBackendConnected: false,
            writeActionsEnabled: false,
          },
          knownComponents: [
            "Student-facing web/PWA",
            "Android app",
            "Firebase Authentication and Firestore",
            "Cloudflare student AI and Telegram Worker",
            "Telegram bot",
            "Admin panel",
          ],
          plannedToolDomains: [
            "Academic catalogue: courses, subjects, notes, PYQs, DPP, questions, exams",
            "Student insights: aggregate-only by default",
            "Doubts and support queue",
            "Notifications and announcements",
            "Admin reports and audit summaries",
            "Controlled content-management actions (future, approval-gated)",
          ],
          safety: {
            defaultPermission: "read-only",
            identifiableStudentData: "not exposed",
            destructiveActions: "disabled",
            productionChanges: "not performed",
          },
        }, null, 2),
      }],
    }),
  );

  server.registerTool(
    "eduspark_get_integration_checklist",
    {
      description:
        "Returns the remaining setup prerequisites for connecting Claude to EduSpark safely.",
      inputSchema: z.object({}),
    },
    async () => ({
      content: [{
        type: "text",
        text: [
          "1. Deploy this dedicated Worker to a staging hostname.",
          "2. Set a unique high-entropy MCP_API_TOKEN using Wrangler secrets.",
          "3. Add the remote MCP URL in Claude: Customize > Connectors > Add custom connector.",
          "4. Authenticate with the dedicated bearer token; never reuse EduSpark admin passwords or existing Worker secrets.",
          "5. Verify the read-only overview tools.",
          "6. Review actual Firestore schemas and define an explicit collection/field allowlist before enabling data tools.",
          "7. Add read-only data tools and security tests before considering any write tools.",
          "8. Keep the existing student AI Worker and production services unchanged during staging.",
        ].join("\n"),
      }],
    }),
  );

  return server;
});

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health" && request.method === "GET") {
      return Response.json({
        service: "eduspark-mcp",
        version: SERVER_VERSION,
        status: "scaffold",
        mcpPath: "/mcp",
      }, { headers: { "Cache-Control": "no-store" } });
    }

    if (url.pathname !== "/mcp") {
      return new Response("Not found", { status: 404 });
    }

    if (!env.MCP_API_TOKEN) {
      return new Response("MCP authentication is not configured", { status: 503 });
    }

    const authorization = request.headers.get("Authorization") || "";
    const match = /^Bearer\s+(.+)$/i.exec(authorization);
    if (!match || !(await constantTimeTokenMatch(match[1], env.MCP_API_TOKEN))) {
      return new Response("Unauthorized", {
        status: 401,
        headers: {
          "WWW-Authenticate": 'Bearer realm="EduSpark MCP"',
          "Cache-Control": "no-store",
        },
      });
    }

    if (!["GET", "POST", "DELETE"].includes(request.method)) {
      return new Response("Method not allowed", { status: 405 });
    }

    return mcpHandler.fetch(request);
  },
};
