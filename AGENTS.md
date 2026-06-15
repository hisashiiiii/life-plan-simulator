# Agent Guide

## Objective

Maintain a small, dependency-light life-plan simulator whose financial calculations are deterministic and testable.

## Working Agreement

1. Keep financial calculations in `src/domain.js`; DOM code belongs in `src/app.js`.
2. Treat amounts as ten-thousand yen and rates as percentages at the UI boundary.
3. Add or update a `node:test` case for every calculation rule change.
4. Do not introduce a runtime dependency unless it removes more complexity than it adds.
5. Run `npm run check` before considering a change complete.
6. Keep `docs/ARCHITECTURE.md` and `docs/IMPROVEMENTS.md` aligned with behavior.

## Commands

- `npm run dev`: serve the app at `http://localhost:4173`
- `npm test`: run domain tests
- `npm run check`: run all automated validation

## Completion Criteria

- User flow works at mobile and desktop widths.
- Refreshing the page preserves input in local storage.
- Invalid numeric input cannot create `NaN` simulation rows.
- Domain tests and static checks pass.
- Architectural or data-contract changes are documented.
