# Frontend

React 19, TypeScript, Vite, TanStack Router and Query, Zustand, Tailwind v4. `package.json` has the scripts.

## Where code goes

Features own their internals under `src/features/<name>/`. A feature never imports another feature's folder; a second caller promotes code:

| Shared thing                  | Goes in                                                            |
| ----------------------------- | ------------------------------------------------------------------ |
| React view                    | `components/shared/`                                               |
| shadcn primitive              | `components/ui/` (`bunx shadcn@latest add <name>`)                 |
| Pure logic, global hooks      | `lib/`                                                             |
| Client state two routes share | `stores/`                                                          |
| Server fetch                  | `api/hooks/`, one file per resource (copy `useSocraticSession.ts`) |
| A URL                         | `routes/`, thin: read params, render a feature view                |

Hearing is the exception: its live I/O (analysis, SSE, persist, socket) stays in `features/hearing/hooks/`.

Research, judge-search and artifacts are static UIs over `data/content.ts`, with no backend. Research and judge-search render inside `/hearing/$id` from `uiStore.workspaceMode`. A new mode gets its own route, like Socratic.

## State

Server data is TanStack Query, keyed `[resource, ...ids]`. State shared across routes is Zustand. Everything else is `useState`. Three patterns already exist for sessions (Zustand `historyStore`, Query for Socratic, the hearing's own store plus PATCH); a new mode picks one of them. Persist with `zustand/middleware/persist` and `partialize`.

Backend types come only from `src/api/types.ts` (contract-sync in [AGENTS.md](../AGENTS.md)). No `any`.

React Compiler memoizes: `useMemo` and `useCallback` only for a measured problem.

## UI rules

- **Icons** are stroked SVGs in `components/shared/icons.tsx`, never typed characters like `>` or `✓`.
- **Checkboxes** use `components/shared/Checkbox.tsx`, never `accent-color` on a native control.
- **Disclosure.** Every expandable section: `DisclosureIcon` at the end of the header row, pointing down when closed and rotated 180° when open (`data-[open=true]:rotate-180`). The whole header is the `<button>` with `aria-expanded` and `aria-controls`. A sideways chevron is the file-tree affordance and reads as a stray `>`.
- Tokens live in `@theme` in `src/styles/globals.css`; `--color-bg` becomes `bg-bg`. Dark mode overrides the same names under `:root[data-theme='dark']`. Purple means active, never decoration.
- Forms: React Hook Form with a Zod schema next to the form. The server re-validates.

## Conventions

- `PascalCase.tsx` components, one per file, named export matching the file; `useThing.ts` hooks; `thingStore.ts` exporting `useThingStore`.
- Named exports, relative imports, comments say why.
- Past ~300 lines, extract. `useHearingSession.ts` is already over; shrink it, never grow it.
- Vitest tests sit next to the code and assert what the user sees. Playwright (`e2e/`) covers the paths that matter, not every unit branch.
