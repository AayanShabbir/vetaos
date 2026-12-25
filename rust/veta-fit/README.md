# veta-fit

Turns logged sets into load, strain and recovery for 24 muscle regions. Pure functions, the same code
native and in the browser. It does not read a clock: the caller says for which moment it asks.

**The numbers are estimates.** The shares in `src/lifts.rs`, the body-weight percents, the recovery hours
and the effort factor were chosen by hand for this crate. Nothing was measured and no study is behind
them. They are good for comparing you with your own usual weeks, not with another person, and they are
not advice.

## Use

    veta_fit::day(&log, at)             how every region stands at that moment
    veta_fit::history(&log, at, weeks)  7-day blocks, oldest first, the last one ends at `at`
    veta_fit::preview(&log, &plan)      what planned sets would add, read at the time of the last one

`veta_fit::json` has the same three with JSON text in and out, and `lifts()`, the table.

```json
{
  "sets": [
    { "exercise": "back_squat", "weight_g": 100000, "reps": 10, "effort": 8.5, "time": "2026-03-29T18:00:00-04:00" },
    { "exercise": "pull_up", "weight_g": 0, "reps": 8, "effort": null, "time": "2026-03-29T18:20:00-04:00" }
  ],
  "body_weight_g": 80000,
  "injuries": { "lats": 1 }
}
```

- `weight_g` is everything that moved, both dumbbells together. For a body-weight lift it is what was added:
  0 for nothing, below 0 for help from a band or a machine.
- `body_weight_g` is one number for the whole log.
- `injuries` marks hurt regions: 1 a little, 2 clearly, 3 badly.
- `null`, or leaving it out, means not known, for `weight_g`, `effort` and `body_weight_g`.
  A key with another name is an error, so a typing mistake is not taken for "not known".
- A plan is a list of the same sets, with the times they are planned for.

## Formulas

**Load of a set**, in kilogram x reps, for one region:

    moved = weight + body weight x body percent of the lift      (never below 0)
    load  = moved x reps x share of the region

**7-day load** adds up the last 7 x 24 hours. A set exactly 7 days old is out, one at this moment is in.

**28-day weekly load** is the usual week:

    usual = load of the last 28 days x 7 / days

`days` is 28, or the age of the log if it is younger.

**Strain** sets the 7 days against the usual week:

    strain = 7-day load / usual / 2                              (at most 1)

0.5 is a usual week, 1 is double or more. No load at all in 28 known days gives 0. The last 7 days are part
of the 28. So more load in the last 7 days never lowers strain, but more load *before* them does: a bigger
usual week makes the same week easier.

**Recovery** is 1 minus what is still felt of each set:

    size of a set = its load / the usual week at the time of that set
    hours         = 48, 64 or 80 by muscle size x effort factor
    effort factor = 1 up to effort 5, then a straight line to 1.2 at effort 10
    still felt    = size x (1 - age in hours / hours)            (never below 0)
    recovery      = 1 - all still felt                           (never below 0)

So a whole usual week done in one go starts at 0, and everything is gone after 48 to 96 hours.
A set without an effort counts with factor 1, and `effort_missing` says that this happened.
A hurt region stays at or below 0.75, 0.5 or 0.25 for level 1, 2 or 3, however long it rests.

| Hours | Regions |
|---|---|
| 80 | glute_max quads hamstrings lats erector_lower |
| 64 | chest_upper chest_lower traps_upper traps_mid triceps adductors glute_med |
| 48 | all others |

**Overall**: loads and strain use the same formulas on whole sets (share 1). Recovery is the mean of all
regions, weighted by the hours in the table.

## What is not known

A value that is not known is `null`, and `reason` says why:

- `short_history`: the log starts less than 14 days before the moment. All values are null, only
  `last_trained` stays, because that is known. In `history` the load of a week is told as soon as the log
  covers the whole week, and strain after 14 days.
- `no_body_weight`: a body-weight lift counts for this region and `body_weight_g` is null.
- `no_weight`: a set that counts for this region has no weight.

One region without a value also makes the overall value null.

`last_trained` counts every lift with a share in the region, also a small one. It is null if there was none.

A lift that is not in the table is not an error. It adds no load, and its id is in `unknown_exercises`.
If that list is not empty, the real loads are higher than the ones shown.

## Worked example

Back squat, 100 kg. The quads carry 45 percent of it, and their hours are 80.
The log starts 30 days ago. The moment is 2026-03-30 18:00 UTC.

| Days ago | Sets | Effort | Quads load |
|---|---|---|---|
| 30 | 2 x 10 | 7 | 900, too old to count |
| 22 | 2 x 10 | 7 | 900 |
| 15 | 2 x 10 | 7 | 900 |
| 8 | 2 x 10 | 7 | 900 |
| 4 | 2 x 10 | 7 | 900 |
| 1 | 1 x 8 | 10 | 100 x 8 x 0.45 = 360 |

    7-day load = 900 + 360                       = 1260
    usual      = (900 + 900 + 900 + 1260) x 7/28 = 990
    strain     = 1260 / 990 / 2                  = 0.636

    size of yesterday's set = 360 / 990          = 0.364
    hours                   = 80 x 1.2           = 96
    still felt              = 0.364 x (1 - 24/96) = 0.273
    the sets 4 days ago are past their 86.4 hours, so nothing is felt of them
    recovery                = 1 - 0.273          = 0.727

`worked_example` in `tests/fit.rs` repeats these numbers.

## Browser build

    rustup target add wasm32-unknown-unknown
    cargo build --locked --release --features wasm --target wasm32-unknown-unknown
    wasm-bindgen --target web --remove-name-section --out-dir pkg target/wasm32-unknown-unknown/release/veta_fit.wasm

`wasm-bindgen` must have the version that `Cargo.lock` has. The build uses one thread, so the page needs no
special isolation headers, but its content policy must allow `'wasm-unsafe-eval'` in `script-src`.
It exports `day(log, at)`, `history(log, at, weeks)`, `preview(log, plan)` and `lifts()`. All take and return
text, and throw an `Error` that never quotes the input.
