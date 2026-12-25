//! 80 common lifts and how much of each one a region carries.
//!
//! Every share, and every `body` percent, is an estimate made for this table. None was measured.
use std::borrow::Cow;
use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

use crate::Region::{self, *};

/// A row of the table, or a lift that the log brings along in [`crate::Log::lifts`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Lift {
    pub id: Cow<'static, str>,
    /// Percent of the body weight that is moved too. 0: only the logged weight counts.
    #[serde(default)]
    pub body: u8,
    /// Percent of the logged weight that counts. Below 100 on a slope.
    #[serde(default = "all")]
    pub counts: u8,
    /// Percent for each region. A region that is not listed gets nothing. Adds up to 100.
    pub shares: Cow<'static, [(Region, u8)]>,
    /// The movement that explains the shares, in a word.
    #[serde(default)]
    pub why: Cow<'static, str>,
}

fn all() -> u8 {
    100
}

impl Lift {
    /// A sled on rails at 45 degrees: about 70 percent of its weight pushes back.
    const fn sled(mut self) -> Self {
        self.counts = 70;
        self
    }

    pub(crate) fn check(&self) -> Result<(), &'static str> {
        let total: u32 = self.shares.iter().map(|(_, share)| u32::from(*share)).sum();
        let regions: BTreeSet<_> = self.shares.iter().map(|(region, _)| *region).collect();
        if total != 100 || self.shares.iter().any(|(_, share)| *share == 0) {
            Err("the shares of a lift must be above 0 and add up to 100")
        } else if regions.len() != self.shares.len() {
            Err("a lift names a region twice")
        } else if self.body > 100 || !(1..=100).contains(&self.counts) {
            Err("a lift needs body 0 to 100 and counts 1 to 100")
        } else {
            Ok(())
        }
    }
}

const fn lift(
    id: &'static str,
    body: u8,
    why: &'static str,
    shares: &'static [(Region, u8)],
) -> Lift {
    Lift {
        id: Cow::Borrowed(id),
        body,
        counts: 100,
        shares: Cow::Borrowed(shares),
        why: Cow::Borrowed(why),
    }
}

#[rustfmt::skip] // one row for each lift
pub static LIFTS: [Lift; 80] = [
    // Chest
    lift("bench_press", 0, "press", &[(ChestLower, 40), (ChestUpper, 20), (Triceps, 25), (DeltFront, 15)]),
    lift("incline_bench_press", 0, "incline", &[(ChestUpper, 45), (ChestLower, 10), (DeltFront, 25), (Triceps, 20)]),
    lift("decline_bench_press", 0, "decline", &[(ChestLower, 60), (ChestUpper, 5), (Triceps, 25), (DeltFront, 10)]),
    lift("close_grip_bench_press", 0, "lockout", &[(Triceps, 50), (ChestLower, 25), (ChestUpper, 10), (DeltFront, 15)]),
    lift("dumbbell_bench_press", 0, "press", &[(ChestLower, 45), (ChestUpper, 20), (Triceps, 20), (DeltFront, 15)]),
    lift("incline_dumbbell_press", 0, "incline", &[(ChestUpper, 50), (ChestLower, 10), (DeltFront, 25), (Triceps, 15)]),
    lift("machine_chest_press", 0, "press", &[(ChestLower, 45), (ChestUpper, 20), (Triceps, 20), (DeltFront, 15)]),
    lift("dumbbell_fly", 0, "hug", &[(ChestLower, 60), (ChestUpper, 25), (DeltFront, 15)]),
    lift("cable_fly", 0, "hug", &[(ChestLower, 55), (ChestUpper, 30), (DeltFront, 15)]),
    lift("pec_deck", 0, "hug", &[(ChestLower, 60), (ChestUpper, 30), (DeltFront, 10)]),
    lift("push_up", 65, "press", &[(ChestLower, 40), (ChestUpper, 15), (Triceps, 25), (DeltFront, 15), (AbsUpper, 5)]),
    lift("dip", 100, "dip", &[(Triceps, 45), (ChestLower, 40), (DeltFront, 15)]),
    // Shoulders
    lift("overhead_press", 0, "overhead", &[(DeltFront, 45), (DeltSide, 15), (Triceps, 25), (TrapsUpper, 10), (ChestUpper, 5)]),
    lift("dumbbell_shoulder_press", 0, "overhead", &[(DeltFront, 45), (DeltSide, 20), (Triceps, 25), (TrapsUpper, 10)]),
    lift("arnold_press", 0, "overhead", &[(DeltFront, 50), (DeltSide, 25), (Triceps, 20), (TrapsUpper, 5)]),
    lift("push_press", 0, "drive", &[(DeltFront, 35), (DeltSide, 10), (Triceps, 25), (Quads, 20), (GluteMax, 10)]),
    lift("lateral_raise", 0, "raise", &[(DeltSide, 80), (DeltFront, 10), (TrapsUpper, 10)]),
    lift("cable_lateral_raise", 0, "raise", &[(DeltSide, 85), (DeltFront, 5), (TrapsUpper, 10)]),
    lift("front_raise", 0, "raise", &[(DeltFront, 80), (DeltSide, 10), (ChestUpper, 10)]),
    lift("rear_delt_fly", 0, "spread", &[(DeltRear, 65), (Rhomboids, 20), (TrapsMid, 15)]),
    lift("reverse_pec_deck", 0, "spread", &[(DeltRear, 70), (Rhomboids, 15), (TrapsMid, 15)]),
    lift("face_pull", 0, "spread", &[(DeltRear, 45), (TrapsMid, 25), (Rhomboids, 20), (Biceps, 10)]),
    lift("upright_row", 0, "lift", &[(DeltSide, 45), (TrapsUpper, 35), (Biceps, 10), (Forearms, 10)]),
    lift("barbell_shrug", 0, "shrug", &[(TrapsUpper, 80), (TrapsMid, 10), (Forearms, 10)]),
    lift("dumbbell_shrug", 0, "shrug", &[(TrapsUpper, 85), (TrapsMid, 5), (Forearms, 10)]),
    // Back
    lift("pull_up", 100, "pull", &[(Lats, 50), (Biceps, 20), (Rhomboids, 10), (TrapsMid, 10), (Forearms, 10)]),
    lift("chin_up", 100, "pull", &[(Lats, 45), (Biceps, 30), (Rhomboids, 10), (TrapsMid, 5), (Forearms, 10)]),
    lift("lat_pulldown", 0, "pull", &[(Lats, 55), (Biceps, 20), (Rhomboids, 10), (TrapsMid, 10), (Forearms, 5)]),
    lift("straight_arm_pulldown", 0, "sweep", &[(Lats, 80), (Triceps, 10), (AbsUpper, 10)]),
    lift("barbell_row", 0, "row", &[(Lats, 35), (Rhomboids, 15), (TrapsMid, 15), (DeltRear, 10), (Biceps, 10), (ErectorLower, 15)]),
    lift("dumbbell_row", 0, "row", &[(Lats, 45), (Rhomboids, 15), (TrapsMid, 15), (DeltRear, 10), (Biceps, 15)]),
    lift("seated_cable_row", 0, "row", &[(Lats, 40), (Rhomboids, 20), (TrapsMid, 15), (DeltRear, 10), (Biceps, 15)]),
    lift("t_bar_row", 0, "row", &[(Lats, 40), (Rhomboids, 15), (TrapsMid, 20), (DeltRear, 10), (Biceps, 10), (ErectorLower, 5)]),
    lift("chest_supported_row", 0, "row", &[(Lats, 35), (Rhomboids, 20), (TrapsMid, 20), (DeltRear, 10), (Biceps, 15)]),
    lift("inverted_row", 60, "row", &[(Lats, 35), (Rhomboids, 20), (TrapsMid, 15), (DeltRear, 10), (Biceps, 15), (AbsUpper, 5)]),
    lift("dumbbell_pullover", 0, "sweep", &[(Lats, 50), (ChestLower, 30), (Triceps, 20)]),
    // Arms
    lift("barbell_curl", 0, "curl", &[(Biceps, 80), (Forearms, 20)]),
    lift("dumbbell_curl", 0, "curl", &[(Biceps, 80), (Forearms, 20)]),
    lift("incline_dumbbell_curl", 0, "curl", &[(Biceps, 85), (Forearms, 15)]),
    lift("hammer_curl", 0, "grip", &[(Biceps, 60), (Forearms, 40)]),
    lift("preacher_curl", 0, "curl", &[(Biceps, 85), (Forearms, 15)]),
    lift("cable_curl", 0, "curl", &[(Biceps, 80), (Forearms, 20)]),
    lift("reverse_curl", 0, "grip", &[(Forearms, 65), (Biceps, 35)]),
    lift("wrist_curl", 0, "grip", &[(Forearms, 100)]),
    lift("triceps_pushdown", 0, "extend", &[(Triceps, 95), (AbsUpper, 5)]),
    lift("overhead_triceps_extension", 0, "extend", &[(Triceps, 100)]),
    lift("skull_crusher", 0, "extend", &[(Triceps, 100)]),
    lift("triceps_kickback", 0, "extend", &[(Triceps, 90), (DeltRear, 10)]),
    // Legs and hips
    lift("back_squat", 0, "squat", &[(Quads, 45), (GluteMax, 25), (Adductors, 15), (Hamstrings, 5), (ErectorLower, 10)]),
    lift("front_squat", 0, "squat", &[(Quads, 55), (GluteMax, 20), (Adductors, 10), (ErectorLower, 10), (AbsUpper, 5)]),
    lift("goblet_squat", 0, "squat", &[(Quads, 50), (GluteMax, 25), (Adductors, 15), (AbsUpper, 5), (Forearms, 5)]),
    lift("body_weight_squat", 70, "squat", &[(Quads, 55), (GluteMax, 30), (Adductors, 15)]),
    lift("hack_squat", 0, "squat", &[(Quads, 65), (GluteMax, 25), (Adductors, 10)]).sled(),
    lift("leg_press", 0, "push", &[(Quads, 60), (GluteMax, 25), (Adductors, 15)]).sled(),
    lift("leg_extension", 0, "extend", &[(Quads, 100)]),
    lift("bulgarian_split_squat", 0, "balance", &[(Quads, 40), (GluteMax, 30), (GluteMed, 15), (Adductors, 10), (Hamstrings, 5)]),
    lift("lunge", 0, "balance", &[(Quads, 40), (GluteMax, 30), (GluteMed, 15), (Adductors, 10), (Hamstrings, 5)]),
    lift("step_up", 0, "balance", &[(Quads, 45), (GluteMax, 30), (GluteMed, 15), (Hamstrings, 5), (Calves, 5)]),
    lift("deadlift", 0, "hinge", &[(GluteMax, 30), (Hamstrings, 20), (ErectorLower, 20), (Quads, 10), (TrapsUpper, 5), (TrapsMid, 5), (Lats, 5), (Forearms, 5)]),
    lift("sumo_deadlift", 0, "hinge", &[(GluteMax, 30), (Quads, 20), (Adductors, 20), (Hamstrings, 10), (ErectorLower, 10), (TrapsUpper, 5), (Forearms, 5)]),
    lift("trap_bar_deadlift", 0, "hinge", &[(Quads, 30), (GluteMax, 30), (Hamstrings, 15), (ErectorLower, 10), (TrapsUpper, 10), (Forearms, 5)]),
    lift("romanian_deadlift", 0, "hinge", &[(Hamstrings, 45), (GluteMax, 30), (ErectorLower, 20), (Forearms, 5)]),
    lift("good_morning", 0, "hinge", &[(Hamstrings, 45), (ErectorLower, 30), (GluteMax, 25)]),
    lift("kettlebell_swing", 0, "hinge", &[(GluteMax, 45), (Hamstrings, 30), (ErectorLower, 15), (Forearms, 10)]),
    lift("hip_thrust", 0, "bridge", &[(GluteMax, 75), (Hamstrings, 15), (Quads, 10)]),
    lift("glute_kickback", 0, "kick", &[(GluteMax, 85), (Hamstrings, 15)]),
    lift("back_extension", 50, "hinge", &[(ErectorLower, 45), (GluteMax, 30), (Hamstrings, 25)]),
    lift("lying_leg_curl", 0, "curl", &[(Hamstrings, 90), (Calves, 10)]),
    lift("seated_leg_curl", 0, "curl", &[(Hamstrings, 95), (Calves, 5)]),
    lift("hip_adduction", 0, "squeeze", &[(Adductors, 100)]),
    lift("hip_abduction", 0, "spread", &[(GluteMed, 80), (GluteMax, 20)]),
    lift("standing_calf_raise", 0, "raise", &[(Calves, 100)]),
    lift("seated_calf_raise", 0, "raise", &[(Calves, 100)]),
    lift("tibialis_raise", 0, "raise", &[(Tibialis, 100)]),
    // Middle and neck
    lift("crunch", 30, "curl", &[(AbsUpper, 80), (AbsLower, 20)]),
    lift("cable_crunch", 0, "curl", &[(AbsUpper, 65), (AbsLower, 20), (Obliques, 15)]),
    lift("hanging_leg_raise", 35, "raise", &[(AbsLower, 60), (AbsUpper, 20), (Obliques, 10), (Forearms, 10)]),
    lift("russian_twist", 0, "twist", &[(Obliques, 65), (AbsUpper, 20), (AbsLower, 15)]),
    lift("neck_curl", 0, "nod", &[(Neck, 100)]),
    lift("neck_extension", 0, "nod", &[(Neck, 90), (TrapsUpper, 10)]),
];
