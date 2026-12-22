# Base instructions

- If a `README-agents.md` file exists, read it first for an overview of what this project is, how it works and how it should be updated.
- Editing files: prefer using the harness edit tool, if there's one available.
- Searching and reading files: prefer the harness search / find / read tools, if available, over `grep|find|cat|sed` in exec.

# Code Style

- Enforce the Prettier rules defined inside the `package.json` or in the `.prettierrc` file.
- When creating new files that cannot be formatted with Prettier, keep the same style and patterns as the existing source code.

# Git

Reference the file `.agents/AGENTS-git.md` for Git and source control rules and conventions whenever a Git operation is needed.

## Deployments

Reference the file `.agents/AGENTS-deployment.md` for deployment rules and conventions if a new deployment is planned.

# Coding

Reference the file `.agents/AGENTS-coding.md` if you need to change or refactor anything in the codebase.

## TypeScript

Reference the file `.agents/AGENTS-typescript.md` if any TypeScript coding or changes to the TypeScript project settings are involved.

## Nuxt

Reference the file `.agents/AGENTS-nuxt.md` if the app is using Nuxt and code changes in the Nuxt app are involved.

## Frontend

Reference the file `.agents/AGENTS-frontend.md` for frontend, UI, UX and CSS conventions if UX or UI changes are involved.

## Migrations

Reference the file `.agents/AGENTS-migrations.md` before creating any schema, data or code migration.

# Security

If you are conducting a security scan of the repository, you can find our security conventions described under `.agents/AGENTS-security.md`.
