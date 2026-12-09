# EduSpark Claude MCP Server

Status: scaffold / design phase. This service is intentionally separate from the student-facing AI Worker.

## Goal

Expose EduSpark capabilities to Claude through a remote MCP endpoint using Streamable HTTP. Claude connects to the public HTTPS endpoint; secrets remain in Cloudflare Worker secrets and are never sent to the browser or model.

## Deployment target

A dedicated Cloudflare Worker, separate from the existing `bold-dust-6f37` student AI Worker. Proposed service name: `eduspark-mcp`. Proposed endpoint: `https://eduspark-mcp.<account-subdomain>.workers.dev/mcp` (final hostname is set at deployment).

## Architecture

```
Claude custom connector
  -> HTTPS /mcp (Streamable HTTP)
  -> API-key authentication / rate limiting / audit record
  -> tool registry + input validation
  -> EduSpark service adapters
       -> Firestore REST (service account held as Worker secret)
       -> existing Cloudflare Worker APIs (only documented routes)
       -> optional GitHub connector (keep repository access in GitHub's own connector)
```

Do not add MCP routes to the existing student-facing AI Worker until compatibility and regression tests pass. Do not expose Firebase service-account keys, Worker secrets, admin passwords, student tokens, or raw private student records to Claude.

## Capability groups

### Read-only first
- Platform metadata and feature/capability inventory.
- Aggregated student counts and progress summaries, only where a verified backend query exists.
- Course, subject, exam, PYQ and DPP catalogue search.
- Doubt queue summaries and individual doubt retrieval with least-privilege field selection.
- Notification health/configuration summaries, with secrets redacted.
- Audit/activity log search, with sensitive values redacted.

### Explicitly gated writes (later phase)
- Create/update/publish academic content.
- Add/edit questions and exams.
- Draft announcements and notification campaigns.
- Student status changes and staff/role changes.
- Configuration changes.

Write tools must be separate from read tools, require an explicit confirmation parameter, validate role and scope server-side, write an immutable audit event, and use idempotency keys where applicable. Destructive actions (delete, block/unblock, payment/refund, credential changes, mass notifications, maintenance mode) remain disabled until individually approved and tested.

## Authentication and authorization

- Initial Claude connector authentication: dedicated high-entropy API key sent as `Authorization: Bearer <token>`; store only a hash/rotatable secret in Cloudflare, never commit it.
- Never reuse `ADMIN_PASS`, `SUPER_ADMIN_PASS`, `PASS_STAFF`, Telegram tokens, or Gemini keys.
- Apply rate limits, request-size limits, constant-time token comparison, and structured audit logging.
- Map the authenticated connector principal to an explicit permission set. Default is read-only.
- Service-account access bypasses Firestore client rules; therefore every query must enforce server-side allowlists and field minimization. No generic collection/path/query tool.
- No unrestricted SQL/Firestore query tool, arbitrary URL fetch tool, or arbitrary code execution tool.

## Implementation phases

1. Scaffold isolated Worker, MCP Streamable HTTP endpoint, bearer auth, health/capabilities tools, and tests.
2. Add Firestore REST adapter and read-only catalogue/report tools after confirming the actual collection schemas and indexes from the repository.
3. Add per-tool permission policy, audit trail, redaction, rate limiting, and security tests.
4. Add write tools one domain at a time behind explicit confirmation and owner-only authorization.
5. Deploy to a staging Worker; connect Claude; run read-only acceptance tests.
6. Promote only after owner approval. Existing site, Android app, Telegram bot, student AI Worker, and production Firestore rules must remain unchanged during initial rollout.

## Current repository facts reviewed

- Existing student AI Worker entry point: `worker.js`.
- Existing Worker name in `wrangler.toml`: `bold-dust-6f37`.
- Existing project uses Firebase project ID `eduspark-41703`.
- Existing admin authorization and role rules are documented in `docs/ADMIN.md`.
- Existing documented student AI API is `/v1/ask` in `docs/API.md`.
- The existing Worker exposes student AI, admin gate/verify, ImageKit auth, and Telegram webhook routes; it is not currently a general admin data API.

These are repository observations, not a claim about live production state.

## Open prerequisites before connecting real student data

- Confirm the exact Firestore collection/document schemas and the fields that may be exposed.
- Create a dedicated, least-privilege service identity or a constrained backend adapter; do not reuse a broad personal service-account key.
- Decide whether Claude should see identifiable student details. Default: no; aggregate or pseudonymized data only.
- Set up a dedicated Worker and a separate MCP API key.
- Decide which write actions are allowed. Default: none.

## References

- Claude custom remote MCP connectors: https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp
- MCP TypeScript SDK web-standard server: https://github.com/modelcontextprotocol/typescript-sdk
- Cloudflare Workers web-standard MCP handler: https://developers.cloudflare.com/agents/model-context-protocol/
