# GroundControl V6 progress

This is the source worktree log. Its hashes and tags refer to the original development history. For local file commits, use `git log --oneline 650ec6b..development/v6`.

Work only in development/v6. The original V5 checkpoint is d3eef2cd2ffa531103233151726be4690fb5a42d.
Preserve pending work. Each phase requires documentation, full tests, production build, browser checks and diff review before committing. Keep all work local.

## Current work

Phase E · verification passed

### Verified checkpoints

```text
86c882257389080b95fb8bcfdfc0d29bcfae486e feat(v6): implement secure authentication
ede9388bd5127a7f7c94245d89c20270d9947636 feat(v6): add persistent mobility onboarding
0f29ee8850750d92721270d200326da3b5413384 chore(branding): apply GroundControl branding
b624905447e072cd8410cacc42bc09d16fd4afa9 feat(v6): introduce personalised user mode
c64e267a9c6259ebd10ae3b85be0b07c2feac205 feat(v6): introduce public judge mode
```

### Working files at this update

```text
M IMPLEMENTATION_PLAN.md
 M README.md
 M V6_PROGRESS.md
 M src/bootstrap.ts
 M src/components/AccountAccess.tsx
 M src/components/Planner.tsx
 M src/components/UserMode.tsx
 M src/components/Viewport.tsx
 M src/components/user-mode.css
 M src/main.tsx
 M src/styles.css
?? src/components/RouteExample.tsx
```

### Pending and next step

Commit E, audit private sessions, routing and database boundaries in F. G verification follows.

### Known issues

Keyboard and viewport checks are not a complete accessibility certification.

## Milestone log

- Phase C in progress · Audited branches, tags, worktrees, source and docs. No AGENTS.md found in the V6 worktree. Baseline passed 119 Python and 26 Node tests, production build and Chrome sign-in, onboarding, cross-account, guest and branding checks. Added history migration, protected endpoints, UI wiring for saved profiles, personal map and reporting. All 16 account tests passed.

- Phase C · personal journey integration · UserMode, shared map and scanner views, controlled place searches, saved mobility, private recent trips and session cleanup integrated. The first build caught a missing JSX delimiter in UserMode, corrected it and the production build passed. Isolated API is on 8008 with production preview on 5181.

- Phase C · verification passed · 147 tests passed (121 Python, 26 Node), production build and diff checks passed. Chrome covered registration, profile-driven routing and edits, keyboard search, navigation, recovery, history persistence and deletion, logout/login and building switching. Personal scanner evidence now advances with real time.

- Phase D · public Judge Mode · Phase C checkpoint b624905 committed with clean worktree. Audited demo entry points and report persistence.

- Phase D · Judge Mode · Recovered existing public entry, six presets, comparison labels, guide links and separate SQLite report namespace. Full regression passed (122 Python, 26 Node) and production build passed. Confirmed Phase C real-time evidence fix.

- Phase D · verification passed · Chrome guest entry, six presets, comparison (40 m west and 46.4 m east), three guide entry points, isolated report evaluation, analysis and academic import passed. No account calls on Judge reload or demo actions. README and plan updated.

- Phase E · interface refinement · D committed c64e267 with a clean tree. Checked initial Chrome layouts 320–1151 px. Added mode identification, sample journey, mobile jump targets and focus handling.

- Phase E · responsive styling · Styled welcome and route example, added dual focus ring and larger controls, adapted narrow menus and trip alerts.

- Phase E · layout correction · 148 automated checks and build passed. Chrome passed dialog focus restoration but found a 4 px overflow at 320 px in Judge Mode. Adjusted narrow header buttons.

- Phase E · Chrome review · No overflow at 320, 390, 768, 820, 1024, 1151 or 1440 px. Keyboard focus and dialog Escape passed. Corrected the second tab title assignment in Judge Mode.

- Phase E · verification passed · 122 Python + 26 Node tests passed, build and Chrome recheck passed including the final Judge Mode title. Reviewed interface and docs diff.
