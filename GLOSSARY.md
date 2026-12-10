# Glossary

Domain terms used in Bane Lite's code. Where a term has a home module, it is named.

**Workout** — One training session: exercises, each with ordered sets. Stored as one document. Weights are always stored in pounds.

**Active workout** — The workout with no `finishedAt`. There is at most one at any time.

**Workout lifecycle** — Starting, resuming, finishing, ending a stale session and discarding the active workout. Owns the one-active-workout rule. `src/lib/db/workoutLifecycle.ts`.

**Active session** — The active workout while it is open on the active-workout page, plus every edit the lifter makes to it (add or move an exercise or set, superset, complete a set, pause). Each edit is saved right away. `src/lib/stores/activeSession.svelte.ts`.

**Stale session** — An active workout that has run past the stale threshold (6 h) and was never paused. The user can end it at its **last logged set** (the latest `completedAt`), or at `startedAt` if no set was logged.

**Session clock** — Time elapsed in the active workout, worked out from `startedAt`, `pausedAt` and `pausedTotal` instead of a running counter. `src/lib/services/sessionClock.ts`.

**Rest timer** — The countdown between sets. Completing a set starts it; the exercise's own rest length is used if it has one, otherwise the app default. It runs its own clock on every page and fires the **rest-complete cue** (vibration and a notification) exactly once per rest. `src/lib/stores/restTimer.svelte.ts`.

**Warm-up set** — A set marked `isWarmup`. It doesn't count toward working-set totals, PRs or progression.

**Working set** — Any set that is not a warm-up.

**Superset** — Two or more exercises in a row that share a `supersetGroup` and are done in alternation. A group always has at least two members, all next to each other. `src/lib/services/supersets.ts`.

**Ordered children** — Exercises in a workout, sets in an exercise, items and sets in a routine. Each list is sorted by `order`, and `order` equals the item's position (0, 1, 2…). `src/lib/services/orderedChildren.ts`.

**Routine** — A reusable workout template: items (exercises) with target sets.

**Progressive overload / double progression** — When a routine turns it on, starting it sets new targets from the exercise's last finished working sets. If every set hit the top of the rep range, add weight and go back to the bottom of the range. If any set fell below the range, keep the weight and aim for the bottom of the range. Otherwise add one rep. `src/lib/services/progressiveOverload.ts`.

**Workout builder** — Pure code that builds new workouts: empty ones, and ones made from a routine using the history passed in. `src/lib/services/workoutBuilder.ts`.

**Backup** — A JSON snapshot of every table in a versioned format (`BACKUP_VERSION`). An import is checked in full before anything is written, then merged by id in one transaction: either all of it is applied or none of it. A backup also covers CSV export and import of workout history, and erasing all data. `src/lib/db/backup.ts`.

**Port / adapter** — A port is an interface a module is given instead of reaching for the platform itself (for example `Scheduler`, `RestNotifier`, `RestPort`, a save function). An adapter is a concrete implementation of a port: `browserScheduler` and `browserRestNotifier` in the app, fakes in tests.
