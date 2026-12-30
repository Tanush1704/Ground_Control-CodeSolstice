# GroundControl implementation plan

1. [x] Initialize React and Vite. Render a procedural two-floor mall from shared layout data and verify floor and camera controls.
2. [x] Define the navigation graph in JSON. Implement and test NetworkX Dijkstra and A* routing in FastAPI.
3. [x] Render both routes in the 3D scene and animate the selected visitor profile along graph edges.
4. [x] Apply live infrastructure changes. Recalculate from a safe graph position and mark the affected link.
5. [x] Calculate current and baseline reachability, travel distances, bottlenecks, and elevator dependencies.
6. [x] Build the production app, test failure scenarios, optimize scene rendering, and document setup and simulation assumptions.

## V3.5 Phase B — Environmental uncertainty in routing

Use a single evidence snapshot per request. For monitored features, `verified` permits further compatibility checks, `unavailable` blocks traversal, and `stale`, `unknown`, and `conflicting` exclude the feature from recommended routes and verified fallbacks. Requests without evidence and unmonitored features keep their current simulation defaults. An explicit simulated closure takes precedence. A simulated reopening cannot override evidence for a monitored feature.

1. **Resolve evidence once.** In `server/evidence.py`, add a snapshot helper around `resolve_state()` with an explicit set of monitored feature IDs and one UTC evaluation time. A monitored feature without observations resolves to `unknown`. In `server/main.py`, validate the request-local simulation input and resolve it server-side before calculating a route. Pass the snapshot through `routes()`, `fallbacks()`, `evaluate()`, `evaluate_heatmap()`, and `compare()`. Keep caller-supplied scenario flags separate from observations.
2. **Gate personalised routes and rests.** In `server/mall_graph.py`, reuse `edge_blockers()` and `DEFAULTS` for shared fixture IDs and simulation precedence. In `server/personalized.py`, update `PersonalRouter.__init__()`, `edge_decision()`, `boarding_decision()`, and `exclusions()` to report the feature and evidence state separately from missing measurements, preserve hard geometry checks, and admit uncertain edges only to diagnostic reachability. In `server/endurance.py`, update `suitability()` and `explore()` so uncertain rests cannot reset walking distance. Pass the snapshot through `PersonalRouter.journey()`, `exclusions()`, and `explanation()` for consistent seat decisions.
3. **Apply the same snapshot to recovery.** In `server/resilient_routes.py`, update `routed()` and `locked_fallbacks()`. In `server/resilience.py`, update `ResiliencePlanner.__init__()`, `planner()`, `evaluate()`, `why_no_recovery()`, `recovery_prefixes()`, and `validate_itinerary()`. Simulated failures layer closures onto the snapshot for each candidate and checkpoint. Recheck locked routes and their rests. Keep occupied-segment egress subject to the existing safe clearance and walking limits. Report when uncertain evidence prevents a verified recovery.
4. **Keep metrics and compatibility aligned.** In `server/routing.py`, pass the snapshot through `route_pair()`, `distances()`, `feature_impacts()`, `metrics()`, `analysis()`, and `heatmap()`. Use the same evidence for baseline and changed scenarios. Keep possible-only traversal out of verified counts and keep the conventional reference, legacy profile-ID routing, and fixed benchmark scenarios on their current simulation rules. Preserve current path costs and response fields, adding evidence details only when present.

**Tests to add or extend**

- `server/test_evidence.py` (`InfrastructureEvidenceTest`) — snapshot isolation, monitored feature without reports, and a fixed expiry boundary.
- `server/test_personalized.py` (`PersonalizedRoutingTest`) — each evidence state affects entry as intended, a verified detour beats an uncertain shortcut, geometry still rejects an unsuitable edge, and simulated reopening cannot clear an expired outage.
- `server/test_endurance.py` (`EnduranceRoutingTest`) — uncertain seating cannot reset walking distance. Verified and diagnostic heatmap results stay distinct.
- `server/test_resilience.py` (`ResilienceTest`) — uncertain fallback stays unverified, locked itinerary is rechecked, and occupied lift egress remains possible without new boarding.
- New `server/test_evidence_api.py` — cover snapshot forwarding for personalised and fallback requests, stable evidence across both sides of an analysis or comparison, and unchanged legacy requests. Keep `server/test_routing.py` and the existing benchmark regression as compatibility checks.


Phase B uses a request-local simulated observation snapshot. The backend resolves it once per request, and observation input creates no shared state. Freshness contributes a small ranking cost to verified evidence, while uncertainty is penalised in a separate diagnostic search. Diagnostic routes retain geometry and endurance checks and cannot start simulation playback. Fixture states and reasons travel with route results.

## Permanent final-stage requirement · 18 December 2026

After completing all core development versions, implement:

- Login and registration.
- One-time personalised mobility onboarding.
- Secure persistent mobility profiles.
- Automatically applied wheelchair measurements and accessibility preferences.
- A simplified navigation interface for everyday users.
- Editable profiles and optional guest access.
- A separate public Judge/Demo Mode showcasing all six profiles, customisation, simulations, benchmarks, and infrastructure analytics.
- Profile privacy and deletion controls.

The everyday user should not need to select a mobility preset or repeatedly enter equipment measurements.


## V3.5 completion

- [x] **Phase A** — Time-bounded observation model and five evidence states.
- [x] **Phase B** — Evidence-aware personalised routing, conservative endurance and fallback checks, and diagnostic alternatives.
- [x] **Phase C** — Accessible map markers, report provenance, and controls for observation and simulated time changes.
- [x] **Phase D** — “Can you trust this route?” walkthrough and reproducible evidence cases in the benchmark dashboard.

Remaining research includes provenance and source authentication, evidence persistence, time-of-arrival validity, and observations for modelled measurements beyond availability. Follow the permanent final-stage requirement only after the core development versions are complete.


## V4.0 checkpoint navigation and recovery

- [x] Start `development/v4` at `v3.5.0` in a separate worktree.
- [x] Map visible landmarks to existing graph nodes. Keep simulation estimates and visitor confirmation distinct, and preserve the walking counter on manual correction.
- [x] Route six recovery reasons through the existing personalised, endurance, evidence, and fallback engines. Preserve verified remaining routes when possible. Hold when a safe departure or a suitable alternative cannot be verified.
- [x] Show checkpoint distance, relevant constraints, and optional spoken instructions in first person. Preserve third-person and overview.
- [x] Add **What if I get lost?** and fixed checkpoint benchmarks. Audit the previous six stranded journeys using unchanged fixtures and evidence.
- [x] Checkpoint as `v4.0.0` for local review.

Remaining limitations include user-reported landmarks and walking estimates, a finite synthetic graph, and session-local disruption reports. V4.1 covers camera capture and OCR in the simulation. Real-building positioning remains outside the simulated V4 workflows. The final-stage authentication, persistent mobility profiles, simplified User Mode and separate Judge/Demo Mode requirement above still applies.


## V4.1 computer vision and OCR

- [x] Add optional camera capture, file upload, labelled samples and speech feedback. Release the camera stream after capture, cancellation or panel close.
- [x] Load local English OCR and COCO object detection only when requested. Keep input images and OCR text in browser memory, with no automatic evidence writes.
- [x] Require visitor confirmation of the landmark and disruption. The existing evidence snapshot carries scanner provenance and expiry, preserves independent simulated inspection sources, and keeps uncertain passages out of verified routes.
- [x] Demonstrate the elevator outage and an ambiguous image. Evaluate pinned models with fixed samples covering blur, lighting, unrelated signs and possible obstructions.
- [x] Preserve V4.0 and the earlier versions. Save V4.1 as a local checkpoint.

The scanner handles English notices and selected COCO object labels. It does not evaluate physical clearance, authenticate reports, or establish real-world accessibility. The permanent final-stage requirement above remains in effect.

## V4.2 Phase A · Local accessibility reports

Store structured reports in SQLite through the standard library. The repository interface separates submission, retrieval and evidence selection from the SQLite adapter so a later PostgreSQL or Supabase adapter can implement the same contract. The backend creates `.groundcontrol/reports.sqlite3` in the worktree on first use. Set `GROUNDCONTROL_REPORT_DB` to use a different persistent path.

- `POST /api/reports` accepts `landmark_id`, `feature_id`, `observation_type` (`operational`, `outage`, `closure`, or `obstruction`), a timezone-aware `observed_at`, a source label, and optional `valid_for_seconds` (default 3,600). It returns 201 on creation and 200 with the existing report on a duplicate. The same fixture, landmark, observation type, UTC timestamp and normalized source identify a duplicate. Resubmission leaves the original validity in place.
- `GET /api/reports` lists newest submissions first and supports `feature_id`, `landmark_id`, `limit`, and `before_id` filters. Use `next_before_id` to fetch the next page. `GET /api/reports/{id}` returns the saved record, including its expiry timestamp.
- `GET /api/reports/evidence` resolves the saved observations through the existing evidence engine. It accepts optional timezone-aware `as_of` for reproducible simulation. Route, fallback, recovery, comparison, analysis, and heatmap requests include saved evidence when `use_saved_reports` is true. An inline evidence snapshot supplies the common evaluation time when present. Saved and request-local source identities are separate. Both follow the existing conflict, expiry, physical geometry and endurance rules.
- SQLite retains expired reports so an older operational report cannot restore a newer expired outage. A fresh disagreement makes the fixture conflicting. Source labels are caller-supplied, and reports describe the synthetic mall. Phase A stores no images, raw OCR or account data.

### Completed Phase B · Reporting and evidence interface

- The Community reports panel submits structured observations at mapped landmarks and displays recent reports, source labels, expiry, and the aggregate community evidence state. Purple map markers open the corresponding reports. Community operational reports appear as **Reported operational**. Simulated inspection evidence has separate markers and details.
- A visitor can save a confirmed scanner review as a community report. The saved payload contains the landmark, fixture, disruption type, input-source label, observation time, and validity. The existing local scanner demonstration continues to use request-local evidence.
- **Include community reports in navigation** applies saved reports to routes, fallback checks, recovery, heatmaps, comparison, and analysis. It starts off and resets when loading guided scenarios. The panel refreshes every 30 seconds while visible, on returning to the tab, and after a save. A change affecting the remaining route is checked from the current position with the existing walking budget. Fallback-only updates leave the current route in place.
- The recent feed and map use the server's clock. When a journey includes a local simulation clock, that timestamp controls which saved reports navigation sees. The panel shows the latest 12 reports, with four in the unfiltered compact view and up to four community markers for the selected floor view. Reports remain local to the server's SQLite file and provenance is self-reported.

### Completed Phase C · Demonstration and evaluation

- Added the two-session walkthrough to **Community reports**. A report saved in one session is available in another session on the same local server. Navigation opt-in stays session-local.
- Added an eight-case evaluation using independent repository instances and temporary SQLite files. It checks duplicate identity, delayed observations, disagreements, the expiry boundary, later recovery, unchanged routes and mobility constraints. The reference run passed all eight cases with zero false clears and zero route constraint violations.
- Verified SQLite backup and reopening while retaining expiry and deduplication behavior. Documented local retention, caller-supplied source labels and the absence of per-report deletion. The local repository adapter and the permanent final-stage requirements above remain in place.

## V5 · Multi-building integration

### Phase A · Building architecture and JSON import

- [x] Scope compiled routing graphs and local report databases to a building. Keep V4 routes and report compatibility on Grandview Mall.
- [x] Validate and store versioned JSON building documents, report disconnected components, and keep estimated or unknown measurements out of verified routes.
- [x] Switch buildings and export documents through the catalog. Browser verification covered invalid import, valid import, schematic 3D, routing and return to the mall.

### Phase B · Building editor

- [x] Add PNG, JPEG and selected PDF page reference layers. PDF.js renders locally, and a chosen page is stored as a raster reference.
- [x] Calibrate plans with two manually selected points and a known distance. Place and move landmarks on the plan or by coordinates, configure connections and measurement provenance, and save a revisioned document.
- [x] Verify plan imports, calibration, generated routes, edit revision checks and narrow-screen controls. A reference scale does not turn dimensions into surveyed facts.

### Phase C · Integrated demonstrations and verification

- [x] Add original synthetic Northbridge Learning Centre and its reference plans. Add **From floor plan to accessible journey** to import a draft and compare routes after a measurement review.
- [x] Integrate building evidence, checkpoint recovery, scanner and saved reports, profile comparison, endurance, fallback routing, heatmaps and infrastructure metrics. Keep Grandview Mall and its fixed benchmarks available.
- [x] Document the dataset format, provenance, local storage and limits of the schematic renderer. Verify a local checkpoint.
- [ ] Optional OpenCV-assisted extraction is deferred. No image-based measurement inference is implemented. The permanent final-stage account, onboarding, profile privacy, everyday User Mode and public Judge/Demo Mode requirements remain above.

## V6 · Personalised experience

### Phase A · Authentication and accounts

- [x] Add guest access, registration, sign-in and sign-out with persistent, expiring server sessions.
- [x] Add a dedicated SQLite account repository and versioned migrations. Protect profile reads and writes by account identity. Keep public routing, report and building data independent of private profiles.
- [x] Add Argon2id hashing, login throttling, origin checks and session-bound CSRF protection. Verify session lifecycle, account isolation, guest routing and database migrations.

### Phase B · Mobility onboarding and editing

- [x] Guide visitors through six mobility types and a custom option, explicit measurements, pace and rest, optional routing preferences, and review before saving.
- [x] Reuse the protected account profile API. Existing saved profiles bypass onboarding and new visitors can return later. Keep drafts in memory and bind editor requests to the current session.
- [x] Retain compatibility with Phase A saved profiles and the V5 simulator. Phase C connects profiles to personalised navigation.

### Phase checkpoints
- [x] Phase C · Added saved-profile navigation with checkpoint recovery, shared evidence, voice guidance and bounded, clearable account history.
- [x] Phase D · Public Judge Mode with six presets, guided demonstrations and separate persistent simulation reports.
- [x] Phase E · Responsive mode headers, route example, map and demo shortcuts, focus restoration, labelled controls and status messages.
- [x] Phase F · Hardened storage boundaries, added account-scoped profile and history deletion, checked request isolation, routing and deployment constraints.
- [x] Phase G · Verified 126 Python and 29 Node tests, TypeScript, production build, Chrome workflows, multiple screen widths and previous Git references.

The permanent final-stage requirement dated 18 December 2026 still applies.

### V6 release handoff

This branch tracks the V6.0.0 source checkpoint in individual file commits. No publication is part of this release. Retain earlier tags and the existing cloud services.

For a future pilot, prioritise ownership verification, recovery, full account erasure and retention policy, trusted building and report permissions, accessibility field tests and persistent hosting. The profile removal control clears measurements and journey history. It does not delete the login account.

## V6.1 · Final Showcase Edition

### CP-01 · Guest Mode completed and verified

- Use Guest Mode as the single public simulator and expose Sign in, Create account, and Continue as guest at entry.
- Preserve the existing simulator and report isolation. Map legacy `mode=judge` and `mode=demo` to `mode=guest` while keeping the rest of the URL.

### CP-02 · Multiple mobility profiles completed and verified

- Make the active profile switcher prominent and directly accessible in navigation. Keep switching quick when no journey is active. Pause and verify a route before resuming an active journey under changed requirements.
- Explain functional differences between the five starters concisely. The existing 16 m demonstration limit is illustrative. It does not represent a medical default.
- If the final profile is deleted, show a deliberate empty state with a clear Create profile action. Do not regenerate deleted starters.
- Preserve existing profiles and journey history through migration, maintain account isolation, and keep the current profile constraints and routing engine.

Profile schema version 4 was verified against a temporary V6 database. Registration creates five editable profile records without selecting one. Migration preserves saved profiles and history. A profile switch within a journey pauses playback and preserves walking progress. Between waypoints the visitor confirms a landmark before receiving a new route. Individual deletion keeps journey history. Removing the final profile opens an empty state with custom creation available.

Verification passed 129 Python tests, 33 Node tests and the production build. Chrome exercised all five options and management on a synthetic account, end-of-list deletion and recreation, and desktop and mobile views with isolated databases.

### CP-03 · Final reliability improvements

- Reuse floor names from the active building dataset in Guest and User Mode. The imported three-floor fixture crosses two elevator connections. Grandview uses its existing renderer and guided demonstrations.
- Carry imported seating provenance into routing. Unknown and estimated seating cannot reset walking endurance, and missing aid-space dimensions have a separate diagnostic. Operational evidence must also support any required rest.
- Recheck live evidence at upcoming state-change boundaries. Relevant expiry pauses playback and preserves the current position, confirmed landmark and accumulated walking distance. Fallback-only changes update backups without replacing the primary path. Simulated demonstrations keep their scenario clock.
- Use read-only shared data in a public showcase by setting `GROUNDCONTROL_PUBLIC_DEMO_READ_ONLY=1` on public instances. The setting blocks persistent building imports, editing and report submission in every mode while retaining shared reads and session-local demos. Real-world permissions, retention, moderation, trusted provenance and public abuse controls remain future work.

Chrome verified the local production preview using synthetic fixtures, synthetic accounts and isolated databases. Desktop and mobile checks covered custom floor labels. The 23 m rest scenario distinguished measured from unknown seating, and real report expiry paused the West elevator journey and selected an East elevator alternative. Cross-account profile deletion was rejected.

### CP-04 · Final UI/UX polish

- Give User Mode a compact journey planner, keyboard-searchable places, a prominent profile switcher, and separate distance, duration and rest information. Keep measured profile constraints, exclusions and backups under a single disclosure.
- Place landmark confirmation and recovery with the map. Identify the destination, current floor and next instruction in text. Label the original route, affected segments and replacement after a disruption while preserving journey state and existing routing checks.
- Group Guest Mode tools by task. Keep benchmarks directly accessible, move optional building tools and guided demos into disclosures, and distinguish simulated conditions from shared observations.
- Separate floor-plan reference scale from measured navigation attributes. Distinguish local scanner results, human confirmation and the scope of the saved observation.

Chrome verification used synthetic accounts and isolated databases at desktop and mobile widths. Pointer-based plan calibration and physical-device and screen-reader validation remain limitations.

### CP-05 · Release corrections

- Keep Grandview as the sole default catalog entry. Preserve custom editing, normalized duplicate imports and the academic graph as a synthetic test fixture.
- Align lift cabin points, stair and escalator landings and the upper walkable floor with the modeled graph. Regression checks sample all same-floor segments against the procedural floors and obstacles.
- Recheck the active profile from a confirmed waypoint, retain walking progress during location correction, and clear stale notifications on arrival.
- Explain total travel, walking, relevant rest locations and profile-compatible stretches independently.
- Verified 134 backend and 39 frontend tests, TypeScript and the production build. Chrome exercised both wheelchair lift routes, 16/25/35 m endurance cases, custom import and calibration, profile retention and switching, scanner review and guided evidence and fallback scenarios.

### CP-06 · Hosted showcase

- Published the [V6.1 showcase](https://groundcontrol-v61.vercel.app/) from public source `57e6ab2`. The frontend and account gateway use HTTPS. The backend keeps private account data in persistent SQLite storage. Hosting configuration stays outside the repository.
- Verified registration, secure cookies, CSRF rejection, sign-out and sign-in in Chrome. All five starters persisted across a backend reload, including the selected powered wheelchair profile. The original session and a fresh sign-in both worked.
- From Main entrance to Cinema, manual wheelchair and crutch-assisted profiles used the 39.08 m West elevator route. Powered wheelchair and scooter profiles used the 45.88 m East route. The limited walking preset had no feasible trip under its demonstration settings.
- Guest Mode recovered from a simulated West elevator outage via the East elevator. Conflicting reports, expired breakdowns and fresh evidence produced distinct states. Shared imports, edits and report submissions returned HTTP 403 as intended.
- Verified 135 backend and 39 frontend tests, TypeScript and the production build. The single worker briefly returned HTTP 502 during reload. Check both health endpoints after maintenance before testing sign-in.
