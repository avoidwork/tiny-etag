# AGENTS.md

Rules and principles for agents working on **this** project.

---

## 1. Core Rules

### 1.0 Document Conventions

When updating this document, append new information or sections. Do NOT delete or overwrite existing content unless explicitly directed. Always ask before making structural changes. When in doubt, keep it.

### 1.1 Forbidden Patterns

The following are **strictly prohibited**:

- Hardcoded secrets, API keys, or credentials.
- `console.log()` statements in production code (use a proper logger).
- `catch (e) {}` bare catches that swallow errors silently.
- `eval()`, `Function()`, `__import__()` at any level.
- `*` imports in CommonJS (`require("x")` without destructuring).
- Mutating a list while iterating over it.
- Blocking I/O operations inside async contexts.
- Bypassing the auth middleware.

### 1.2 Security Rules

Follow the [OWASP Top 10](https://owasp.org/www-project-top-10/) for every piece of code written:

- Every route MUST pass through authentication middleware.
- Never store plaintext secrets. Use environment variables.
- Use parameterized queries. Validate and sanitize all user input.
- File uploads must pass whitelist + MIME validation.
- All defaults must be production-safe. No `DEBUG=true` in non-local configs.
- Implement secure token verification. Reject tokens with weak algorithms.
- Log at structured JSON level. Strip PII before logging.
- Validate all outbound tool URLs against an allowlist. Disallow `file://`, `gopher://`, `dict://` schemes.

### 1.3 Git Operations

- **Never rebase under any circumstance without explicit agreement from the user.** Never assume your decision is correct.
- **Never amend a commit.** Use additional commits instead.
- Never force push.
- **Skill execution is implied authorization.** When a skill is executing — standalone or as part of a chained workflow — the skill's own directives constitute the user's authorization for the git operations it performs (staging, committing, pushing, and opening a PR on the branch it created). Do not halt to request explicit agreement for these. The prohibitions above (rebase, amend, force-push) still apply and are never implied by skill execution.

### 1.4 Core Principles

- **DRY**: Extract repeated logic into functions. Centralize configuration. Reuse formatting, error handling, and validation utilities across modules. No copy-paste code blocks greater than three lines.
- **KISS**: Prefer simple, readable code over clever solutions. If a solution requires more than three levels of indentation or a helper function with more than 10 lines, reconsider it.
- **YAGNI**: Do NOT build features, abstractions, or configurations not required by the current spec. No generic "future-proof" wrappers. Ad-hoc solutions are acceptable as long as they serve a present requirement.
- **No Unneeded Refactoring**: Do not refactor working code for style, naming, or structure unless it directly addresses a bug, improves performance, or is required by the current spec. Refactoring without a clear purpose wastes time and introduces risk.
- **Single Responsibility**: Each module, class, and function must have one reason to change.
- **Open/Closed**: Extend via composition — not by modifying existing logic.
- **Dependency Inversion**: Depend on abstractions (interfaces / protocols) for external services. Inject implementations.

---

## 2. Project Context

ETag middleware for express.js API compatible routers. Generates and validates ETags, caches response state in an LRU, and serves 304 Not Modified responses for matching `If-None-Match` requests.

### 2.0 Expected Project Layout

```
tiny-etag/
├── src/
│   ├── etag.js         - Main entry point, exports `etag()` factory and `ETag` class
│   └── constants.js    - Shared constants (header names, status codes, defaults)
├── dist/
│   ├── tiny-etag.js    - ESM bundle
│   └── tiny-etag.cjs   - CommonJS bundle
├── types/
│   └── etag.d.ts       - TypeScript type declarations
├── test/
│   └── etag.js         - Integration tests (node:test + tiny-httptest + woodland)
├── package.json        - Package manifest and scripts
├── rollup.config.js    - Bundler configuration
├── oxlint.json         - Linter configuration
├── .oxfmtrc.json       - Formatter configuration
└── README.md           - User documentation
```

### 2.1 Quick Commands

| Command            | Purpose                                          |
|--------------------|--------------------------------------------------|
| `npm test`         | Lint, then run tests with Node's built-in runner |
| `npm run lint`     | Check linting and formatting with oxlint/oxfmt   |
| `npm run fix`      | Auto-fix linting and formatting issues           |
| `npm run build`    | Full build (lint + rollup bundling)              |
| `npm run rollup`   | Build dist bundles only                          |
| `npm run coverage` | Run tests and generate coverage report           |

---

## 3. JavaScript Conventions

### 3.1 Language & Tooling

- **JavaScript**: ES Modules (`"type": "module"` in `package.json`)
- **Runtime**: Node.js >= 17.0.0
- **Package manager**: `npm` — the only supported package manager.
- **Linting**: `oxlint` — fast JavaScript linter
- **Formatting**: `oxfmt` — formatter for JavaScript/TypeScript
- **Bundling**: `rollup` for ESM + CommonJS dual bundles
- **Testing**: `node --test` — Node's built-in test runner
- **Git hooks**: `husky` — manages pre-commit hooks

### 3.2 Style

- Tabs for indentation. No spaces.
- Double quotes for strings.
- No semicolons (automatic insertion applies, but don't rely on them).
- All exported functions and classes MUST have JSDoc comments.
- Private functions prefixed with `_`.
- Functions: `camelCase`. Constants: `UPPER_SNAKE_CASE`.

### 3.3 Error Handling

- Throw typed errors with descriptive messages. Use `new Error()`.
- Catch at the boundary, not inside logic.
- Never swallow errors silently — always log or re-throw.

### 3.4 Async

- Use `async` / `await` consistently for I/O-bound operations.
- All async functions MUST handle rejections — either with `.catch()` or `try/catch`.
- Middleware handlers follow the express `(req, res, next)` contract; always call `next()` on the passthrough path.

### 3.5 Testing

- Each public function or class must have at least one test.
- Use Node's built-in `node --test` runner.
- Tests live in the `test/` directory (flat structure).
- Use `before` / `after` hooks for server lifecycle (listen / close).
- Test URLs must use `127.0.0.1`, not `localhost` — `localhost` does not resolve in all environments.
- No real external services in tests.

---

## 4. Framework Conventions

### 4.1 ESM / Bundling

- Source is ES Modules (`"type": "module"` in `package.json`).
- Rollup bundles to both ESM (`dist/tiny-etag.js`) and CommonJS (`dist/tiny-etag.cjs`).
- Exports are configured with dual ESM/CommonJS entry points in `package.json`.
- TypeScript declarations are published in `types/etag.d.ts`.

### 4.2 Middleware

- The `etag()` factory returns an `ETag` instance with a bound `middleware` property.
- Middleware only intercepts `GET` requests; all other methods pass through via `next()`.
- 304 responses are served only when the cached ETag matches `If-None-Match` and no `Range` header is present.
- Cached headers are filtered through `keep()` — only cacheable headers (`cache-control`, `content-location`, `content-type`, `date`, `etag`, `expires`, `vary`) are stored.

### 4.3 Caching

- Response state is cached in `tiny-lru` keyed by a SHA1 hash of the URI and `Accept` header.
- `valid()` gates registration: responses with `no-cache`, `no-store`, `private`, or `max-age=0` are never cached.
- Cache size and TTL are configurable via the `etag()` factory options.

---

## 5. Git Conventions

### 5.1 Commit Messages

Follow [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add ETag support for Range requests
fix: correct cache-control validation for 304 responses
docs: update AGENTS.md with coverage info
test: add middleware unit tests for header filtering
chore: bump version to 4.0.6
```

### 5.2 Branching

- Main branch is `master`.
- Feature branches: `feat/<short-desc>` or `fix/<short-desc>`.
- Never commit directly to `master`. Always create a feature branch first, then open a PR targeting `master`.

### 5.2.1 Agent Workflow

When auditing or modifying AGENTS.md (or any file):
1. Create a feature branch: `git checkout -b docs/<short-desc>` (or `feat/`, `fix/`).
2. Make changes and commit on the feature branch.
3. Push the feature branch and open a PR with `gh pr create --base master`.
4. Never commit or push directly to `master`.

### 5.3 Code Review

- All changes require at least one other reviewer (automated checks are mandatory but not sufficient).
- No merging without passing CI (lint → test → build).
- PR descriptions must reference related items from design documents.

### 5.4 Pull Request Templates

If a `.github/PULL_REQUEST_TEMPLATE.md` file exists, it MUST be used when creating PRs. Fill out every section — do not leave any section blank. If a section does not apply, write `N/A` rather than skipping it.

---

## 6. Operational Rules

Session learnings — critical gotchas that affect how code must be written and tested.

### 6.1 Coverage

The project tracks coverage via `npm run coverage`, which writes the formatted report to `coverage.txt`. Every new function or class needs test coverage. No exceptions.

```bash
npm run coverage          # Run tests and generate coverage.txt
cat coverage.txt          # View file-level coverage report
```

### 6.2 Pre-commit Hook Runs the Build

The husky pre-commit hook runs `npm run build` (lint + rollup). A commit can fail due to lint errors, formatting issues, or bundling failures. If the hook modifies a staged file, `git commit` fails — do not amend to fix it (§1.3 forbids amending outright). Add a follow-up commit instead.

### 6.3 Tests Need Network Egress

The integration tests spin up a local HTTP server and make real requests to it. In sandboxed environments, network egress must be allowed for `npm test` to pass, and test URLs must use `127.0.0.1` rather than `localhost`.

### 6.4 Unreachable Code

Code that can never execute is a smell. Remove dead code to avoid coverage gaps and confusion.

---

## 7. Session Learnings

Discovery notes about the codebase.

### 7.1 README is the source of truth for project layout

The `README.md` may show a more up-to-date project structure (e.g., additional modules, tool files). When in doubt, use it to verify the layout in section 2.0.

---

## 8. Checklist Before Marking a TODO Complete

- [ ] JSDoc on all public APIs with `@param`, `@returns`, and `@throws` where relevant.
- [ ] Unit tests written and passing with `npm test`.
- [ ] Coverage maintained (use `npm run coverage` to generate the report).
- [ ] `oxlint` and `oxfmt` pass with no errors (`npm run lint`).
- [ ] `npm run build` succeeds (lint + rollup).
- [ ] No hardcoded secrets or credentials used.
- [ ] Environment variables sourced, not hardcoded.
- [ ] No semicolons used (consistent with project style).
- [ ] Tabs used for indentation (not spaces).
- [ ] Double quotes used for strings.
- [ ] Threat model considerations addressed in PR description.