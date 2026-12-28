# AccessLens

AccessLens is an interactive indoor accessibility digital twin. The MVP models Grandview Mall, a synthetic shopping centre with a ground floor and a first floor. It compares conventional and profile-aware routes, animates visitors, and measures how infrastructure changes affect destination reachability.

## Run locally

Use Node.js 20.19+ or 22.12+ and Python 3.11–3.14. Install the dependencies in the project directory.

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

Open [AccessLens](http://127.0.0.1:5173). Vite proxies simulation requests to FastAPI on port 8000. The [OpenAPI console](http://127.0.0.1:8000/docs) describes the route and analysis endpoints.

```sh
npm run build
npm test
```

Run the tests from a terminal with the virtual environment activated. To serve the production build locally, run `npm run preview` with FastAPI still running.

## Hackathon demo

1. Select **Load demo**. The wheelchair visitor starts at the main entrance with the cinema on the first floor as the destination. The dashed blue route takes the stairs and the green route takes the west elevator.
2. Select **Start simulation**. Click **West elevator** in Infrastructure controls to disable it while the visitor is moving. The model marks the outage in red and the route switches to the east elevator from the visitor’s next safe waypoint. Pause or reduce playback speed to inspect the change.
3. Open **Infrastructure Analysis**. The west elevator row reports how many destinations need a detour and the average increase in travel distance. Disable the east elevator as well to see the first-floor destinations become unreachable from the main entrance for a wheelchair user.
4. Restore an elevator and compare the live metrics to baseline. Select **Lounge ramp** under **Test an improvement** to add the proposed ramp and make the quiet lounge reachable. Use **More controls** to test corridor closures, the existing washroom ramp, and an atrium obstacle.

Drag to rotate, right-drag to pan, and scroll to zoom. The viewport also has floor, overhead, zoom, and camera reset controls.

## Architecture

| Location | Responsibility |
| --- | --- |
| `data/mall.json` | Shared source for floors, rooms, route nodes, edge attributes, infrastructure features, and the preset demo |
| `server/routing.py` | NetworkX graph, Dijkstra shortest paths, A* accessible paths, and counterfactual infrastructure metrics |
| `server/main.py` | FastAPI route, analysis, and health endpoints |
| `src/simulation/` | API client, graph coordinates, procedural floor geometry, Zustand scenario state, and edge-by-edge motion |
| `src/components/` | React and Tailwind controls, React Three Fiber scene, route layers, and analysis views |
| `server/test_routing.py` | Routing, infrastructure failures, profile constraints, and metric regression tests |

Dijkstra traverses open edges by distance. For accessibility routing, A* uses straight-line distance as an admissible heuristic. It removes unsuitable edges based on the visitor’s stair policy, minimum width, maximum gradient, surface, and restrictions. Closure and obstacle rules apply to both routes. Both algorithms use metres and the same graph. The renderer adds separation between floors in the all-floors view so that both levels remain visible.

A scenario stays in the client, and API requests carry the active feature state. During a change, motion pauses while the next plan is calculated. A visitor on an unaffected edge completes the current leg before taking the new route. A visitor already inside an affected edge clears to the same side of a simulated barrier or the nearest elevator landing. The updated route never enters a closed edge. Reset returns the visitor to the selected origin, and Load demo also restores the default infrastructure.

Analysis compares the current scenario with the original mall for the same origin and visitor profile. Reachability counts marked destinations and excludes the starting point. Average accessible travel distance uses reachable destinations. Additional distance compares paired routes to destinations reachable in both modes. A managed link is critical when disabling it makes a currently reachable destination inaccessible. The dependency list also reports detours, so an outage can have a measured impact when a backup remains available.

## Simulation assumptions

The mall, travel distances, profile thresholds, and outage behavior are synthetic. Profile constraints represent preset modeling assumptions and do not certify actual accessibility. The model assumes there are no visitors waiting for an elevator, and it does not simulate capacity limits, door timings, or evacuation procedures. Playback speeds are tuned for demonstrating routes. Temporary barriers occupy a segment midpoint for egress, while route planning treats the entire segment as closed.

The six [implementation phases](IMPLEMENTATION_PLAN.md) are implemented, from procedural geometry through live rerouting and analysis. The scene uses instanced meshes, a capped pixel ratio, and on-demand rendering while idle. The production build loads the 3D viewport separately from the app shell.
