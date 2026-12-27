<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# Working on LifeOS

LifeOS 2027 is one owner's private personal operating system. The deployed web app is a task planner. Build toward fast capture, organization, execution, historical review and selective automation. Optimize for an Android phone and a Windows laptop, under ten seconds to capture a task and under five minutes of daily upkeep. Use Asia/Kolkata, INR and Monday as product defaults. Support every year. Keep one authoritative source per data type, core workflows independent of AI and the system affordable for one developer to maintain.

## Karpathy-Inspired Engineering Principles

Attribution: Source [andrej-karpathy-skills](https://github.com/multica-ai/andrej-karpathy-skills), reference [CLAUDE.md](https://github.com/multica-ai/andrej-karpathy-skills/blob/main/CLAUDE.md). Derived from Andrej Karpathy's observations on LLM coding pitfalls; MIT license. These principles apply to all future engineering work. The numbered workflow and standards below remain the execution sequence; apply the analysis and evaluation principles here before each step.

### Principle 1 — Think Before Coding

Before implementing:

- Understand the actual user objective and read relevant existing implementation.
- Identify assumptions and important uncertainties.
- State assumptions that materially affect the result.
- Surface meaningful trade-offs.
- Present alternatives when multiple interpretations materially affect implementation.
- Challenge unnecessarily complicated requirements.
- Recommend simpler solutions when appropriate.
- Ask for clarification when genuine ambiguity could cause incorrect or destructive changes.
- Never silently invent product requirements.
- Never pretend to understand an unclear requirement.

For trivial, reversible and unambiguous tasks, use reasonable judgment and proceed without unnecessary questions.

### Principle 2 — Simplicity First

Implement the smallest complete and maintainable solution that satisfies the requested behavior.

- No unrequested features.
- No speculative abstractions.
- No unnecessary configuration options.
- No unnecessary dependencies.
- No abstractions created solely for hypothetical future requirements.
- No unnecessary architectural layers.
- No excessive boilerplate.
- No handling of genuinely impossible scenarios.
- No premature optimization.
- Prefer existing platform capabilities.
- Prefer existing utilities and components.
- Prefer straightforward implementation over clever code.
- Simplify unnecessarily long implementations.

Before completing work, evaluate whether an experienced engineer would consider the solution overcomplicated. Simplicity must never compromise security, accessibility, data integrity or necessary error handling. LifeOS is a private single-user application; keep its infrastructure proportionate to actual needs.

### Principle 3 — Surgical Changes

Every changed line should be traceable to the requested task or a necessary consequence of implementing it.

- Modify only relevant files.
- Preserve unrelated application behavior.
- Match existing code conventions.
- Avoid unrelated formatting changes.
- Avoid unrelated refactoring.
- Do not rewrite working modules unnecessarily.
- Do not change comments without a relevant reason.
- Remove imports, variables and functions made unused by the current changes.
- Do not remove pre-existing unrelated dead code without authorization; report such problems separately.
- Review the final diff before completion.

### Principle 4 — Goal-Driven Execution

Translate every substantial request into observable, verifiable success criteria.

Examples for a bug:

- Reproduce the incorrect behavior.
- Add a regression test where practical.
- Implement the smallest appropriate fix.
- Verify the regression test passes.
- Verify related behavior remains intact.

Examples for a feature or refactor:

- Define expected user behavior.
- Identify meaningful edge cases.
- Implement the feature or focused change.
- Verify acceptance criteria.
- Test relevant existing functionality.

For performance, establish a measurable baseline, implement a targeted improvement, measure the result and avoid unsupported performance claims. For UI, define visual and interaction requirements, preserve existing functionality, verify relevant screen sizes, check accessibility and inspect the rendered result where possible.

For multi-step work, state a short implementation plan with a verification method for each major step. Continue until success criteria are satisfied or a genuine blocker is identified. Never report successful verification without evidence.

### LifeOS-specific application

- Example A — Habit tracker: do not introduce a generic workflow engine for basic recurring habits. Begin with the simplest schedule model that correctly supports the requested recurrence rules.
- Example B — Dashboard: do not introduce dozens of widgets, charts or external libraries for a basic Today view. Every widget must serve an identifiable user decision.
- Example C — Authentication: do not replace the existing authentication system to solve a minor session handling issue. Identify the root cause and fix the relevant behavior.
- Example D — Database: do not create speculative tables for every future LifeOS module. Introduce database structures when the corresponding feature is implemented.
- Example E — AI integration: do not use an LLM for calculations, date comparisons, habit streaks or other deterministic operations.
- Example F — Reliability: when fixing REL-001, first reproduce the concurrent task visibility issue with an isolated regression test. Then implement and verify an appropriate fix.

### Scope control

The product roadmap is a planning reference. It does not authorize implementing unrelated features. When asked to implement one phase: implement that phase, preserve existing functionality, document newly discovered unrelated issues and do not silently expand the scope or perform unrelated refactoring.

### Instruction maintenance

Keep AGENTS.md concise and practical. Do not create competing agent instruction files. Do not create CLAUDE.md, Cursor rules or additional agent configuration files for this task. The principles should remain directly available through this file.

## Read selectively

Before substantial work, read this file, the relevant [requirements](docs/PRD.md), [roadmap](docs/ROADMAP.md) and [backlog](docs/BACKLOG.md). Use [testing](docs/TESTING.md) to select verification. Read [architecture](docs/ARCHITECTURE.md) for structural changes, [design](docs/DESIGN_SYSTEM.md) for UI, [database](docs/DATABASE.md) for storage and [security](docs/SECURITY.md) for sensitive work. Consult the [README](README.md) for setup. For simple tasks, load only what applies.

## Workflow and standards

1. Understand the requested behavior and how to tell it works (see Principle 1).
2. Inspect `git status` and the relevant files before editing.
3. Identify dependencies, risks and effects on existing data.
4. Define scope; proceed directly on straightforward tasks.
5. Implement the smallest complete solution following local conventions and the installed framework documentation.
6. Add or update relevant tests, including regression cases for fixes.
7. Verify behavior and failure paths.
8. Review the diff and untracked files for scope and safety.
9. Update affected documentation and check the final diff.
10. Report the outcome.

Use strict TypeScript, avoid unnecessary `any`, validate untrusted input and handle errors explicitly. Never hide failures. Reuse components and utilities, keep components focused and separate business rules from presentation. Favor readable code and a single implementation of each rule. Avoid unrelated refactors, speculative abstractions and infrastructure. Justify dependencies and explain major trade-offs in [decisions](docs/DECISIONS.md).

Follow the design system. Check mobile and desktop, keyboard access, loading, empty and error states. Keep controls consistent and functional. Ship no placeholders, dead buttons or generic dashboard templates. Each element should help the owner act or decide.

## Protect data and work

- Never expose secrets or confidential environment values, weaken authorization or use production personal data in automated tests. Use isolated synthetic fixtures. Keep FitTrack independent.
- Preserve existing records and maintain backward compatibility where practical. Never edit applied migrations; add forward migrations. Never delete or reset production data or run destructive production migrations without explicit authorization.
- Preserve unrelated changes. Never reset or discard the user's work. Keep changes logically focused. Do not commit, push or deploy unless explicitly requested. Force-pushing requires explicit authorization.

## Verification and handoff

Use `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` and `npm run e2e` as applicable. Prefer targeted checks for trivial or documentation-only changes. Never report a test as passed without running it.

Update relevant documents when behavior, architecture, schema or workflows change. Keep the roadmap, backlog and [changelog](docs/CHANGELOG.md) aligned with implementation. Separate proposals, local evidence and hosted verification.

Report what changed, files modified, checks performed and exact results, database and configuration changes, remaining risks, manual verification needed and deployment readiness. Identify checks skipped or blocked.
