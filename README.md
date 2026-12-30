# GroundControl

**Navigation that adapts to you**

[Open GroundControl](https://groundcontrol-v61.vercel.app/) · [Try Guest Mode](https://groundcontrol-v61.vercel.app/?mode=guest) · [Check API health](https://groundcontrol-v61.vercel.app/api/health)

GroundControl plans indoor journeys around the visitor’s equipment, turning space, rest needs and current infrastructure evidence. User Mode applies a saved profile. Guest Mode lets guests compare routes, simulate failures and explore building models. Both modes share one navigation engine.

Start with [local setup](#run-locally). This repository contains the public V6.1 source export. The two included buildings, visitor movement, checkpoint positions and evaluation scenarios are synthetic. Imported measurements come from the document author. A feasible simulated route does not certify an accessible building.

## Accounts and mobility profiles

Use **Sign in** to create an account or resume a session. **Continue as guest** opens the existing simulator. Register with an email address and a password of at least 12 characters. A session lasts seven days from sign-in. Signing out revokes the current browser session on the server.

After registration, choose **Manual wheelchair**, **Powered wheelchair**, **Mobility scooter**, **Crutch-assisted mobility**, or **Limited walking endurance** to plan a journey immediately. These are editable, illustrative starters. The 16 m walking limit comes from an existing mall demonstration and should be adjusted to personal needs. **Create a custom profile** opens the functional mobility editor.

Use **Active mobility profile** on the navigation page to switch quickly before a trip. During an active trip, confirm the change and resume only after the remaining route is checked. Between waypoints, confirm your location at a safe landmark before continuing. **Manage profiles** lets you create, edit, rename, duplicate, and delete profiles.

Install the dependencies using [Run locally](#run-locally). Launch the API and frontend preview in separate terminals from the V6 worktree.

```sh
.venv/bin/python -m uvicorn server.main:app --host 127.0.0.1 --port 8006
```

```sh
npm run build
GROUNDCONTROL_DEV_API_URL=http://127.0.0.1:8006 npm run preview -- --port 5179 --strictPort
```

Open [the V6 preview](http://127.0.0.1:5179/). Use the same hostname on subsequent visits because the session cookie is host-only.

- Private accounts, sessions, mobility profiles and throttling records use `.groundcontrol/accounts.sqlite3`. Set `GROUNDCONTROL_ACCOUNT_DB` to choose a dedicated file on a private persistent volume. Keep it separate from the building and report databases. The account repository uses transactional SQLite schema revisions via `PRAGMA user_version`. V6.1 schema version 4 migrates saved profiles as active and preserves journey history. New accounts get five separate starters in the registration transaction. Signing in again does not recreate removed starters. Back up the account database before upgrades and restrict access to backups.
- Passwords use Argon2id. The server retains a digest of each session token. The browser uses an HttpOnly, SameSite=Lax cookie and keeps its session-specific CSRF token in memory. Account writes require the exact application origin and a custom request header. Profile writes and logout additionally require the CSRF token. The profile editor also sends this token on reads to reject stale tabs after a session change. Registration and login have per-address and per-email attempt limits.
- The authenticated `/api/account/profiles` endpoints manage the signed-in account’s profile collection and active selection. Account profile data and public simulator settings are isolated. User Mode submits the active functional parameters to the routing engine, and the public simulator uses its own trip settings.
- Local authentication works on HTTP loopback. For HTTPS hosting, serve `/api/account/*` through the same HTTPS origin as the frontend, set `GROUNDCONTROL_ACCOUNT_ORIGIN` to that exact origin, and configure the trusted reverse proxy to preserve the public host and communicate the original HTTPS scheme. Secure cookies are enabled for HTTPS. The V5 split-origin deployment should keep serving its existing app.
- Email verification, password reset and account deletion UI remain pending. The showcase blocks shared writes. Local installations can enable them.

## V6 · User Mode

Sign in and choose a profile. Choose a building and search for places by name or floor. The journey preview checks the saved measurements, rest needs, reports and backup options. Start navigation to follow simulated movement. Confirm a landmark or use **I'm stuck** to recover. **Scan an obstacle** uses local camera or upload processing and requires confirmation. A shared report can affect later journeys. Community evidence refreshes every 30 seconds while the page is visible.

The private account database records the eight most recent distinct origin and destination pairs with building identifiers and labels when navigation starts. Clear the list from **Recent journeys**. The history omits timestamps, camera data and location trails.

## V6.1 · Guest Mode

Select **Continue as guest** (`?mode=guest`) to open the simulator directly. Guest Mode needs no account or profile setup. Earlier `?mode=judge` and `?mode=demo` links still open the same simulator. Compare the two wheelchair profiles from Main entrance to Cinema. Select **Try walking endurance** for seating, **What if something goes wrong?** for recovery, **Experience the Difference** for lift failures, and **Can you trust this route?** for uncertain evidence. Use **A report changes the next trip** with two tabs for shared observations. Open **Building tools** to import or create a custom building. Use **Benchmarks** to switch between disruptions, evidence and checkpoint scenarios.

The same routing engine serves both modes. Guest Mode uses device-local demo edits and retains the existing demo report header for a separate persistent report directory beside the visitor report database. Simulation toggles stay in the current page. Building imports and edits are shared. Only upload non-sensitive floor plans. All walkthroughs and benchmark outcomes are simulations.

### Imported buildings, rests and live evidence

Destination labels use the floor names supplied by the selected building. Imported seating must be marked measured before a planned rest can reset walking endurance. Profiles that require space beside a seat also need a measured clearance that fits. Operational reports cannot supply missing dimensions. Grandview retains its original model and demonstrations.

Live evidence is rechecked at the next known expiry, alongside periodic report refresh. If a remaining dependency loses verification, simulation playback pauses while GroundControl checks the route from the current position and remaining walking budget. Unrelated changes need no reroute. If only a fallback changes, GroundControl can reassess backups without replacing the route. Expired evidence is shown as stale while awaiting the server, and an uncertain route can be previewed without activating guidance. Guest evidence walkthroughs retain their own simulated clock.

### Grandview Cinema route

With the manual wheelchair profile, Main entrance to Cinema via the West elevator measures **39.08 m of total travel**, including **34.48 m of walking** and **4.6 m of lift travel**. A 35 m allowance leaves about **0.5 m** on arrival. Limits of 16 m and 25 m cannot complete this journey with the default seating configuration. Diagnostics show the approach to each relevant bench and the walking distance remaining from that seat without another rest. Lift travel leaves the current walking allowance untouched.

### Navigation and accessibility

In User Mode, search for a place or floor, use the arrow keys to highlight a result, then press Enter. Escape closes the suggestions or dialog. Starting navigation focuses landmark confirmation and recovery above the map. The recommended route shows distance, estimated time, applicable rest stops and remaining continuous walking capacity. Open **Requirements, exclusions and backups** for profile dimensions, rejected paths and recovery options.

When a route changes, the overview shows the original path, affected segment and replacement as separately labelled paths. GroundControl keeps the current walking progress and rechecks the route against the active profile. Use **View map** or **Trip controls** to move between the map and planner on a small screen. In Guest Mode, jump to the map, planner or guided demos. Reduced motion limits visual transitions, and visitors control simulation playback.

The building editor separates floor selection, reference scale and navigation measurements. Use the landmark selector and coordinate fields for keyboard editing. Scale calibration currently uses two points selected on the plan. The scanner separates recognition from confirmation and explains whether the report applies to the current journey or is saved for community use.

## V6.1 CP-06 · Hosted showcase

Use **Continue as guest** to explore without an account. Use a demonstration account to try the five starter profiles and saved journeys. Avoid real personal or medical information.

The hosted app allows simulated disruptions and rerouting. It blocks shared building imports, saved building edits and persistent community reports. To test those writes, use an isolated [local installation](#run-locally). See the [showcase guide](docs/SHOWCASE_DEPLOYMENT.md) for hosting requirements and limits.

## V6 · Privacy and production requirements

Deleting one profile keeps the account’s journey history. Deleting the active profile ends the route plan and opens profile selection. If all profiles are gone, choose **Create a custom profile**. **Manage profiles → Clear mobility profiles and journey history** removes all saved mobility profiles and recent journeys after confirmation. Sign-in credentials and shared reports remain. Use **Clear history** to keep the profiles. Server sessions expire after seven days and expired rows are pruned on subsequent sign-ins. Throttling buckets are hashed and pruned on subsequent attempts after 15 minutes. Database backups need a separate expiry policy.

Use a single HTTPS application origin, proxy account requests without changing Host, trust forwarded scheme and client address only from a configured reverse proxy, and apply request size limits. Configure `GROUNDCONTROL_ACCOUNT_ORIGIN` for the exact origin. Set `VITE_API_BASE_URL` only for a separate public simulation API, and restrict `GROUNDCONTROL_CORS_ORIGINS` to the intended frontend. Account requests always use the same origin. Exclude request bodies, cookies and CSRF headers from logs. Only serve the built dist directory. Existing cloud files target earlier releases.

Keep `GROUNDCONTROL_ACCOUNT_DB`, `GROUNDCONTROL_BUILDING_DB` and `GROUNDCONTROL_REPORT_DB` on separate private paths outside served directories on persistent disk. Include the judge subdirectory and per-building files in backup plans. SQLite is for one host with modest write concurrency. Multiple replicas need a shared transactional store such as PostgreSQL, versioned migrations, unique report constraints, coordinated throttling, a tested data transfer and restore drills.

For a public showcase, set `GROUNDCONTROL_PUBLIC_DEMO_READ_ONLY=1` on the API. Building imports, saved edits and report submissions return HTTP 403 in all modes. The building catalog, report reading, routing, local scanner and session-local disruption demos remain available. To demonstrate shared report submission or save an imported floor plan, use an isolated local instance with the flag unset. Use fresh showcase databases and publish only synthetic or approved building documents and reports. This flag protects shared writes. It leaves account registration, shared reads, moderation and request-rate controls to the existing application and hosting configuration.

This is a demonstration with synthetic buildings. Verification of email ownership, password recovery and deletion of the login account are absent. Address impersonation, lockout and erasure requirements before accepting real accounts. Enabling public shared writes requires ownership-based authorization, abuse prevention, moderation and retention rules. The Guest Mode report header selects a simulation namespace and grants no permissions. Public routing receives functional measurements without identity. Sign out before handing a shared browser to someone else.

## Local V6 release and roadmap

For verification, use Node 22 and Python 3.11 with the virtual environment activated. Run `npm test` for Python and Node regressions, then `npm run build` for TypeScript and Vite. No standalone lint task is configured.

At release, 126 Python and 29 Node tests passed. Chrome checks used synthetic accounts and isolated simulation databases. The 17-case evidence benchmark found 17 initially verified trips, 11 successful recoveries, six stranded journeys, zero mobility violations and zero unnecessary replans for evidence-aware routing. Initial feasibility does not guarantee recovery. Reproduce the scenarios in **Can you trust this route? → View evidence benchmark**.

Before any public pilot, implement the account lifecycle and moderation requirements above. Validate with screen reader users and physical mobile devices, then independently survey any real building, establish report provenance and review safe assistance procedures. See the [implementation plan](IMPLEMENTATION_PLAN.md#v61--final-showcase-edition) for V6.1 checkpoints.

## V5 building integration

Grandview Mall is the only default building. Open **Building tools** to import a dataset or create and edit a building. Importing the same normalized document opens the existing model. Use a distinct name when creating an intentional copy.

The [Northbridge JSON fixture](data/academic.json) provides a reusable synthetic example with two floors and reference plans. It is available as a manual import and for multi-floor regression tests. All measurements and reference images in this example are fictional. Use **Export building JSON** to save an imported document.

### Import and edit

1. In the editor, choose a floor and upload a PNG, JPG or PDF. Select the PDF page before uploading. Rendering happens in the browser and stores the selected page as a raster reference. Mark two points and enter a known distance to calibrate that layer. The plan scale does not supply doorway width, ramp slope or turning clearance.
2. Add or move landmarks on the reference or by entering coordinates. Choose entrances, destinations, elevator landings, or seats. Connect landmarks and enter measured widths, thresholds, door operation, surface, turning clearance, elevator cabin size, or step counts where applicable. A ramp’s slope is derived from the entered elevations and run. Mark estimated and unknown values explicitly.
3. Save and open the building. The app validates the document, generates its graph and schematic 3D view, and warns about disconnected groups.

The version 1 document uses metres, zero-based consecutive floor IDs, a shared floor height, and plan coordinates centred in each floor footprint. Connections are undirected. Room footprints are optional rectangles. Reference plans are optional embedded PNG or JPEG images. JSON can also carry initial time-bounded fixture observations. The editor saves revisions and supports saving a separate copy. An old browser session must reload after another session saves a newer revision. Each building has separate evidence and persistent report storage. The old Grandview report database remains in its original location.

The generic 3D view is a schematic generated from floor slabs, room footprints and paths. It does not reconstruct walls or infer measurements from images. Measured status records the author’s declaration. Accessibility conclusions depend on the quality of the supplied survey and evidence. The hosted showcase has one backend worker and no authenticated survey provenance. OpenCV-assisted extraction is deferred.

## V4.2 community reporting

Open **Community reports → Cross-session demonstration and evidence checks**. With a fresh report database, use one session to plan Main entrance to Cinema with the manual wheelchair profile. Enable **Include community reports in navigation**. Open the second session from the walkthrough and submit a five-minute West elevator outage. The first session can see the report after a refresh and use the East elevator if available. Both sessions share the same local server and SQLite file. Manual submissions, including the walkthrough report, remain in that file. The walkthrough uses simulated infrastructure and self-reported source labels.

Select **Run isolated evidence checks** to replay eight fixed cases on temporary SQLite files. The run checks duplicate retries, disagreements, delayed reports, expiry, later availability, an unrelated report and an incompatible lift. It compares each route with a baseline using the same profile and no saved reports. A false clear means a fixture expected to be blocked or uncertain became operational in the evidence result or appeared in the recommended route. The local reference run passed **8 of 8** with **zero false clears** and **zero route constraint violations**. These cases exercise deterministic simulation behavior.

The server retains expired records because they can still affect evidence resolution. There is currently no per-report deletion or source authentication. To try an empty reporting session, launch the backend with `GROUNDCONTROL_REPORT_DB` set to a separate SQLite path. For local copies, SQLite’s backup operation preserves evidence history and duplicate identity. The regression suite verifies reopening a backup in a separate file.

## V4.1 accessibility scanner

Run the V4 local setup below, then open **Accessibility scanner** in the route planner. Start the camera explicitly, upload a JPEG, PNG or WebP up to 20 MB, or choose a labelled sample. The camera works on localhost and secure origins that allow camera access. A denied or unavailable camera leaves upload and sample scanning available.

1. Capture a still. The scanner displays editable English OCR text and possible object labels. A scene that lacks a clear, current disruption notice asks for clarification.
2. Confirm the landmark, affected infrastructure, and present disruption. Choose a validity of 5, 15, or 30 simulated minutes. Machine output alone creates no evidence. Photos, frames, and extracted or corrected text stay in memory in the browser. Only the confirmed fixture, report type, source, time and validity reach the local simulation API.
3. **See it. Report it. Reroute.** demonstrates the West elevator closure and a route via the East elevator, supported by a separate simulated inspection. Scan the ambiguous maintenance scene, then discard it to keep the journey and evidence intact.

Tesseract.js 7.0.0 uses the English best-int trained data and a Web Worker. The notice matcher covers *out of service*, *elevator closed*, *under maintenance*, *entrance closed*, and *temporary obstruction*. EfficientDet-Lite0 int8 runs through MediaPipe Tasks Vision 0.10.17 on the browser CPU. The same MediaPipe version was already a transitive dependency of the 3D app. Its COCO labels include chairs, benches, couches, suitcases, backpacks and potted plants. Generic cardboard boxes are outside those labels. A detected object cannot establish obstruction, clearance, doorway width, ramp slope or wheelchair fit. The model files load from the app only when a scan runs, and the scanner uses no paid services or third-party recognition endpoint. [Model and sample provenance](public/scanner/SOURCES.md)

### Scanner evaluation

Open **Sample evaluation** and select **Run sample evaluation** to rerun eight fixed samples with the same models and settings. The clear, blurred and dark images use one source photo. They test degradation on that photo rather than generalisation across unrelated signs. The set includes an entrance closure, irrelevant wayfinding, a chair in a passage, a maintenance alcove with a chair, and a scheduled closure. A visible object label counts once per image. The evaluation scores missed and extra labels. It lists a failed model separately from a negative result.

| Measure | Matched | False positives | Misses |
| --- | ---: | ---: | ---: |
| Current notice phrase | 3 of 4 | 0 | 1 |
| Annotated object label | 4 of 4 | 0 | 0 |

Chrome identified the clear and low-light elevator notices and the entrance notice. It missed the 9 px blurred version. Both chair scenes returned chair and potted plant, which illustrates why the visitor has to decide whether there is a current obstruction. On the local reference run, warm total scan time ranged from 389 to 662 ms, and the first scan took 1,098 ms including model initialization. The first scan loads about 21 MB of uncompressed model and runtime assets from the local app. Timing depends on the device and cache. This small synthetic set does not establish field accuracy.

## V4 checkpoint navigation and recovery

V4 is local on `development/v4`, based on `v3.5.0` (`d105fa4`). Install dependencies in the V4 worktree using [Run locally](#run-locally). Start the API and frontend in separate terminals to leave other versions running.

```sh
.venv/bin/python -m uvicorn server.main:app --host 127.0.0.1 --port 8002
```

```sh
npm run build
GROUNDCONTROL_DEV_API_URL=http://127.0.0.1:8002 npm run preview -- --port 5175 --strictPort
```

[Local V4 preview](http://127.0.0.1:5175/) · [V4 API health](http://127.0.0.1:8002/api/health)

- In **What if I get lost?**, walk to reception, notice the location is still estimated, confirm the landmark and report the West elevator outage. Follow the verified recovery through the East elevator.
- **Confirm or correct landmark** asks for a visible checkpoint. Choose a known approach when you can. If the approach is unknown, a departure requires verified space to turn. The simulator carries walking distance forward and lets you add extra distance walked while off-route.
- **I'm stuck** handles a missed landmark, blocked link, unavailable elevator, need to rest, failed turn or unexpected position. Reports are scoped to the current journey. A usable itinerary stays in place. Otherwise the existing profile, evidence and endurance checks verify an alternative or a suitable reachable seat. A seated detour only resets the walking allowance when the simulated rest completes.
- **First person** shows the next named landmark, distance along the route, and relevant doors, ramps, steps, and rests. The optional speaker button reads the current instruction in browsers with speech synthesis. **Third person** and **Overview** remain available.
- Movement, landmarks and route measurements describe the synthetic mall. A location is confirmed by the visitor. The application receives no GPS or live building signal. If a destination is unreachable, a rest recommendation is a support option, and the app offers practical next steps without claiming that venue assistance is available.

### Checkpoint benchmark

In **Routing benchmark → Checkpoints**, both strategies face the same nine fixed scenarios and disruption reports. The baseline replans from an assumed position. Checkpoint recovery uses the confirmed node and keeps a feasible remaining itinerary. The benchmark checks the actual origin separately from physical mobility violations, counts a verified rest separately from destination recovery, and measures mean compute time without browser or network latency.

| Strategy | Destination recovered | Stranded | Verified rest options | Incorrect origin | Mobility violations | Unnecessary replans |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Replan from assumed position | 5 / 9 | 4 | 0 | 2 | 0 | 3 |
| Confirmed checkpoint recovery | 7 / 9 | 2 | 1 | 0 | 0 | 0 |

The audit preserves the six V3.5 stranded cases at their original event position, approach, accumulated walking distance, closures, and evidence timestamps. None has a verified route to its original destination. Four allow a verified detour to Garden seating. The two west-bench cases have no suitable reachable seat within the remaining 6.932 m. The dashboard computes the outcomes and shows the reason for each case.

## V3 local review

V3.1 updates the visual identity and procedural mall. V3.2 adds editable mobility presets, personalized routing, and side-by-side trip comparisons over the existing mall graph. V3.3 adds walking endurance, rest-aware routing, and bench availability. V3.4 adds proactive failure checks, live recovery, and a strategy benchmark. Tags `v3.1.0`, `v3.2.0`, `v3.3.0`, and `v3.4.0` preserve the V3 milestones. V3 uses its own frontend project and API service.

From `development/v3`, install the project dependencies as described below. Use a terminal for the API.

```sh
source .venv/bin/activate
python -m uvicorn server.main:app --host 127.0.0.1 --port 8001
```

From a second terminal, start the frontend on its own port.

```sh
GROUNDCONTROL_DEV_API_URL=http://127.0.0.1:8001 npm run dev -- --port 5174 --strictPort
```

Open [GroundControl V3](http://127.0.0.1:5174/). Choose **First person** in the camera control to see the shop signs, floor finish and elevator cabin at visitor height. The glazing, signage and lift door motion are procedural visuals. Elevators, thresholds, and ramps use the same synthetic dimensions as the routing engine.

## Personalized mobility comparison

1. Load the demo to set **Main entrance → Cinema**, then select **Compare profiles**. The default manual wheelchair fits the west elevator. The default powered wheelchair needs the wider east elevator landing and door.
2. Expand **Customize profile**. Change equipment length to **1.42 m** or required turning space to **1.70 m** to test a switch from the west elevator to the east. Set maximum ramp slope to **5%** to test washroom reachability.
3. Select **Show route**, **Play route**, or **Show heatmap** on either result to inspect it in the mall. Expand **Excluded infrastructure** to review the engine's decisions. Add the **Lounge ramp** to compare its impact for both profiles. Open **Infrastructure analysis** for the selected profile's detailed detours, link dependencies, and changes in reachability.

The six presets cover manual wheelchair, powered wheelchair, mobility scooter, older adult, crutches, and pedestrian. Set dimensions in metres and slope in percent. Physical requirements determine which paths are eligible. Preferences add a ranking cost to verified paths. The browser stores edited presets on the current device. It sends only the active functional settings and scenario to the local calculation API, which does not persist them. **Load demo** uses the original manual wheelchair settings for the walkthrough and preserves saved edits.

## Walking endurance demo

1. Select **Try walking endurance** in the route planner. An older visitor with a **16 m** continuous walking limit travels from the main entrance to Garden café. The **18.6 m** conventional route exceeds that limit. The **24.5 m** verified route includes a **45 s** rest at the west concourse bench.
2. Start the simulation and use **First person** to see the rest approach and countdown. Disable the west bench under **Resting areas** to reassess the route from the visitor’s current position. Restore the bench to run the trip again.
3. Select **Compare profiles** to compare journey time, rests, reachability, and heatmaps with a pedestrian on the same trip.
4. Add the **East concourse bench** in **Infrastructure Analysis**. From the demo origin, reachability rises from **3 of 11** to **6 of 11** for the endurance-limited visitor. Select **East exit** in the route planner to inspect the itinerary through all three seating areas.

Under **Customize profile → Walking and rest**, set a maximum continuous distance, walking speed, rest duration, and seating requirements. The limit is optional. **Prefer routes with seating** favours verified routes with suitable seats nearby, even when no rest is necessary. Preferred routes weigh movement, walking preferences, and scheduled rest time. Infrastructure analysis measures the shortest physically verified trips, including any required detours to seating.

A planned seat visit resets walking distance after its timed rest finishes. Walking distance carries forward during route reassessment, including any necessary clearance of the current segment. An elevator ride adds time and preserves the existing walking distance. The journey estimate uses modeled route length and entered pace, a fixed elevator allowance, and scheduled rests. Playback is accelerated. The visitor pauses at the marked bench approach. Rest availability and seat features are synthetic, and the model omits queueing, elevator wait times, fatigue variation, and seat transfers.

## What if something goes wrong?

1. In the planner, select **What if something goes wrong?**. This loads the Main entrance → Market trip for a manual wheelchair profile with a **28 m** continuous movement limit and the east bench installed.
2. The shortest feasible route is **40.3 m** and depends on the east bench. The **41.3 m** resilient route plans a stop at Garden seating. In **Journey resilience**, expand Garden seating to preview its fallback from the approach. The east bench can still be reached within the visitor’s remaining distance.
3. Select **Walk to Garden seating**, then **Close Garden seating** once playback pauses. The navigator keeps the original route visible in coral, highlights the recovery route, and reports the **3.1 m** extra remaining travel. Try closing the main entrance after leaving it. The visitor keeps the active route when the closure does not affect it.
4. Open **View benchmark** to run the ten simulated disruptions. Expand **Scenario results and assumptions** for outcomes by strategy. Numbers are computed on demand from the current code and the fixed scenarios.

**Shortest feasible route** ranks by distance. **Lowest physical effort** uses a synthetic cost based on movement distance, stair use, ramp rise, manual doors and turns. **Most resilient route** ranks by dependencies with unavailable recoveries, failed checkpoint checks, worst additional recovery distance, effort, and distance. **Balanced recommendation** weights those trade-offs alongside profile preferences and rest duration. All four interactive choices use the same hard constraints.

Each represented doorway can close independently of a ramp or corridor that leads to it. Rest availability affects the ability to reset the walking counter at a bench. The planner tests one failure at a time at departure and before each first or repeated use of a fixture. It retains arrival direction and walking distance since the last completed rest. Recovery from inside a segment prefers continuing to the next safe waypoint when feasible. Mid-segment turning requires surveyed clearance on a level passage. An occupied lift clears to the nearer landing. The simulator keeps the visitor at the current position when it cannot verify a safe recovery.

The resilience search compares up to 12 distinct candidates from distance, effort, and profile ranking, plus paths that avoid a candidate dependency. It checks modeled waypoints and individual failures. The synthetic effort cost is a comparison tool rather than clinical effort. The benchmark counts unique constraint violations in the travelled prefix and proposed recovery, and marks any unsuccessful journey as stranded. Recovery distances average successes. Compute time includes initial planning and recovery, excluding validation and network time. Results are specific to the fixed synthetic scenarios.

## Get the code

Use Node.js 22.x and Python 3.11.

```sh
git clone https://github.com/Tanush1704/Ground_Control-CodeSolstice.git
cd Ground_Control-CodeSolstice
```

## Run locally

Install the dependencies in the project directory. Local development works with the defaults in [.env.example](.env.example).

```sh
npm ci
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

Start FastAPI in the activated environment.

```sh
python -m uvicorn server.main:app --host 127.0.0.1 --port 8000
```

Start Vite in a separate terminal.

```sh
npm run dev
```

Vite proxies relative API requests to FastAPI on port 8000. To change the local target, copy `.env.example` to `.env.local` and set `GROUNDCONTROL_DEV_API_URL`. Keep `VITE_API_BASE_URL` unset for local proxying. [Local app](http://127.0.0.1:5173) · [Local OpenAPI console](http://127.0.0.1:8000/docs)

```sh
npm run build
npm test
```

Run the tests from a terminal with the virtual environment activated. To serve the build locally, run `npm run preview` with FastAPI still running.

## Experience the Difference

Open Guest Mode and select **Experience the Difference**. Use the action button to advance each of the ten steps. Use the left arrow to revisit a step or the close button to leave the walkthrough. The walking previews stop at a waypoint so the presenter can trigger the next outage at their own pace.

1. Introduce the wheelchair visitor, select **Cinema**, and compare the stair route with the **West elevator** route.
2. Enter first person, disable the **West elevator**, and follow the recalculated path toward the **East elevator**.
3. Show the **Heatmap** and disable the **East elevator**. The planner shows **No accessible route available** and the visitor stops at a safe waypoint.
4. Restore both elevators and install the **Lounge ramp**. Open **Infrastructure analysis** to see reachability rise from **10 of 11** to **11 of 11** destinations for the default wheelchair scenario. The quiet lounge becomes newly accessible.

**Load demo** opens the same starting scenario for free exploration. **Camera view** switches between Overview, Third person, and First person. Visitor views automatically follow the graph and show the next turn, destination and current floor, elevator instructions, and closure warnings. The first-person eye height is 1.12 m for the wheelchair profile, 1.53 m for the older adult, and 1.64 m for the pedestrian.

## Manual controls

1. Select **Load demo**. The wheelchair visitor starts at the main entrance with the cinema on the first floor as the destination. The dashed lavender route takes the stairs and the Chartreuse route takes the west elevator.
2. Select **Start simulation**. Click **West elevator** in Infrastructure controls to disable it while the visitor is moving. The model marks the outage in Detour Coral and the route switches to the east elevator from the visitor’s next safe waypoint. Pause or reduce playback speed to inspect the change.
3. Open **Infrastructure analysis**. The west elevator row reports how many destinations need a detour and the average increase in travel distance. Disable the east elevator as well to see the first-floor destinations become unreachable from the main entrance for a wheelchair user.
4. Restore an elevator and compare the live metrics to baseline. Select **Lounge ramp** under **Test an improvement** to add the proposed ramp and make the quiet lounge reachable. Use **All controls** to test corridor closures, the existing washroom ramp, and an atrium obstacle. In Analysis, select **Reset infrastructure** to restore the original configuration and repeat an experiment.

In Overview, drag to rotate, right-drag to pan, and scroll to zoom. The viewport also has floor, overhead, zoom, and camera reset controls.

## Heatmap and comparison

The **Heatmap** and **Routes** controls work independently. Heatmap calculations use the selected origin, profile, and current infrastructure. The legend counts graph nodes, which include intermediate waypoints and destinations.

| Colour | Criteria |
| --- | --- |
| Chartreuse | Reachable through verified connections |
| Lavender | Reachable with a verified route at least 5 m and 25% longer than the open conventional route, or reachable only while an individual elevator or ramp is available |
| Detour Coral | Unreachable node or a link that is closed, unsuitable for the profile, or disconnected |
| Grey | Pending evaluation or a link or point with insufficient measurements |

The comparison shows original and current reachability, the change in percentage points and relative percent, newly accessible destinations, and bottlenecks. Average trip distances use the reachable destinations in each scenario. The comparison also reports the distance change for the destinations reachable in both scenarios, so changes in the destination set do not mask detours.

## Architecture

### GroundControl V6

- `src/bootstrap.ts` resolves the active building before importing the UI. `src/main.tsx` chooses the public judge experience or `AccountAccess`. Changing building reloads the selected graph and resets the trip.
- `server/accounts.py` authenticates the session. `server/account_store.py` owns versioned private tables for credentials, sessions, profiles, attempts and journey summaries. Account data comes from the session identity. Public endpoints do not look up a visitor by account ID.
- `UserMode.tsx` and the public planner both drive `src/simulation/store.ts`. It retains leg position, direction and walking distance on replans. Sign-out aborts pending work and clears the personal simulator. Public calculations send only scenario inputs with cookies omitted.
- `server/main.py` binds requests to a building, resolves survey and optional saved or local evidence and passes it to the shared routing services. `server/personalized.py` checks geometry before preference ranking. `server/endurance.py` tracks walking between suitable rests. `server/resilience.py` evaluates recovery options. `server/recovery.py` handles landmark correction. Uncertain alternatives remain diagnostic.
- `server/report_api.py` selects separate SQLite report files by mode and building. Judge profile customisations persist in a dedicated local browser key. Neither sign-in credentials nor private profiles belong in browser storage.

### Simulator and earlier releases

| Location | Responsibility |
| --- | --- |
| `data/mall.json` | Shared source for floors, rooms, route nodes, synthetic measurements, infrastructure features, and the preset demo |
| `data/mobility-presets.json` | Shared functional defaults and visitor presentation settings |
| `server/personalized.py` | Directional maneuver checks, verified path ranking, and structured routing decisions |
| `server/endurance.py` | Walking-distance state, suitable rest actions, and Pareto search within verified routes |
| `server/resilience.py` | Dependency sampling, strategy ranking, and verified recovery prefixes |
| `server/benchmark.py` | Fixed disruption scenarios and measured outcomes for four strategies |
| `server/routing.py` | NetworkX graph, Dijkstra and A* routes, dependency tests, heatmap classification, and before-and-after analysis |
| `server/main.py` | FastAPI route, analysis, heatmap, profile comparison, and health endpoints |
| `src/simulation/` | Scenario requests, shared coordinates, procedural geometry, Zustand state, motion, and visitor guidance |
| `src/components/` | React and Tailwind controls, three camera modes, projected labels, route and heatmap layers, and analysis views |
| `server/test_routing.py` | Routing, infrastructure failures, profile constraints, heatmap, and metric regression tests |
| `server/test_personalized.py` | Measurement checks, direction-dependent turns, unknown measurements, preferences, and elevator outage regressions |
| `tests/simulation.test.mjs` | Motion, closure egress, room-wall clearance, camera height, floor changes, and turn guidance |

The conventional path uses Dijkstra on open edges by distance. The personalized path uses Dijkstra on states that retain the incoming connection. It checks available clearance for maneuvers above 30°, using the larger of the required turning space and the equipment diagonal. Missing measurements stop verified traversal and can appear as unverified on the heatmap. Legacy V2 API requests using the original profile IDs retain their A* rules. All calculations use the same mall graph. The all-floors overview separates the levels for visibility. Visitor cameras use the physical floor heights of the model and the same edge-by-edge position as the avatar.

A scenario stays in the client, and API requests carry the active feature state. During a change, motion pauses while the next plan is calculated. A moving visitor on an unaffected edge completes the current leg before taking the new route. When the visitor is already paused and loses the route, they hold position unless the current segment needs to be cleared. A visitor already inside an affected edge clears to the same side of a simulated barrier or the nearest elevator landing. Motion rejects any new entry onto a closed edge. Elevator cabin and landing nodes follow the same coordinates as their 3D geometry. Reset returns the visitor to the selected origin, and Load demo also restores the default infrastructure.

Analysis compares the current scenario with the original mall for the same origin and visitor profile. Reachability counts marked destinations and excludes the starting point. Average accessible travel distance uses the shortest verified physical route to each reachable destination so infrastructure analysis is comparable with or without routing preferences. Additional distance compares paired routes to destinations reachable in both modes. A managed link is critical when disabling it makes a currently reachable destination inaccessible. The dependency list also reports detours, so an outage can have a measured impact when a backup remains available.

## V3.5 environmental evidence

Open **Can you trust this route?** in the route planner. The walkthrough compares the unverified West elevator shortcut with the recently verified East route, creates a corridor conflict, advances a breakdown past expiry, and restores the West route with fresh observations. Closing the West elevator then demonstrates a verified recovery via the East elevator.

The **Environmental evidence** panel shows simulated fixture status, source, observation time, validity, and optional measurement uncertainty. Select a map marker to see the report. Add observations or advance the fixed simulation clock to test expiry. The scenario stays in the browser session, and the API evaluates one snapshot per request. The model uses synthetic reports for Grandview Mall.

| State | Routing interpretation |
| --- | --- |
| Verified | A current operational report permits further mobility checks. Recently verified fixtures have lower ranking costs. |
| Stale | Usable evidence expired or the remaining operational report predates a breakdown. |
| Unavailable | A current simulated breakdown blocks traversal. |
| Unknown | A monitored feature has no observation by the evaluation time. |
| Conflicting | Current simulated reports disagree. |

Stale, unknown, and conflicting fixtures can appear in penalised diagnostic alternatives. The planner labels those routes **Preview only** and excludes them from playback, verified fallbacks, and verified reachability totals. Diagnostic routes still require known geometry and confirmed rests. Expiry alone cannot reopen an unavailable fixture. Simulated closures take precedence, and existing hard geometry and walking endurance rules apply while finding alternatives. Unmonitored features use the existing synthetic scenario defaults. Unrelated or clock-only changes leave the active route in place. The simulator reassesses remaining route dependencies when evidence changes.

### Evidence benchmark

Open **Routing benchmark → Evidence**. The dashboard computes five strategies across 17 fixed origin–destination scenarios, including the ten original disruptions and seven evidence cases involving expiry, restoration, conflict, and an unrelated observation. The original disruption benchmark is still available.

- **Verified trips** counts cases whose initial plan passes both mobility checks and the evidence snapshot. **Uncertain routes** counts initial plans using stale, unknown, or conflicting monitored fixtures.
- **Mobility violations** counts failed geometry or endurance checks in the path travelled before the event and the proposed recovery. **Recovered** requires verified evidence and a feasible route from the waypoint with the distance already walked. The remaining cases count as **Stranded**.
- **Unneeded replans** counts fresh route requests when the changed fixture lies outside a remaining itinerary that still passes all checks. The conventional, binary step-free, and personalised baselines replan on event notifications. The legacy resilience baseline keeps the itinerary when a simulated closure is outside it. The evidence-aware strategy keeps a remaining trip that still passes the evidence and physical checks.
- **Routing and replanning latency** measure local server compute. Replanning averages cases where the strategy ran a new route calculation. Validation and network time are excluded.

The simulator does not predict conditions during travel. The guided evidence scenario uses a manually advanced clock. User Mode checks current time when evaluating evidence. Optional measurement uncertainty is displayed alongside source data. Clearances and endurance use the existing synthetic physical model. Visitor reports persist in SQLite. Ad hoc scenario changes stay in memory. There is no live monitoring or independent source authentication. Benchmark outcomes apply to the fixed cases and should be interpreted as simulation results.

## Simulation assumptions

All measurements are synthetic. Room openings and elevator jambs, cabins and landings use shared rendering dimensions. Ramp slope uses rise above the entry lip divided by horizontal run. Open concourses and junctions use conservatively modeled clear widths and turning areas. The atrium shortcut has an intentionally unmeasured threshold. Clearance checks approximate equipment as a rectangle and turns as planar heading changes. Elevator egress uses the same sill, with space checked for straight entry and exit. The simulation does not calculate a continuous swept path, door forces, or real-world accessibility certification. Elevator boarding, cabin movement, and clearing to a landing are simplified. The model omits waiting times, capacity limits, door timings, and emergency procedures. Playback speeds are tuned for demonstrations. Temporary barriers occupy a segment midpoint for egress, and route planning treats the entire segment as closed. Navigation relies on the supplied graph and procedural room-wall clearance. Visitor cameras follow that graph automatically.

The original six [implementation phases](IMPLEMENTATION_PLAN.md) and the five V2 priorities are implemented. The scene uses instancing for geometry and heatmap overlays, a capped pixel ratio, and on-demand rendering while idle. The production build loads the 3D viewport separately from the app shell. Verify with `npm test` and `npm run build`. The browser checks covered the walkthrough, camera and elevator playback, failures and recovery, independent heatmap controls, comparison and reset, and responsive sizing.
