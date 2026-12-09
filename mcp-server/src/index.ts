import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface Env {
  MCP_API_TOKEN?: string;
  FIRESTORE_SERVICE_ACCOUNT_JSON?: string;
}

const SERVER_VERSION = "0.2.0";
const PROJECT_ID = "eduspark-41703";
const REPOSITORY = "sanjays87726-del/EduSpark-";
const GOOGLE_SCOPE = "https://www.googleapis.com/auth/datastore";
const MAX_LIST_PAGE = 100;
const ALLOWED_COLLECTIONS = new Set(["content", "quizzes", "pyq"]);
const SAFE_CATALOG_FIELDS = [
  "title", "board", "subject", "type", "chapter", "topic", "year",
  "examType", "date", "published", "link", "id"
] as const;

let cachedGoogleToken: { token: string; expiresAt: number } | null = null;

function base64Url(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function pemToBytes(pem: string): ArrayBuffer {
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const binary = atob(body);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0)).buffer as ArrayBuffer;
}

async function getGoogleAccessToken(env: Env): Promise<string> {
  if (cachedGoogleToken && cachedGoogleToken.expiresAt > Date.now() + 60_000) {
    return cachedGoogleToken.token;
  }
  if (!env.FIRESTORE_SERVICE_ACCOUNT_JSON) {
    throw new Error("Firestore service credentials are not configured.");
  }

  let account: ServiceAccount;
  try {
    account = JSON.parse(env.FIRESTORE_SERVICE_ACCOUNT_JSON) as ServiceAccount;
  } catch {
    throw new Error("Firestore service credentials are invalid JSON.");
  }
  if (!account.client_email || !account.private_key) {
    throw new Error("Firestore service credentials are missing required fields.");
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(JSON.stringify({
    iss: account.client_email,
    scope: GOOGLE_SCOPE,
    aud: account.token_uri || "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = header + "." + claims;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToBytes(account.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned),
  ));
  const assertion = unsigned + "." + base64Url(signature);

  const response = await fetch(account.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!response.ok) {
    console.error("Google OAuth token exchange failed", response.status);
    throw new Error("Could not authenticate with Google Firestore.");
  }
  const tokenData = await response.json() as { access_token?: string; expires_in?: number };
  if (!tokenData.access_token) throw new Error("Google did not return an access token.");
  cachedGoogleToken = {
    token: tokenData.access_token,
    expiresAt: Date.now() + (Number(tokenData.expires_in || 3600) * 1000),
  };
  return tokenData.access_token;
}

function decodeFirestoreValue(value: any): any {
  if (!value || typeof value !== "object") return null;
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("booleanValue" in value) return value.booleanValue;
  if ("timestampValue" in value) return value.timestampValue;
  if ("nullValue" in value) return null;
  if ("referenceValue" in value) return "[reference]";
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(decodeFirestoreValue);
  if ("mapValue" in value) return decodeFirestoreFields(value.mapValue.fields || {});
  return null;
}

function decodeFirestoreFields(fields: Record<string, any>): Record<string, any> {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeFirestoreValue(value)]));
}

async function firestoreFetch(env: Env, path: string, init: RequestInit = {}): Promise<any> {
  const token = await getGoogleAccessToken(env);
  const response = await fetch(
    "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID + "/databases/(default)/documents" + path,
    {
      ...init,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        ...(init.headers || {}),
      },
    },
  );
  if (!response.ok) {
    console.error("Firestore API request failed", response.status, path.split("?")[0]);
    throw new Error("Firestore read failed. Check the service account's read-only IAM permission and database access.");
  }
  return response.json();
}

async function countCollection(env: Env, collection: string, status?: { field: string; value: string }): Promise<number> {
  const structuredQuery: Record<string, any> = { from: [{ collectionId: collection }] };
  if (status) {
    structuredQuery.where = {
      fieldFilter: {
        field: { fieldPath: status.field },
        op: "EQUAL",
        value: { stringValue: status.value },
      },
    };
  }
  const result = await firestoreFetch(env, ":runAggregationQuery", {
    method: "POST",
    body: JSON.stringify({
      structuredAggregationQuery: {
        structuredQuery,
        aggregations: [{ count: {}, alias: "total" }],
      },
    }),
  });
  const first = Array.isArray(result) ? result.find((item: any) => item.result?.aggregateFields?.total) : null;
  return Number(first?.result?.aggregateFields?.total?.integerValue || 0);
}

function safeCatalogDocument(collection: string, id: string, fields: Record<string, any>) {
  const safe: Record<string, any> = { id };
  for (const field of SAFE_CATALOG_FIELDS) {
    if (field !== "id" && fields[field] !== undefined) safe[field] = fields[field];
  }
  if (collection === "quizzes") {
    const questions = Array.isArray(fields.questions) ? fields.questions : [];
    const sections = Array.isArray(fields.sections) ? fields.sections : [];
    safe.questionCount = fields.sectional
      ? sections.reduce((sum: number, section: any) => sum + (Array.isArray(section?.questions) ? section.questions.length : 0), 0)
      : questions.length;
    delete safe.link;
    delete safe.chapter;
    delete safe.topic;
  }
  return safe;
}

async function searchCatalog(
  env: Env,
  input: { collection: "content" | "quizzes" | "pyq"; query?: string; board?: string; subject?: string; limit: number },
) {
  if (!ALLOWED_COLLECTIONS.has(input.collection)) throw new Error("Collection is not allowlisted.");
  const page = await firestoreFetch(env, "/" + input.collection + "?pageSize=" + MAX_LIST_PAGE);
  const query = (input.query || "").trim().toLocaleLowerCase();
  const board = (input.board || "").trim().toLocaleLowerCase();
  const subject = (input.subject || "").trim().toLocaleLowerCase();
  const docs = (page.documents || []).map((doc: any) => {
    const id = String(doc.name || "").split("/").pop() || "";
    const fields = decodeFirestoreFields(doc.fields || {});
    return { id, fields };
  }).filter(({ fields }: any) => {
    if (fields.published === false) return false;
    if (board && String(fields.board || "").toLocaleLowerCase() !== board) return false;
    if (subject && String(fields.subject || "").toLocaleLowerCase() !== subject) return false;
    if (query) {
      const searchable = [fields.title, fields.board, fields.subject, fields.type, fields.chapter, fields.topic, fields.examType, fields.year]
        .filter((item) => item !== undefined && item !== null).join(" ").toLocaleLowerCase();
      if (!searchable.includes(query)) return false;
    }
    return true;
  }).slice(0, input.limit);
  return {
    collection: input.collection,
    returned: docs.length,
    scanned: (page.documents || []).length,
    scanLimit: MAX_LIST_PAGE,
    hasMore: Boolean(page.nextPageToken),
    documents: docs.map(({ id, fields }: any) => safeCatalogDocument(input.collection, id, fields)),
    note: "Only published records are returned. This first read-only release scans at most 100 documents per call; it does not claim to be a complete catalogue search.",
  };
}

function textResult(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] };
}

function createServer(env: Env) {
  const server = new McpServer({ name: "eduspark-mcp", version: SERVER_VERSION });

  server.registerTool(
    "eduspark_get_platform_overview",
    {
      description: "Returns the EduSpark architecture and current MCP integration state. Repository facts only; no live production health claims.",
      inputSchema: z.object({}),
    },
    async () => textResult({
      product: "EduSpark",
      website: "https://eduspark.live",
      repository: REPOSITORY,
      integration: { version: SERVER_VERSION, stage: "owner-only read-only data phase", writeActionsEnabled: false },
      backend: { projectId: PROJECT_ID, firestoreConnectedWhenConfigured: true },
      ownerPolicy: "One dedicated MCP bearer token. No staff, teacher, student, or public access.",
      dataProtection: {
        studentRecords: "Aggregate counts only",
        directIdentifiers: "Not exposed",
        catalogFields: "Explicit allowlist only",
        writes: "Disabled",
      },
    }),
  );

  server.registerTool(
    "eduspark_get_data_summary",
    {
      description: "Reads aggregate document counts from approved EduSpark Firestore collections. Never returns student records or identifiers.",
      inputSchema: z.object({}),
    },
    async () => {
      try {
        const collections = ["students", "content", "quizzes", "pyq", "doubts", "notificationQueue", "adminLogs"];
        const counts = await Promise.all(collections.map(async (collection) => ({
          collection,
          documents: await countCollection(env, collection),
        })));
        const pendingDoubts = await countCollection(env, "doubts", { field: "status", value: "pending" });
        return textResult({
          project: PROJECT_ID,
          counts,
          pendingDoubts,
          privacy: "Aggregate counts only; no document contents, names, emails, UIDs, or device tokens are returned.",
        });
      } catch (error) {
        return textResult({ error: error instanceof Error ? error.message : "Firestore summary failed." });
      }
    },
  );

  server.registerTool(
    "eduspark_search_academic_catalog",
    {
      description: "Searches published EduSpark content, quizzes, or PYQ catalogue records using a strict safe-field allowlist. Does not return student data or full quiz question text.",
      inputSchema: z.object({
        collection: z.enum(["content", "quizzes", "pyq"]),
        query: z.string().max(100).optional(),
        board: z.string().max(40).optional(),
        subject: z.string().max(100).optional(),
        limit: z.number().int().min(1).max(30).default(10),
      }),
    },
    async (input) => {
      try {
        return textResult(await searchCatalog(env, input));
      } catch (error) {
        return textResult({ error: error instanceof Error ? error.message : "Catalogue search failed." });
      }
    },
  );

  server.registerTool(
    "eduspark_get_public_app_config",
    {
      description: "Reads the public-safe fields of _config/app. Secret values and internal audit metadata are never returned.",
      inputSchema: z.object({}),
    },
    async () => {
      try {
        const doc = await firestoreFetch(env, "/_config/app");
        const fields = decodeFirestoreFields(doc.fields || {});
        const allowed = [
          "appName", "website", "contactEmail", "privacyUrl", "termsUrl",
          "minVersion", "updateMessage", "maintenance", "announcement",
        ];
        const config: Record<string, any> = {};
        for (const field of allowed) {
          if (fields[field] !== undefined) config[field] = fields[field];
        }
        return textResult({ document: "_config/app", config, redaction: "updatedBy, tokens, credentials, and unlisted fields omitted." });
      } catch (error) {
        return textResult({ error: error instanceof Error ? error.message : "App config read failed." });
      }
    },
  );

  return server;
}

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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

    if (url.pathname === "/health" && request.method === "GET") {
      return Response.json({
        service: "eduspark-mcp",
        version: SERVER_VERSION,
        status: env.MCP_API_TOKEN && env.FIRESTORE_SERVICE_ACCOUNT_JSON ? "configured" : "awaiting-secrets",
        mcpPath: "/mcp",
      }, { headers });
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404, headers });
    if (!["GET", "POST", "DELETE"].includes(request.method)) {
      return new Response("Method not allowed", { status: 405, headers });
    }

    // Host and Origin checks mitigate DNS-rebinding/browser-origin attacks.
    const host = request.headers.get("Host");
    if (host && host.toLowerCase() !== url.host.toLowerCase()) {
      return new Response("Invalid host", { status: 403, headers });
    }
    const origin = request.headers.get("Origin");
    if (origin) {
      try {
        if (new URL(origin).host.toLowerCase() !== url.host.toLowerCase()) {
          return new Response("Origin not allowed", { status: 403, headers });
        }
      } catch {
        return new Response("Invalid origin", { status: 403, headers });
      }
    }

    if (!env.MCP_API_TOKEN) {
      return new Response("MCP owner authentication is not configured", { status: 503, headers });
    }
    const authorization = request.headers.get("Authorization") || "";
    const match = /^Bearer\s+(.+)$/i.exec(authorization);
    if (!match || !(await constantTimeTokenMatch(match[1], env.MCP_API_TOKEN))) {
      return new Response("Unauthorized", {
        status: 401,
        headers: { ...headers, "WWW-Authenticate": 'Bearer realm="EduSpark MCP"' },
      });
    }
    if (!env.FIRESTORE_SERVICE_ACCOUNT_JSON) {
      return new Response("Firestore read-only credentials are not configured", { status: 503, headers });
    }
    const contentLength = Number(request.headers.get("Content-Length") || 0);
    if (contentLength > 1024 * 1024) {
      return new Response("Request too large", { status: 413, headers });
    }

    console.log(JSON.stringify({
      event: "mcp_request",
      path: "/mcp",
      method: request.method,
      at: new Date().toISOString(),
    }));
    return createMcpHandler(() => createServer(env)).fetch(request);
  },
};
