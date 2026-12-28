# GroundControl implementation plan

1. [x] Initialize React and Vite. Render a procedural two-floor mall from shared layout data and verify floor and camera controls.
2. [x] Define the navigation graph in JSON. Implement and test NetworkX Dijkstra and A* routing in FastAPI.
3. [x] Render both routes in the 3D scene and animate the selected visitor profile along graph edges.
4. [x] Apply live infrastructure changes. Recalculate from a safe graph position and mark the affected link.
5. [x] Calculate current and baseline reachability, travel distances, bottlenecks, and elevator dependencies.
6. [x] Build the production app, test failure scenarios, optimize scene rendering, and document setup and simulation assumptions.
