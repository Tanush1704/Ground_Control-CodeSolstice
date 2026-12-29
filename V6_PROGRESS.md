# GroundControl V6 progress

This is the source worktree log. Its hashes and tags refer to the original development history. For local file commits, use `git log --oneline 650ec6b..development/v6`.

Work only in development/v6. The original V5 checkpoint is d3eef2cd2ffa531103233151726be4690fb5a42d.
Preserve pending work. Each phase requires documentation, full tests, production build, browser checks and diff review before committing. Keep all work local.

## Current work

Phase C · verification passed

### Verified checkpoints

```text
86c882257389080b95fb8bcfdfc0d29bcfae486e feat(v6): implement secure authentication
ede9388bd5127a7f7c94245d89c20270d9947636 feat(v6): add persistent mobility onboarding
0f29ee8850750d92721270d200326da3b5413384 chore(branding): apply GroundControl branding
```

### Working files at this update

```text
M IMPLEMENTATION_PLAN.md
 M README.md
 M server/account_store.py
 M server/accounts.py
 M server/test_accounts.py
 M src/components/AccessibilityScanner.tsx
 M src/components/AccountAccess.tsx
 M src/components/AccountMobilityPanel.tsx
 M src/components/CommunityReports.tsx
 M src/components/RouteLayers.tsx
 M src/components/Viewport.tsx
 M src/main.tsx
 M src/simulation/store.ts
?? V6_PROGRESS.md
?? src/components/Brand.tsx
?? src/components/UserMode.tsx
?? src/components/user-mode.css
```

### Pending and next step

Commit the reviewed C changes if still pending. Check git log and status first. Phase D follows. Add a dedicated public Judge Mode URL, demonstration controls, report isolation and verification. E–G pending.

### Known issues

Position is simulated. The guest simulator currently shares the visitor report store until Phase D.

## Milestone log

- Phase C in progress · Audited branches, tags, worktrees, source and docs. No AGENTS.md found in the V6 worktree. Baseline passed 119 Python and 26 Node tests, production build and Chrome sign-in, onboarding, cross-account, guest and branding checks. Added history migration, protected endpoints, UI wiring for saved profiles, personal map and reporting. All 16 account tests passed.

- Phase C · personal journey integration · UserMode, shared map and scanner views, controlled place searches, saved mobility, private recent trips and session cleanup integrated. The first build caught a missing JSX delimiter in UserMode, corrected it and the production build passed. Isolated API is on 8008 with production preview on 5181.

- Phase C · verification passed · 147 tests passed (121 Python, 26 Node), production build and diff checks passed. Chrome covered registration, profile-driven routing and edits, keyboard search, navigation, recovery, history persistence and deletion, logout/login and building switching. Personal scanner evidence now advances with real time.
