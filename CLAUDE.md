# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository Overview

CodeVision is a spec-driven AI development platform. It consists of:
- **pm-webapp** — Next.js 14 web app for PMs to create chronicles, PRDs, and manage project context
- **vscode-extension** — VSCode extension for engineers to implement features with AI assistance
- **supabase** — PostgreSQL schema (migrations), Edge Functions, and seed data

The workflow: PMs define intent in the webapp → AI generates specs/ERDs/tasks → Engineers activate handoffs in VSCode → AI helps implement with git governance.

## Package Manager & Workspaces

This is a **pnpm** monorepo (`pnpm-workspace.yaml`). Always use `pnpm` — not `npm` or `yarn`.

```bash
pnpm install                  # Install all dependencies
pnpm build                    # Build both packages (extension + webapp)
pnpm --filter pm-webapp dev   # Run webapp dev server (port 3000)
pnpm --filter vscode-extension dev  # Run extension in watch mode
```

## Commands by Package

### pm-webapp
```bash
pnpm --filter pm-webapp dev     # Next.js dev server
pnpm --filter pm-webapp build   # Production build
pnpm --filter pm-webapp lint    # ESLint via Next.js
```

### vscode-extension
```bash
pnpm --filter vscode-extension build         # esbuild + Vite webview build
pnpm --filter vscode-extension dev           # esbuild watch mode
pnpm --filter vscode-extension test          # Vitest (engine tests only)
pnpm --filter vscode-extension build:webview # Vite build for webview-ui only
```

### TypeScript type checking (no test runner for pm-webapp)
```bash
npx tsc --noEmit   # From within a package directory
```

### Running a single test
```bash
pnpm --filter vscode-extension test -- --reporter=verbose src/engine/__tests__/GitService.test.ts
```

## Architecture

### pm-webapp (`packages/pm-webapp/src/`)

Next.js 14 App Router. Path alias `@/*` maps to `src/*`.

- `app/(dashboard)/` — Authenticated area (middleware guards all routes)
- `app/api/` — Route handlers for documents, projects, AI chat, team management
- `components/editor/` — CodeMirror-based document editors, ChatPane, SplitPaneEditor
- `lib/supabase/` — Browser client (`createBrowserClient`) and server client (`createServerClient`) using SSR pattern
- `lib/types/index.ts` — Shared TypeScript interfaces (Project, Chronicle, PRD, Task, etc.)

### vscode-extension (`packages/vscode-extension/src/`)

Three-layer architecture:

1. **Extension Host** (`extension.ts`) — VSCode entry point, registers commands, manages webview panel
2. **Engine** (`engine/`) — Core orchestration:
   - `SessionOrchestrator` — Coordinates planning & feature sessions
   - `PlanningSessionService` / `FeatureSessionService` — State machines for each workflow phase
   - `GitService` — Branch governance, divergence detection, commit trailer injection
   - `AIRouter` + `providers/` — Routes to Anthropic, OpenAI, Ollama, or OpenRouter
   - `PolicyEngine` — Enforces allowed transitions (strict/balanced/relaxed profiles)
   - `SyncService` — Bidirectional sync with Supabase, conflict resolution
   - `WebviewBridge` — RPC message routing between host and webview
3. **Webview UI** (`webview-ui/src/`) — React 18 + Vite, single-bundle (CSP-compliant)

Key type contracts: `src/types/engine.ts` (service interfaces) and `src/types/rpc.ts` (webview ↔ host messages).

### Supabase (`supabase/`)

- `migrations/` — Sequential SQL migrations (timestamp-prefixed). Policy naming convention: `"<table>_<operation>_<role>"`
- `functions/` — Deno Edge Functions (`chronicle-analyst`, `prd-analyst`, `engineering-analyst`, `approve-document`)
- `seed.sql` — Dev data (org + users: admin, pm, engineer)

RLS is extensively used. The join chain for ownership checks is typically: `tasks → specs → erds → handoff_packages → team_members`.

Core tables: `organizations`, `team_members`, `projects`, `chronicles`, `prds`, `erds`, `specs`, `handoff_packages`, `feature_sessions`, `tasks`, `project_context`, `org_ai_config`, `org_git_settings`.

### Key Enums (defined in foundation migration)
`team_role`, `policy_profile`, `chronicle_status`, `prd_status`, `handoff_status`, `task_status`, `loop_phase` (intent → dialogue → assumption_extraction → … → approved)

## Environment Variables

**pm-webapp** (`.env.local`):
```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=
SUPABASE_URI=
```

**vscode-extension**: Reads `codevision.supabaseUrl` and `codevision.supabaseAnonKey` from VS Code workspace settings. Stores auth token in VS Code SecretStorage.

## Key Design Principles

- **Spec-driven**: AI proposes, human decides. No code generated without an approved spec.
- **Durable artifacts**: State lives in Supabase and local `.cv/` files — not in AI memory.
- **Git governance**: Branch names follow `<engineer>/<feature>/<ticket>` convention. Commit trailers carry `chronicleId`, `prdId`, `taskId` metadata. PolicyEngine blocks task start if branch diverged.
- **Policy profiles**: `strict` (all gates enforced), `balanced`, `relaxed` — configurable per org.

## Cursor Commands

17 Cursor slash commands live in `.cursor/commands/` (cv.feature, cv.implement, cv.design, cv.bug, cv.change, cv.component, cv.contract, cv.continue, cv.help, cv.init, cv.invite, cv.pause, cv.phase, cv.replan, cv.respec, cv.review, cv.scaffold). These mirror the `/cv.*` skills available in Claude Code.
