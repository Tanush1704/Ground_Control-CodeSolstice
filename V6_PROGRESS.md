# GroundControl V6 progress

This is the source worktree log. Its hashes and tags refer to the original development history. For local file commits, use `git log --oneline 650ec6b..development/v6`.

Work only in development/v6. The original V5 checkpoint is d3eef2cd2ffa531103233151726be4690fb5a42d.
Preserve pending work. Each phase requires documentation, full tests, production build, browser checks and diff review before committing. Keep all work local.

## Current work

Phase G · release handoff

### Verified checkpoints

```text
86c882257389080b95fb8bcfdfc0d29bcfae486e feat(v6): implement secure authentication
ede9388bd5127a7f7c94245d89c20270d9947636 feat(v6): add persistent mobility onboarding
0f29ee8850750d92721270d200326da3b5413384 chore(branding): apply GroundControl branding
b624905447e072cd8410cacc42bc09d16fd4afa9 feat(v6): introduce personalised user mode
c64e267a9c6259ebd10ae3b85be0b07c2feac205 feat(v6): introduce public judge mode
8f6c4ea7f5c3ff2fcc3f7b7b2ae02539ea66dd65 refactor(v6): refine interface and accessibility
ab0d5fb18ecd007684a519a107b83d3d398087e7 fix(v6): strengthen integration security and data integrity
4e067b969da429571d960b208117cd69dae3ea6d test(v6): verify personalised navigation and release workflows
```

### Working files at this update

```text
M IMPLEMENTATION_PLAN.md
 M README.md
```

### Pending and next step

No implementation outstanding for this local milestone. Verify git status and git rev-parse v6.0.0^{commit} against the release preparation commit. If interrupted before tagging, finish that documentation commit and create the local tag only after all checks pass. No push or deploy.

### Known issues

Synthetic simulation only. Six benchmark recoveries remain infeasible. Real hardware, screen readers and cloud readiness require follow-up.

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

- Phase F · private storage and API boundaries · E committed cleanly. Extended dev server deny rules, storage collision checks, private validation and cache handling. Added session-bound profile removal endpoint and tests. Tracked file scan found no matching key patterns or credential files.

- Phase F · private profile controls · 21 account tests passed, including profile deletion, validation redaction, corrupt records and Judge requests. Added explicit confirmation and stale editor handling, preserved paused motion while reloading profile.

- Phase F · retention · Made confirmed profile removal and history cleanup a single account-scoped transaction with explicit UI wording. Added second-account history assertion.

- Phase F · browser and security review · 126 Python, 26 Node and production build passed. Fixed a browser harness context issue, then Chrome verified profile removal across two tabs, account retention and new setup after sign-in. Added Vite file-boundary regression and deployment requirements.

- Phase F · verification passed · Final F suite passed 126 Python and 27 Node tests including file access restrictions. Production build, diff and isolation review passed.

- Phase G · end-to-end verification · F committed ab0d5fb with clean tree. Started synthetic Chrome demo suite with local production preview 5181. Browser harness and test outputs in /tmp/gc-*.

- Phase G · Chrome journeys and guided scenarios · Production preview passed signup, login, logout, restore, onboarding, 55→62 m edit, history deletion, building switches, search, first/third person, recovery and West outage reroute via East with 1.63 m walked. All ten tour steps, bench rest, alternate East bench, checkpoint demo, conflict, expiry, restoration and benchmark passed. OCR read OUT OF SERVICE and asked for clarification on the ambiguous sample. Academic import/edit gave 18 m Teaching lift vs 38 m Public lift.

- Phase G · shared reports and lifecycle regression · Two-tab Judge report, route change to 46.4 m East and persistence after reload passed. Added tests for saved profile, in-place edit, abortion on logout and real versus simulated time. Updated outdated demo colour instructions.

- Phase G · verification passed · All 155 tests passed (126 Python, 29 Node), TypeScript noEmit and production build passed. No lint script configured. Chrome checked final preview on 5186 and API on 8016 plus ten tour steps. Seven core text colour pairs exceeded 4.5:1. Saved 15 screenshots outside Git. All prior refs identical.

- Phase G · release handoff · Verified checkpoint 4e067b9 committed on a clean tree. Release preparation changes only README, implementation plan and this log. Preview http://127.0.0.1:5186/ and health http://127.0.0.1:8016/api/health. Automated results 155/155. Screenshots in the GroundControl-V6 visualization folder.
