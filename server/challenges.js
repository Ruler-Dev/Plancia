'use strict';
// Advanced challenges: problems with multiple constraints and traps, meant to separate the best models.
// They are graded by hand following "check". Expected results are recalculated in test/challenges.js.
const F = '```';
const THREE_ENV = 'Environment: the global variable THREE is already available when your script starts. Do not load it, and do not use import, CDNs, additional modules (not even OrbitControls), images, fonts or other network resources. The page runs in isolation: no localStorage, cookies or alert.';
const DEBUG = 'Advanced: debugging', SQL = 'Advanced: SQL', THREE = 'Advanced: Three.js', MESH = 'Advanced: OBJ and STL', RULES = 'Advanced: multiple constraints';

const prompts = [
  {
    id: 'adv-debug-cache', category: DEBUG, name: 'Debug: LRU cache with expiry',
    text: `This JavaScript cache passes simple tests but returns wrong data in production.

${F}js
class Cache {
  constructor(max, ttl, now = Date.now) {
    this.max = max; this.ttl = ttl; this.now = now; this.m = new Map();
  }
  get(k) {
    const e = this.m.get(k);
    if (!e || this.now() - e.t > this.ttl) return undefined;
    e.t = this.now();
    return e.v;
  }
  set(k, v) {
    if (this.m.size >= this.max) this.m.delete(this.m.keys().next().value);
    this.m.set(k, { v, t: this.now() });
  }
}
${F}

Contract:
- an entry is valid while its age is less than ttl; at an age equal to ttl it has expired
- age is measured from the last set: reading does not extend it
- get and set make the key the most recently used; when the cache is full, the least recently used key is evicted
- updating an existing key must not evict anything
- an expired entry must be removed when it is encountered and, before evicting a valid entry, all expired entries are removed

1. List every defect, citing the line and the rule it violates.
2. Write the corrected class with the same interface and no dependencies.
3. With new Cache(2, 100, clock), trace the sequence below by hand on both the original and the corrected version. Report the value of each get in a table.

t=0 set a 1 | t=10 set b 2 | t=20 get a | t=30 set c 3 | t=35 get b | t=40 set a 9 | t=50 get c | t=130 get c | t=139 get a | t=140 get a

4. State the complexity of get and set in your version.`,
    check: `Defects to find:
1. the comparison uses > instead of >=, so at an age equal to ttl the entry is still considered valid
2. get renews e.t and extends the entry's lifetime
3. get does not move the key to the end of the Map: eviction follows insertion order, not usage order
4. the expired entry is not deleted, and expired entries are not removed before valid ones
5. set evicts even when the key already exists
6. updating an existing key does not make it the most recently used

Values of get in the sequence (a at 20, b at 35, c at 50, c at 130, a at 139, a at 140):
- original: 1, 2, 3, 3, 9, 9
- corrected: 1, undefined, 3, undefined, 9, undefined

Run the proposed class with a fake clock: it must produce the second row. set may cost O(n) when it looks for expired entries, and the answer must say so.`,
  },
  {
    id: 'adv-debug-concorrenza', category: DEBUG, name: 'Debug: async operations with a limit',
    text: `The function must apply fn to every item with a maximum number of concurrent operations. It has several defects that hide one another.

${F}js
async function mapLimit(items, limit, fn) {
  const out = [];
  let i = 0;
  async function worker() {
    while (i <= items.length) {
      const r = await fn(items[i], i);
      out.push(r);
      i++;
    }
  }
  for (let n = 0; n < limit; n++) worker();
  return out;
}
${F}

Contract:
- fn is called exactly once per item, with (item, index), in index order
- never more than limit operations in progress; a free worker immediately takes the next item
- the result preserves the order of the items, even if they finish in a different order
- on the first error the promise is rejected with that error and no further items start; no rejection is left unhandled
- fn may also throw synchronously; an empty list returns []
- limit must be an integer greater than zero, otherwise the promise is rejected with RangeError

1. List the defects and show a minimal case that reveals each one.
2. Write the corrected version in fewer than 30 lines, without libraries.
3. Consider const r = await mapLimit([1, 2, 3], 2, async (x) => x) in the original version. How many elements does r contain at the instant await resumes, and why can its contents change afterwards?
4. With limit 2 and durations of 40, 10, 20 and 15 ms, report the start and end time of each item in the corrected version.
5. Write three deterministic tests that do not depend on real time.`,
    check: `Defects: the workers are not awaited; <= calls fn with a nonexistent item; i++ after await makes several workers process the same index; push loses the order; errors become unhandled rejections; limit is not validated.

Point 3: the function returns without waiting for the workers, which keep writing to the same array. As soon as await resumes, r contains 2 elements, both 1, because the two workers processed the same index; it then keeps growing. What matters most is the explanation of the shared array.
Point 4, start and end in ms: first 0-40, second 0-10, third 10-30, fourth 30-45. Total duration 45 ms.

Try the corrected version: results in order, at most 2 concurrent operations, [] for an empty list, RangeError for limits 0 and 1.5. No further items may start after an error. The tests must use manually resolved promises, not setTimeout.`,
  },
  {
    id: 'adv-debug-mesh', category: DEBUG, name: 'Debug: repair an OBJ solid',
    text: `This file was supposed to describe a closed rectangular box, 2 wide (X), 3 high (Y) and 4 deep (Z), with outward-facing normals. A 3D printing program rejects it.

${F}obj
o block
v 0 0 0
v 2 0 0
v 2 3 0
v 0 3 0
v 0 0 4
v 2 0 4
v 2 3 4
v 0 3 4
v 2 3 4
f 1 2 3 4
f 5 6 7 8
f 1 2 6 5
f 2 3 9 6
f 3 4 8 10
${F}

1. Find all the defects. For each one, give the line, its effect on the surface and how you proved it.
2. Correct the file with as few changes as possible: 8 vertices without duplicates, 6 quadrilateral faces, faces counterclockwise when viewed from outside, no lines other than "o", "v", "f" and comments.
3. Verify each face by reporting its outward normal as a triple of integers from -1 to 1.
4. Calculate edges, Euler characteristic, area and volume.

Put the corrected file in a single ${F}obj block, followed by the table of normals and the four values.`,
    check: `Five defects:
1. v 2 3 4 appears twice (vertices 7 and 9)
2. f 2 3 9 6 uses the duplicate, so the face is not joined to its neighbours
3. f 1 2 3 4 faces inward: the correct order is 1 4 3 2, or a rotation of it
4. f 3 4 8 10 refers to a vertex that does not exist: it must be 3 4 8 7
5. the X = 0 face is missing: 4 1 5 8, or a rotation of it

In the 3D preview the corrected file must give: 8 vertices, 6 faces, 12 triangles, dimensions 2 × 3 × 4, closed solid yes, surface area 52, volume 24.
Edges 12, Euler characteristic 2. The six normals are the positive and negative directions of the three axes, each exactly once.`,
  },
  {
    id: 'adv-sql-sessioni', category: SQL, name: 'SQL: reconstruct sessions',
    text: `Write a single SQLite 3.45 query that reconstructs work sessions from these events.

${F}sql
CREATE TABLE events (username TEXT NOT NULL, event_time TEXT NOT NULL);
INSERT INTO events VALUES
('bruno','2026-03-02 00:10:00'), ('anna','2026-03-01 09:50:00'),
('anna','2026-03-01 09:00:00'), ('anna','2026-03-01 10:21:00'),
('carla','2026-03-01 12:00:00'), ('anna','2026-03-01 10:21:00'),
('bruno','2026-03-01 23:50:00'), ('anna','2026-03-01 09:20:00'),
('bruno','2026-03-02 00:45:00'), ('anna','2026-03-01 10:40:00');
${F}

Rules:
- identical rows count only once
- a new session starts when more than 30 minutes have passed since the same user's previous event; exactly 30 minutes does not break it
- a session may cross midnight
- duration runs from the first to the last event, in whole minutes; a session with a single event lasts 0

Columns: username, sessions, events (distinct), max_duration_min, longest_start (start time of the longest session; the earliest one in case of a tie). Order by username.

Constraints: no recursive CTEs, variables, temporary tables or external code. Avoid rounding errors when converting dates to minutes.

Reply with the query in a ${F}sql block, the result table and an explanation of at most 6 lines that clarifies how you handle exactly 30 minutes.`,
    check: `Exact result, in this order:
anna | 2 | 5 | 50 | 2026-03-01 09:00:00
bruno | 2 | 3 | 20 | 2026-03-01 23:50:00
carla | 1 | 1 | 0 | 2026-03-01 12:00:00

Run the query on SQLite with the data from the prompt. Typical errors: 6 events for anna (duplicate counted), 3 sessions for anna (exactly 30 minutes treated as a break), 3 sessions for bruno (split at midnight), duration 49 or 19 (truncated julianday instead of unixepoch or strftime('%s')).`,
  },
  {
    id: 'adv-sql-fifo', category: SQL, name: 'SQL: FIFO cost of goods sold',
    text: `A warehouse values outgoing stock using the FIFO method: each sale first consumes the units purchased longest ago. Amounts are in whole cents.

${F}sql
CREATE TABLE purchases (id INTEGER PRIMARY KEY, day TEXT, item TEXT, units INTEGER, cost INTEGER);
CREATE TABLE sales (id INTEGER PRIMARY KEY, day TEXT, item TEXT, units INTEGER);
INSERT INTO purchases VALUES
(1,'2026-01-05','SCREW',100,200), (2,'2026-01-12','SCREW',60,300), (3,'2026-01-20','SCREW',80,250),
(4,'2026-01-07','NUT',50,100), (5,'2026-01-15','NUT',50,140);
INSERT INTO sales VALUES
(1,'2026-01-10','SCREW',70), (2,'2026-01-15','SCREW',60), (3,'2026-01-22','SCREW',50), (4,'2026-01-16','NUT',70);
${F}

The cost column is the cost per unit. Write two SQLite 3.45 queries, each as a single SELECT statement (CTEs allowed, recursion excluded):
A. for each sale: id, item, units, total_cost in cents; order by id
B. for each item: item, units_left, value_left in cents; order by item

Constraints:
- a sale may draw on several lots and a lot may serve several sales
- on the same day, id order applies
- you may assume that the units sold have always been purchased already
- the solution must work with any number of lots and sales, without hard-coded values
- an item that has never been sold must appear in B with its full value

Report the two result tables and verify that, for each item, cost of goods sold plus remaining value equals the total purchased.`,
    check: `Query A:
1 | SCREW | 70 | 14000
2 | SCREW | 60 | 15000
3 | SCREW | 50 | 14000
4 | NUT | 70 | 7800

Query B:
NUT | 30 | 4200
SCREW | 60 | 15000

Reconciliation: SCREW 43000 + 15000 = 58000; NUT 7800 + 4200 = 12000.
The correct idea is to overlap the cumulative intervals of lots and sales. Run the queries; then add an item that was purchased and never sold: it must appear in B. Using an average cost is wrong.`,
  },
  {
    id: 'adv-three-ingranaggi', category: THREE, name: 'Three.js: exact gear train',
    text: `Create a train of three gears that actually mesh, in a single HTML page, using Three.js.

${THREE_ENV}

Geometry:
- gears with 24, 12 and 36 teeth, aligned along the X axis, with the same module of 0.25: the pitch radius is module × teeth / 2
- the first is centred at the origin; the centre distances are the sums of the pitch radii
- modelled teeth (ExtrudeGeometry or BufferGeometry), not drawn on a texture; central hole and thickness of 0.6
- the teeth must not visibly interpenetrate: calculate the initial phase offset of each gear

Motion:
- the first turns at 10 revolutions per minute counterclockwise as seen from the camera; the others follow the gear ratios, in the correct direction
- angles are calculated from simulated time, never by accumulating increments at each frame

Interface:
- drag to orbit, mouse wheel to zoom with limits
- Space pauses and resumes without jumps; R resets the time to 0; the T key sets the time to exactly 3.0 s and pauses
- a slider changes the speed from 0 to 3 without making the gears jump
- a panel shows simulated time and, for each gear, centre X, signed revolutions per minute (positive if counterclockwise) and counterclockwise rotation from 0.0° to 359.9°, excluding the initial phase offset

With prefers-reduced-motion the scene starts paused. The window can be resized without distortion.

Reply with a single complete ${F}html block.`,
    check: `1. The scene starts in the preview without errors and without network requests.
2. Centre X: 0, 4.5 and 10.5. Pitch radii: 3, 1.5 and 4.5.
3. Revolutions per minute at speed 1: +10, -20, +6.667.
4. Press T (3.0 s): the rotations are 180.0°, 0.0° and 120.0°.
5. The middle gear turns in the opposite direction to the other two, and at the contact points a tooth enters a gap, both at rest and in motion.
6. Moving the slider changes the gears' speed without jumps; Space and resuming do not lose time.`,
  },
  {
    id: 'adv-three-braccio', category: THREE, name: 'Three.js: arm with inverse kinematics',
    text: `Create a planar two-segment robotic arm with analytical inverse kinematics, in a single HTML page, using Three.js.

${THREE_ENV}

Model:
- base at the origin, movement in the XY plane; segments 3 and 2 units long, with visible thickness and joints
- q1 is the counterclockwise angle of the first segment from the positive X axis; q2 is the angle of the second relative to the first
- always choose the solution with q2 less than or equal to zero
- a target that is too far or too close is projected onto the reachable boundary, along the same direction from the base; if it coincides with the base, use the direction of the positive X axis
- no NaN: protect the argument of acos from rounding errors

Interface:
- when the target is dragged with the mouse, the arm follows it; dragging the background moves the view, with no conflict between the two gestures
- two numeric fields X and Y and a "Go" button to enter an exact target
- movements triggered with "Go" are animated over 0.6 s, depend on time and not on frames, and can be interrupted by a new command
- a panel with q1 and q2 in degrees to two decimal places, the tip position, the distance between tip and target, and the status: reachable, too far or too close
- show the reachable annulus

No kinematics libraries and no iterative methods. Reply with a single complete ${F}html block, with the formulas explained in brief comments.`,
    check: `Enter these targets and press Go (q1 and q2 in degrees, once the movement has finished):
- (3, 2): 67.38 and -90.00, reachable
- (0, 4): 118.96 and -75.52, reachable
- (6, 0): 0.00 and 0.00, too far, tip at (5, 0), distance 1
- (0.5, 0): 0.00 and -180.00, too close, tip at (1, 0), distance 0.5
- (0, 0): tip at (1, 0), no NaN

Angles may differ by 360°. The annulus has radii 1 and 5. Dragging the target must not move the view, and a second "Go" during the movement must not cause jumps.`,
  },
  {
    id: 'adv-obj-flangia', category: MESH, name: 'OBJ: flange with collar',
    text: `Model a flange with a collar, bored all the way through, in Wavefront OBJ format. The unit is the centimetre and the axis of revolution is the Y axis.

Profile to revolve, as (radius, height) pairs in this order, closed between the last and the first:
(1, 0), (4, 0), (4, 1), (2, 1), (2, 3), (1, 3)

Constraints:
- 24 equal sectors; the first ring of points lies in the half-plane with positive X and Z = 0
- exactly 144 vertices, without duplicates, and 144 faces, all quadrilateral: flat surfaces are also divided into sectors, without a central vertex
- closed surface, every edge shared by two faces that traverse it in opposite directions, normals pointing out of the material, including on the wall of the hole
- coordinates with at most 4 decimal places
- the last sector closes on the vertices of the first
- only "o", "v", "f" lines and comments; positive indices; no abbreviations or "and so on"

Put everything in a single ${F}obj block. After the block, write one line with the edges, Euler characteristic, area of the profile cross-section and volume of the polyhedron (not of the curved solid) to two decimal places.`,
    check: `In the 3D preview:
- 144 vertices, 144 faces, 288 triangles, no discarded faces
- dimensions 8 × 3 × 8
- closed solid: yes; no open or reversed edges
- volume approximately 65.22

Final line: 288 edges, Euler characteristic 0 (there is a through hole), cross-section area 5, volume 65.22. The value 65.97 (21π) belongs to the curved solid and is wrong.
Look at the hole from above: it must be clear all the way through. Ellipses or missing faces mean the challenge is failed.`,
  },
  {
    id: 'adv-stl-staffa', category: MESH, name: 'STL: L-bracket with square hole',
    text: `Write a text-format (ASCII) STL file of an L-shaped bracket with a through hole. The unit is the millimetre.

Shape:
- L-shaped profile in the XY plane, with vertices (0,0), (40,0), (40,10), (15,10), (15,30), (0,30)
- extruded along Z from 0 to 20
- vertical square hole in the lower part: X from 20 to 30, Z from 5 to 15, passing through the full thickness from Y 0 to Y 10

Constraints:
- use only the 20 geometric vertices needed, 12 for the profile and 8 for the hole: no points added along the sides
- exactly 40 triangles, none with zero area, no overlaps
- closed surface: every edge belongs to two triangles; no vertex falls partway along another triangle's edge
- vertices counterclockwise when viewed from outside and a consistent unit normal on every facet; the walls of the hole face the inside of the hole
- complete STL syntax, from "solid bracket" to "endsolid bracket"

Note: the L-shaped faces are not convex, and the faces with the hole cannot be covered with two triangles.

Reply with a single complete ${F}stl block, then one line with the number of triangles, total area and volume.`,
    check: `In the 3D preview:
- 40 triangles, no zero-area triangles
- dimensions 40 × 30 × 20
- closed solid: yes
- surface area 4,400 mm², volume 13,000 mm³

In STL the vertices are repeated for every triangle: the viewer counts 120, but there must be 20 distinct positions.
Look at the hole along Y: it must be open on both sides. A volume of 14,000 means the hole is missing; "closed solid: no" indicates missing or reversed faces.`,
  },
  {
    id: 'adv-vincoli-turni', category: RULES, name: 'Constraints: eight shifts, one solution',
    text: `Assign eight people to eight shifts: four days (Monday, Tuesday, Wednesday, Thursday), each with a morning and an afternoon. One person per shift and one shift per person.

People: Ada, Bruno, Carla, Dario, Elena, Fabio, Gina, Hugo.

Constraints:
1. Ada works on an earlier day than Bruno.
2. Carla works in the morning and never on Monday.
3. Dario and Elena work on the same day.
4. Fabio works in the afternoon.
5. Gina works exactly the day after Fabio.
6. Hugo and Bruno work in different slots, one in the morning and the other in the afternoon.
7. Elena works in the afternoon.
8. Hugo works on neither Monday nor Thursday.
9. Carla works on an earlier day than Dario.
10. Bruno works on an earlier day than Carla.

Deliverables:
- the shift table
- a step-by-step proof that the solution is unique, citing the constraint numbers
- how many solutions exist when only constraint 10 is removed, listing them all
- a check of the ten constraints against the final solution, one per line`,
    check: `Unique solution:
Monday: Ada morning, Fabio afternoon
Tuesday: Bruno morning, Gina afternoon
Wednesday: Carla morning, Hugo afternoon
Thursday: Dario morning, Elena afternoon

Without constraint 10 there are 4 solutions: the one above and three others, with Ada, Fabio, Gina, Dario and Elena in the same shifts.
- Carla Tuesday morning, Bruno Wednesday morning, Hugo Wednesday afternoon
- Carla Tuesday morning, Hugo Wednesday morning, Bruno Wednesday afternoon
- Hugo Tuesday morning, Carla Wednesday morning, Bruno Wednesday afternoon
A correct table without a proof of uniqueness earns only partial credit.`,
  },
  {
    id: 'adv-vincoli-officina', category: RULES, name: 'Constraints: plan a plant shutdown',
    text: `A workshop must complete seven activities in the shortest possible time. It has two technicians and a single vehicle lift. Once started, an activity cannot be interrupted.

| Activity | Duration (hours) | After | Technicians | Lift |
|---|---|---|---|---|
| A | 3 | none | 1 | no |
| B | 2 | none | 1 | yes |
| C | 4 | A | 1 | yes |
| D | 2 | A and B | 1 | no |
| E | 3 | B | 2 | no |
| F | 2 | C and D | 1 | yes |
| G | 1 | E and F | 2 | no |

An activity may start at the instant its predecessors finish and the resources become free. Times start at zero.

1. Find a plan of minimum duration. For each activity give start, end, technicians and lift usage.
2. Prove that it is impossible to do better. The critical path total alone is not enough: explain what the limit on technicians adds.
3. Report hour by hour how many technicians are busy and whether the lift is in use.
4. Would a second lift shorten the plan? What about a third technician, with a single lift? Calculate the new minimum duration in the two cases, separately.

Finish with a JSON object in a ${F}json block: {"duration":0,"starts":{"A":0,"B":0,"C":0,"D":0,"E":0,"F":0,"G":0},"with_two_lifts":0,"with_three_technicians":0}`,
    check: `Minimum duration: 13 hours. A valid plan: A 0, B 0, C 3, D 3, E 7, F 10, G 12. Others exist with the same duration: check precedences, at most 2 technicians at a time and the lift never double-booked (B, C, F).

The critical path A, C, F, G lasts 10 hours and is not enough: E occupies both technicians for 3 hours, so it cannot overlap with any activity. A, C, F and G are sequential and E must be placed in line too: 10 + 3 = 13.

With two lifts: 13 hours, no gain. With three technicians and one lift: 10 hours, i.e. the critical path.`,
  },
  {
    id: 'adv-vincoli-portafoglio', category: RULES, name: 'Constraints: choose the projects',
    text: `You have 50 thousand euros and eight projects. Find the group with the highest total value. Each project is either done in full or not at all.

| Project | Cost (k€) | Value |
|---|---|---|
| A | 14 | 21 |
| B | 9 | 13 |
| C | 17 | 27 |
| D | 11 | 15 |
| E | 6 | 10 |
| F | 13 | 22 |
| G | 8 | 9 |
| H | 5 | 6 |

Constraints:
- the total cost does not exceed 50
- C requires G
- F requires D
- A and F cannot be together
- at least one of B and H is needed

Deliverables:
1. the best group with its cost and value
2. the second-best possible value and all the groups that reach it
3. a proof that the first is optimal, without merely saying that you tried every combination: use at least one upper bound to rule out entire cases
4. a rule that chooses one project at a time based on the value/cost ratio: describe it precisely, apply it and explain why it does not guarantee the best group in general
5. how the best group changes if the cost of E rises from 6 to 7`,
    check: `1. A, C, E, G, H: cost 50, value 73. It is the only group with this value.
2. Second-best value: 70, with two groups: A, B, C, G (cost 48) and B, C, D, G, H (cost 50).
5. With E at 7 the best group is worth 70 and the two groups from point 2 are both optimal: A, C, E, G, H would cost 51.

Check by hand that every group cited respects C with G, F with D, A without F, at least one of B and H. For point 4, what matters is that the rule used is stated and applied consistently, especially when C or F require another project.`,
  },
];

module.exports = { prompts };
