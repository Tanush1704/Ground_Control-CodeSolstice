# GroundControl V6 progress

This is the source worktree log. Its hashes and tags refer to the original development history. For local file commits, use `git log --oneline 650ec6b..development/v6`.

Work only in development/v6. The original V5 checkpoint is d3eef2cd2ffa531103233151726be4690fb5a42d.
Preserve pending work. Each phase requires documentation, full tests, production build, browser checks and diff review before committing. Keep all work local.

## Current work

Phase D · verification passed

### Verified checkpoints

```text
86c882257389080b95fb8bcfdfc0d29bcfae486e feat(v6): implement secure authentication
ede9388bd5127a7f7c94245d89c20270d9947636 feat(v6): add persistent mobility onboarding
0f29ee8850750d92721270d200326da3b5413384 chore(branding): apply GroundControl branding
b624905447e072cd8410cacc42bc09d16fd4afa9 feat(v6): introduce personalised user mode
```

### Working files at this update

```text
M IMPLEMENTATION_PLAN.md
 M README.md
 M V6_PROGRESS.md
 M server/main.py
 M server/report_api.py
 M server/test_accounts.py
 M src/components/AccountAccess.tsx
 M src/components/CommunityDemo.tsx
 M src/components/CommunityReports.tsx
 M src/components/MobilitySettings.tsx
 M src/components/Planner.tsx
 M src/components/ProfileComparison.tsx
 M src/main.tsx
 M src/simulation/api.ts
 M src/simulation/building.ts
 M src/simulation/mobility.ts
 M src/styles.css
```

### Pending and next step

Commit D, then check narrow layouts, focus and status text for E.

### Known issues

Shared catalog is public. No deployment.

## Milestone log

- Phase C in progress · Audited branches, tags, worktrees, source and docs. No AGENTS.md found in the V6 worktree. Baseline passed 119 Python and 26 Node tests, production build and Chrome sign-in, onboarding, cross-account, guest and branding checks. Added history migration, protected endpoints, UI wiring for saved profiles, personal map and reporting. All 16 account tests passed.

- Phase C · personal journey integration · UserMode, shared map and scanner views, controlled place searches, saved mobility, private recent trips and session cleanup integrated. The first build caught a missing JSX delimiter in UserMode, corrected it and the production build passed. Isolated API is on 8008 with production preview on 5181.

- Phase C · verification passed · 147 tests passed (121 Python, 26 Node), production build and diff checks passed. Chrome covered registration, profile-driven routing and edits, keyboard search, navigation, recovery, history persistence and deletion, logout/login and building switching. Personal scanner evidence now advances with real time.

- Phase D · public Judge Mode · Phase C checkpoint b624905 committed with clean worktree. Audited demo entry points and report persistence.

- Phase D · Judge Mode · Recovered existing public entry, six presets, comparison labels, guide links and separate SQLite report namespace. Full regression passed (122 Python, 26 Node) and production build passed. Confirmed Phase C real-time evidence fix.

- Phase D · verification passed · Chrome guest entry, six presets, comparison (40 m west and 46.4 m east), three guide entry points, isolated report evaluation, analysis and academic import passed. No account calls on Judge reload or demo actions. README and plan updated.
