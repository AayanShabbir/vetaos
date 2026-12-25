# veta-health

Reads the file that the iPhone's Health app writes with "Export All Health Data", and makes daily numbers and
plain diagnostics from it. There is no network code. It compares you with your own past and is not medical advice.

    veta-health import export.zip --check               what would be read, writes nothing
    veta-health import export.zip --db ~/health/health.db
    veta-health summary --db ~/health/health.db --days 90

`import` also takes the unpacked `export.xml`. Both commands print JSON on stdout. Errors are one plain sentence
on stderr, without any value, name or path. Exit: 0 ok, 1 system error, 2 usage, 4 not found, 5 refused,
6 damaged file or not a Health export.

## What is read

Resting heart rate, HRV (SDNN), sleep, respiratory rate, oxygen saturation, wrist temperature asleep, VO2max, steps,
active energy, exercise minutes, weight and workouts. Of everything else only the element name, and for a record its
type, is looked at to skip it. Skipped elements are counted in one number, because which types a person has is private
too. In the zip only `apple_health_export/export.xml` is opened. Names of devices are stored as a hash.

## Import

- One transaction: a file that is cut off or damaged changes nothing, and the error names the line and the byte.
- A record is the same record if type, start, end and source are the same. A second import changes nothing. With two
  values for the same record the larger one stays, so the order in the file does not matter.
- A record that was deleted on the phone stays here. To follow deletions, delete the database and import again.
- The database needs mode 600 in a folder with mode 700. New ones are made so, others are refused.
- The type list (DTD) at the top is passed over unread, no entity is ever defined, and any other entity is an error.
- Limits: 1 MiB for one tag or text, 32 levels, 64 GiB unpacked, 200 times the size of the zip.

## The day of a number

- A record belongs to the day on the clock where it started, in the offset written in the record.
- Steps, active energy, exercise: every moment counts once, from the first of Watch, other app on the Watch, iPhone,
  other app on the iPhone, anything else (also what was typed in by hand). A record that is partly covered by a better
  source counts for its free part. The Health app uses the order set on the phone, which is not in the export, so its
  totals can differ. The day of the export is left out, because it is not over.
- Exercise: a day with active energy but no exercise record is a 0, from the first day with exercise on.
- Sleep: the same order, moment by moment, so a Watch that says "awake" wins over a phone that says "asleep". In bed
  is not asleep. All sleep belongs to the day it ends on, from 18:00 on to the next day. More than an hour between
  two stretches makes the shorter one a nap. `sleep_hours` is the night with its naps.
- HRV, respiratory rate, oxygen: the mean of the day. Resting heart rate, VO2max, weight: the last of the day. Wrist
  temperature: the morning the night ends on.
- Workouts: one that a better source covers for half of its time or more is the same workout.

## Diagnostics

- `baseline`: the median of the 28 days before the last value, that value not included, with 14 days or more.
  `low` and `high` are 2 x 1.4826 x the median absolute deviation away, and never closer than a small step for each
  signal (2 bpm, 4 ms, 0.5 h, ...: `least` in `src/signal.rs`).
- `trend_28d`: the change over 28 days in the unit of the signal, from the middle one of all slopes between two days.
- `readiness`: HRV 35, resting heart rate 25, sleep 25, respiratory rate 15 points. The usual value gives 80 % of the
  points, the edge of the usual range on the worse side 40 %, and in between and beyond in a straight line, from 0 to all. The score is the share
  of the points that could be had from the parts that are known. A part counts if its value is from the day of the
  export or the day before. With fewer than two parts, or an export older than 48 hours, the score is null.
  The weights are a choice, not a finding.
- `source.state` is `live` up to 48 hours after the export, then `stale`. `sample` never comes from this program.

## Tests

All data in the tests is made up. Never add a real export. `tests/flat.rs` writes 200 MB to the build folder and
removes it again.
