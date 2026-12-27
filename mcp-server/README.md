# EduSpark Claude MCP Server

Owner-only, read-only first integration between Claude and EduSpark. This is a separate Cloudflare Worker; it does not modify the existing student AI/Telegram Worker or the live website.

## Current implementation

MCP server version: `0.2.0`

Remote endpoint after deployment: `https://<your-worker-host>/mcp`

Health endpoint: `https://<your-worker-host>/health`

### Available tools

| Tool | Access | Data returned |
|---|---|---|
| `eduspark_get_platform_overview` | No Firestore query | Architecture and security policy |
| `eduspark_get_data_summary` | Read-only aggregate | Counts for approved collections; pending doubts count |
| `eduspark_search_academic_catalog` | Read-only | Published `content`, `quizzes`, `pyq` safe fields |
| `eduspark_get_public_app_config` | Read-only | Explicitly allowlisted fields from `_config/app` |

The catalogue search currently scans at most 100 documents per call and reports this limit. It is a first implementation, not a claim of exhaustive search. It does not return full quiz question bodies.

### Owner-only policy

- One dedicated high-entropy `MCP_API_TOKEN` is the owner credential. Anyone holding it can use the enabled read tools; keep it private and rotate it if exposed.
- No staff, teacher, student, or anonymous access.
- Do not reuse `ADMIN_PASS`, `SUPER_ADMIN_PASS`, `PASS_STAFF`, Firebase client keys, Telegram tokens, or Gemini keys as the MCP token.
- The Firestore service-account credential is a separate Cloudflare secret.
- Create a dedicated Google service account in project `eduspark-41703` and grant only the **Cloud Datastore Viewer** role. Do not use an owner/editor/service-agent credential.
- This service account bypasses Firestore client security rules through Google IAM. The MCP code therefore uses hard-coded collection allowlists and safe field projections. Never add a generic collection/path/query tool.
- Student records are never returned. The summary tool returns aggregate counts only; it does not expose names, emails, UIDs, device IDs, or FCM tokens.
- No Firestore writes, notification sends, blocking, payment actions, staff/role edits, deletes, or maintenance changes are implemented.
- Never log bearer tokens, OAuth access tokens, private keys, or document contents.

## Architecture

```
Claude custom remote connector
  -> HTTPS Streamable HTTP /mcp
  -> Host/Origin validation + constant-time bearer-token check
  -> MCP tool allowlist
  -> Google service-account JWT (Worker secret)
  -> Firestore REST API (Cloud Datastore Viewer)
  -> explicit field projection / aggregate-only student metrics
```

## Setup and staging deployment

Run these commands from `mcp-server/`.

1. Install dependencies and type-check:

   ```sh
   npm install
   npm run typecheck
   ```

2. Create a dedicated service account in Google Cloud project `eduspark-41703`. Grant it **Cloud Datastore Viewer** only. Download its JSON key securely; do not commit the JSON file, paste it into chat, or add it to GitHub.

3. Generate a unique owner token locally:

   ```sh
   openssl rand -base64 48
   ```

4. Add the two secrets to the dedicated Cloudflare Worker:

   ```sh
   npx wrangler secret put MCP_API_TOKEN
   npx wrangler secret put FIRESTORE_SERVICE_ACCOUNT_JSON
   ```

   Paste the generated owner token for the first secret and the complete service-account JSON for the second. Do not put either value in `wrangler.toml`, source code, GitHub Actions variables, or this repository.

5. Deploy only this Worker:

   ```sh
   npx wrangler deploy
   ```

   This deploys the separate `eduspark-mcp` service. It does not deploy or change the existing `bold-dust-6f37` Worker.

6. Verify `/health` reports `configured`. Then add a Claude custom connector using the deployed `/mcp` URL and bearer authentication with `MCP_API_TOKEN`.

7. Test the four tools. Confirm that no tool can list student documents or perform writes.

## Security and operational notes

- Keep the MCP token only in Claude's connector authentication configuration and the Cloudflare Worker secret store.
- Rotate `MCP_API_TOKEN` by updating the Cloudflare secret and Claude connector together.
- Configure Cloudflare rate limiting for `/mcp` before broad use. This first version does not include a durable per-minute rate counter.
- Cloudflare Worker logs currently record request time and path only; persistent Firestore audit records are not yet implemented.
- Service-account OAuth access tokens are cached in Worker isolate memory and are never returned by a tool.
- The endpoint validates Host and any supplied Origin against its own host. Use the Cloudflare-provided workers.dev hostname or configure a custom hostname before adding it to Claude.
- Do not expose identifiable student records or enable writes without a separate security review, explicit field-level policy, audit trail, and owner approval.

## Next implementation phases

1. Add pagination and indexed filters to catalogue search, using observed Firestore schema and query indexes.
2. Add safe read-only summaries for doubts, notifications, activity logs, and academic reports.
3. Add durable audit events and rate limiting.
4. Add write tools one domain at a time with explicit confirmation and server-side owner authorization. Destructive or high-impact actions stay disabled unless separately approved.

## Repository facts reviewed

- Firebase project ID: `eduspark-41703`.
- Existing student-facing Worker: `bold-dust-6f37`.
- Existing Firestore rules allow public reads for selected academic collections and restrict student records.
- Admin documentation lists `content`, `quizzes`, `pyq`, `students`, `doubts`, `notificationQueue`, `adminLogs`, and `_config` usage.

These are repository observations, not live production health checks.
