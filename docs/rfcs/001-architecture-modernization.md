# RFC 001: Architecture Modernization

**Status:** Draft
**Date:** 2026-03-26
**Author:** hisgarden fork

## Context

MusicBrainz Server is a 20+ year old Perl/Catalyst application serving the
world's largest open music metadata database. This RFC evaluates modernization
options for the fork at `util/musicbrainz-server/`.

### Current Architecture

```
Browser → Catalyst (Perl 5.38+) → PostgreSQL 16+
            ├── 55 Controllers (Moose roles)
            ├── 108 Data modules (raw SQL via DBI)
            ├── 236 Edit types
            └── React 18 SSR via Node.js/Bun renderer
```

**Strengths:** Excellent Moose role composition (38 Data roles, 29 Controller
roles), robust edit voting system, comprehensive test suite (350+ unit, 69
Selenium, 31 pgTAP).

**Weaknesses:** Perl/Catalyst shrinking talent pool, raw SQL (no query builder),
dual template system (TT2 + React), Flow type system (abandoned by Meta).

## R6.1: API Layer Extraction

### Problem

WS v2 API (`/ws/2/`) is the most performance-sensitive and most-consumed
surface. Currently served by 21 Catalyst controllers inheriting from
`ControllerBase::WS::2`. Response serialization is in Perl
(`WebService::JSONSerializer`, `WebService::XMLSerializer`).

### Options

| Option | Language | Framework | Pros | Cons |
|--------|----------|-----------|------|------|
| **A. Keep Catalyst** | Perl | Catalyst | No migration cost | Performance ceiling, talent pool |
| **B. Axum** | Rust | axum | 10-100x throughput, memory safe | Steep learning curve, slow iteration |
| **C. Hono on Bun** | TypeScript | hono | Fast (Bun runtime), JS ecosystem, type-safe | Less mature than Catalyst, new dependency |
| **D. Go net/http** | Go | stdlib | Simple, fast, good concurrency | Manual serialization, no ORM |

### Recommendation

**Option C (Hono on Bun)** for incremental extraction.

Rationale:
- Bun is already in the stack (bun-build.mjs, bun test, Docker image)
- Hono is a lightweight web framework (~14KB) with Bun-native performance
- TypeScript enables gradual typing (replacing Flow)
- Can share the OpenAPI spec (`docs/api/openapi.yaml`) for validation
- Read-only API endpoints can be extracted one-at-a-time behind a reverse proxy

### Migration Strategy

```
Phase 1: Proxy split
  Caddy → /ws/2/artist/* → Hono (Bun)
  Caddy → /* → Catalyst (Perl)

Phase 2: Expand coverage
  Move /ws/2/release, /recording, /work to Hono

Phase 3: Evaluate web UI
  Consider Catalyst for admin/edit only, Hono for everything else
```

### Not Recommended

- Full rewrite (too risky, too slow)
- Axum (Rust learning curve doesn't justify the gain for <100 RPS family use)

## R6.2: OpenAPI Spec Expansion

### Current State

`docs/api/openapi.yaml` covers Artist, Release, Recording (lookup + search).
6 paths, 19 schemas, 608 lines.

### Plan

1. Add remaining 18 entities (Label, Work, Event, etc.)
2. Add browse endpoints (by linked entity)
3. Add POST/PUT endpoints for edit submission
4. Use `openapi-typescript` to generate TypeScript types from spec
5. Add response validation middleware in Hono

### Benefit

- Contract tests validate Perl and Hono implementations produce identical output
- TypeScript types generated from spec, not hand-written
- API documentation auto-generated

## R6.3: Query Builder Evaluation

### Problem

108 Data modules use raw SQL via DBI. Column lists, joins, and WHERE clauses
are hand-written. The `_build_columns()` and `_column_mapping()` Template Method
pattern is well-structured but typo-prone.

### Options

| Option | Perl Module | Pros | Cons |
|--------|-------------|------|------|
| **A. Keep raw SQL** | DBI | No migration, full control | Typo-prone, no compile-time checks |
| **B. DBIx::Class** | DBIx::Class | Full ORM, relationship mapping | Heavy, performance overhead, large migration |
| **C. SQL::Abstract** | SQL::Abstract | Lightweight query builder | No relationship mapping |
| **D. SQL::Maker** | SQL::Maker | Minimal, fast | Less community support |

### Recommendation

**Option A (Keep raw SQL)** with the `CoreEntity` meta-role (already implemented).

Rationale:
- The raw SQL is already well-structured via Template Method pattern
- `CoreEntity` eliminates the role composition boilerplate
- `_get_by_keys()` in Entity.pm centralizes the most common query pattern
- A full ORM migration (108 modules) is high-risk/low-reward for a fork
- If the API layer moves to Hono/TypeScript (R6.1), the Perl Data layer
  becomes less relevant over time

### If Reconsidered

SQL::Abstract is the best fit — lightweight, composes with existing DBI code,
doesn't require a full ORM migration. Could be introduced per-module.

## R6.4: SSR Unification

### Problem

Two template systems:
- Template Toolkit (TT2) — server-side Perl templates in `root/**/*.tt`
- React 18 — server-side rendered via Node.js/Bun process (`root/server.mjs`)

The TT2 templates are legacy and being gradually replaced by React components.
New pages are React-only.

### Recommendation

**Continue the existing migration path** — React SSR via Bun replaces TT2.

The `start_renderer.pl` already prefers Bun over Node for the SSR process.
No architectural change needed — just continued conversion of remaining TT2
templates to React components.

### Acceleration

Once R1.5 Phase B (Flow → TypeScript) completes, React components can be
written in TypeScript with full IDE support, making the TT2 → React migration
faster and safer.

## R6.5: Kubernetes Evaluation

### Problem

Current deployment uses Docker Compose via OrbStack. Total resource usage
~2.4GB (down from ~10.5GB upstream via OWASP hardening). Is k8s worth it
for <4 users?

### Assessment

| Factor | Docker Compose | Kubernetes |
|--------|---------------|------------|
| Complexity | Low (1 compose file) | High (manifests, helm, RBAC) |
| Resource overhead | ~50MB (OrbStack) | ~300-500MB (control plane) |
| Autoscaling | Manual | Built-in HPA |
| Health management | Compose healthchecks | Liveness/readiness probes |
| Secret management | Docker secrets | k8s Secrets + external-secrets |
| Networking | Bridge + internal | CNI, NetworkPolicy, Ingress |

### Recommendation

**Stay with Docker Compose** for family use (<4 users).

Rationale:
- k8s control plane overhead (300-500MB) exceeds the benefit for <4 users
- OrbStack already provides excellent resource management on macOS
- Docker Compose healthchecks + Uptime Kuma cover monitoring needs
- The OWASP-hardened compose overlay already implements network segmentation,
  capability dropping, and resource limits

### When to Reconsider

- If serving >50 concurrent users
- If deploying to a cloud provider where managed k8s is free (GKE Autopilot)
- If multi-node deployment becomes necessary

## Summary

| Item | Decision | Effort |
|------|----------|--------|
| R6.1 API extraction | Hono on Bun, incremental | Medium (per-entity) |
| R6.2 OpenAPI expansion | Extend existing spec | Low |
| R6.3 Query builder | Keep raw SQL + CoreEntity | None (done) |
| R6.4 SSR unification | Continue React migration | Ongoing |
| R6.5 Kubernetes | Stay Docker Compose | None |
