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

Remaining limitations include user-reported landmarks and walking estimates, a finite synthetic graph, and session-local disruption reports. V4.1 covers camera capture and OCR in the simulation. Real-building positioning and community reporting remain outside V4. The final-stage authentication, persistent mobility profiles, simplified User Mode and separate Judge/Demo Mode requirement above still applies.


## V4.1 computer vision and OCR

- [x] Add optional camera capture, file upload, labelled samples and speech feedback. Release the camera stream after capture, cancellation or panel close.
- [x] Load local English OCR and COCO object detection only when requested. Keep input images and OCR text in browser memory, with no automatic evidence writes.
- [x] Require visitor confirmation of the landmark and disruption. The existing evidence snapshot carries scanner provenance and expiry, preserves independent simulated inspection sources, and keeps uncertain passages out of verified routes.
- [x] Demonstrate the elevator outage and an ambiguous image. Evaluate pinned models with fixed samples covering blur, lighting, unrelated signs and possible obstructions.
- [x] Preserve V4.0 and the earlier versions. Save V4.1 as a local checkpoint.

The scanner handles English notices and selected COCO object labels. It does not evaluate physical clearance, authenticate reports, or establish real-world accessibility. The permanent final-stage requirement above remains in effect.
