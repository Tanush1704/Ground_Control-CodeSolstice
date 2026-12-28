# GroundControl

GroundControl is an interactive indoor accessibility digital twin. The MVP models Grandview Mall, a synthetic shopping centre with a ground floor and a first floor. It compares conventional and profile-aware routes, animates visitors, and measures how infrastructure changes affect destination reachability. V2 adds visitor cameras, graph-based heatmaps, and a presenter-controlled demonstration.

## V3 local review

V3 Phase 1 updates the visual identity and procedural mall. The routing graph, algorithms, visitor scenarios, and infrastructure metrics are inherited from V2.

Install the project dependencies as described below. Use a terminal for the API.

```sh
source .venv/bin/activate
python -m uvicorn server.main:app --host 127.0.0.1 --port 8001
```

From a second terminal, start the frontend on its own port.

```sh
GROUNDCONTROL_DEV_API_URL=http://127.0.0.1:8001 npm run dev -- --port 5174 --strictPort
```

Open [GroundControl V3](http://127.0.0.1:5174/). Choose **First person** in the camera control to see the shop signs, floor finish and elevator cabin at visitor height. The glazing, signage and lift door motion are procedural visuals. Elevator physics and accessibility measurements still use the synthetic graph.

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

Open the app and select **Experience the Difference**. Use the action button to advance each of the ten steps. Use the left arrow to revisit a step or the close button to leave the walkthrough. The walking previews stop at a waypoint so the presenter can trigger the next outage at their own pace.

1. Introduce the wheelchair visitor, select **Cinema**, and compare the stair route with the **West elevator** route.
2. Enter first person, disable the **West elevator**, and follow the recalculated path toward the **East elevator**.
3. Show the **Heatmap** and disable the **East elevator**. The planner shows **No accessible route available** and the visitor stops at a safe waypoint.
4. Restore both elevators and install the **Lounge ramp**. Open **Infrastructure Analysis** to see reachability rise from **10 of 11** to **11 of 11** destinations for the default wheelchair scenario. The quiet lounge becomes newly accessible.

**Load demo** opens the same starting scenario for free exploration. **Camera view** switches between Overview, Third person, and First person. Visitor views automatically follow the graph and show the next turn, destination and current floor, elevator instructions, and closure warnings. The first-person eye height is 1.12 m for the wheelchair profile, 1.53 m for the older adult, and 1.64 m for the pedestrian.

## Manual controls

1. Select **Load demo**. The wheelchair visitor starts at the main entrance with the cinema on the first floor as the destination. The dashed blue route takes the stairs and the green route takes the west elevator.
2. Select **Start simulation**. Click **West elevator** in Infrastructure controls to disable it while the visitor is moving. The model marks the outage in red and the route switches to the east elevator from the visitor’s next safe waypoint. Pause or reduce playback speed to inspect the change.
3. Open **Infrastructure Analysis**. The west elevator row reports how many destinations need a detour and the average increase in travel distance. Disable the east elevator as well to see the first-floor destinations become unreachable from the main entrance for a wheelchair user.
4. Restore an elevator and compare the live metrics to baseline. Select **Lounge ramp** under **Test an improvement** to add the proposed ramp and make the quiet lounge reachable. Use **More controls** to test corridor closures, the existing washroom ramp, and an atrium obstacle. In Analysis, select **Reset infrastructure** to restore the original configuration and repeat an experiment.

In Overview, drag to rotate, right-drag to pan, and scroll to zoom. The viewport also has floor, overhead, zoom, and camera reset controls.

## Heatmap and comparison

The **Heatmap** and **Routes** controls work independently. Heatmap calculations use the selected origin, profile, and current infrastructure. The legend counts graph nodes, which include intermediate waypoints and destinations.

| Colour | Criteria |
| --- | --- |
| Green | Reachable through the accessible graph |
| Amber | Reachable with an accessible route at least 5 m and 25% longer than the open conventional route, or reachable only while an individual elevator or ramp is available |
| Red | Unreachable node or a link that is closed, unsuitable for the profile, or disconnected |
| Grey | Waiting for a result or unavailable evaluation |

The comparison shows original and current reachability, the change in percentage points and relative percent, newly accessible destinations, and bottlenecks. Average trip distances use the reachable destinations in each scenario. The comparison also reports the distance change for the destinations reachable in both scenarios, so changes in the destination set do not mask detours.

## Architecture

| Location | Responsibility |
| --- | --- |
| `data/mall.json` | Shared source for floors, rooms, route nodes, edge attributes, infrastructure features, and the preset demo |
| `server/routing.py` | NetworkX graph, Dijkstra and A* routes, dependency tests, heatmap classification, and before-and-after analysis |
| `server/main.py` | FastAPI route, analysis, heatmap, and health endpoints |
| `src/simulation/` | Scenario requests, shared coordinates, procedural geometry, Zustand state, motion, and visitor guidance |
| `src/components/` | React and Tailwind controls, three camera modes, projected labels, route and heatmap layers, and analysis views |
| `server/test_routing.py` | Routing, infrastructure failures, profile constraints, heatmap, and metric regression tests |
| `tests/simulation.test.mjs` | Motion, closure egress, room-wall clearance, camera height, floor changes, and turn guidance |

Dijkstra traverses open edges by distance. For accessibility routing, A* uses straight-line distance as an admissible heuristic. It removes unsuitable edges based on the visitor’s stair policy, minimum width, maximum gradient, surface, and restrictions. Closure and obstacle rules apply to both routes. Both algorithms use metres and the same graph. The all-floors overview separates the levels for visibility. Visitor cameras use the physical floor heights of the model and the same edge-by-edge position as the avatar.

A scenario stays in the client, and API requests carry the active feature state. During a change, motion pauses while the next plan is calculated. A moving visitor on an unaffected edge completes the current leg before taking the new route. When the visitor is already paused and loses the route, they hold position unless the current segment needs to be cleared. A visitor already inside an affected edge clears to the same side of a simulated barrier or the nearest elevator landing. Motion rejects any new entry onto a closed edge. Elevator cabin and landing nodes follow the same coordinates as their 3D geometry. Reset returns the visitor to the selected origin, and Load demo also restores the default infrastructure.

Analysis compares the current scenario with the original mall for the same origin and visitor profile. Reachability counts marked destinations and excludes the starting point. Average accessible travel distance uses reachable destinations. Additional distance compares paired routes to destinations reachable in both modes. A managed link is critical when disabling it makes a currently reachable destination inaccessible. The dependency list also reports detours, so an outage can have a measured impact when a backup remains available.

## Simulation assumptions

The mall, travel distances, profile thresholds, and outage behavior are synthetic. Profile constraints represent preset modeling assumptions and do not certify actual accessibility. Elevator boarding, cabin movement, and clearing to a landing are simplified. The model omits waiting times, capacity limits, door timings, and emergency procedures. Playback speeds are tuned for demonstrations. Temporary barriers occupy a segment midpoint for egress, and route planning treats the entire segment as closed. Navigation relies on the supplied graph and procedural room-wall clearance. Visitor cameras follow that graph automatically.

The original six [implementation phases](IMPLEMENTATION_PLAN.md) and the five V2 priorities are implemented. The scene uses instancing for geometry and heatmap overlays, a capped pixel ratio, and on-demand rendering while idle. The production build loads the 3D viewport separately from the app shell. Verify with `npm test` and `npm run build`. The browser checks covered the walkthrough, camera and elevator playback, failures and recovery, independent heatmap controls, comparison and reset, and responsive sizing.
