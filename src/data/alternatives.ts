import type { Equipment } from './index'

/**
 * The book's substitutes (the exercises you can swap to, `SUBS`) aren't in any routine, and the book only lists
 * them: these are their cues and muscles, written for the app. Their equipment is guessed from the name
 * (`guessEquip`) unless `equip` says otherwise; `weightLabel` and `perSide` as in the routines' exercises (`M` in index.ts).
 */
export interface AltMeta {
  /** the equipment, where the name doesn't say it (a lunge done holding dumbbells, a row on a chest pad) or the
   *  guess reads the name wrong (a cable crunch is no floor crunch, a sliding leg curl isn't the machine's) */
  equip?: Equipment
  muscles: string[]
  cue: string
  perSide?: boolean
  /** weight field label override; null hides it (bodyweight moves) */
  weightLabel?: string | null
  /** the weight is what one side lifts (see ExerciseMeta) */
  weightPerSide?: boolean
}

export const ALT_META: Record<string, AltMeta> = {
  // chest
  'DUMBBELL BENCH PRESS': { muscles: ['Chest', 'Triceps', 'Front delts'], cue: 'Shoulder blades pinned, lower to a deep stretch, press up and slightly in.', weightPerSide: true },
  'MACHINE CHEST PRESS': { muscles: ['Chest', 'Triceps'], cue: 'Handles at mid-chest, shoulder blades back, press without shrugging.' },
  'SMITH MACHINE BENCH PRESS': { muscles: ['Chest', 'Triceps', 'Front delts'], cue: 'Bar over your lower chest, touch lightly, press straight up.' },
  'BARBELL INCLINE PRESS': { muscles: ['Upper chest', 'Front delts', 'Triceps'], cue: 'Bench at about 30°, touch your upper chest, press up and slightly back.' },
  'DEFICIT PUSH-UP': { muscles: ['Chest', 'Triceps'], cue: 'Hands on plates or handles, sink below them for the stretch, body in one line.', weightLabel: null },
  'DUMBBELL FLYE': { muscles: ['Chest'], cue: 'Slight bend in the elbows, open into a deep stretch, hug back up.', weightPerSide: true },
  'MACHINE DIP': { equip: 'machine', muscles: ['Chest', 'Triceps'], cue: 'Lean slightly forward, lower until your upper arms are level, press to lockout.' },

  // back
  'CHEST-SUPPORTED ROW': { equip: 'machine', muscles: ['Upper back', 'Lats'], cue: 'Chest on the pad, drive the elbows back, pause and squeeze.' },
  'CABLE SINGLE-ARM ROW': { muscles: ['Lats', 'Upper back'], cue: 'Reach forward for a stretch, then pull the elbow back past your side.', perSide: true, weightPerSide: true },
  'PULL-UP': { muscles: ['Lats', 'Biceps'], cue: 'Start from a full hang and pull your chest toward the bar.' },
  'NEUTRAL-GRIP PULL-UP': { muscles: ['Lats', 'Biceps'], cue: 'Palms facing, full hang, pull your chest up to the handles.' },
  'ASSISTED CHIN-UP': { muscles: ['Lats', 'Biceps'], cue: 'Underhand grip, full hang, pull your chin over the bar.', weightLabel: 'Assist' },
  'ASSISTED PULL-UP': { muscles: ['Lats', 'Biceps'], cue: 'Overhand grip, full hang, drive your elbows down to your sides.', weightLabel: 'Assist' },

  // shoulders
  'ARNOLD PRESS': { muscles: ['Shoulders', 'Triceps'], cue: 'Start with palms facing you and rotate them out as you press overhead.', weightPerSide: true },
  'MACHINE SEATED SHOULDER PRESS': { muscles: ['Shoulders', 'Triceps'], cue: 'Handles at shoulder height, back on the pad, press to lockout.' },
  'SEATED BARBELL SHOULDER PRESS': { muscles: ['Shoulders', 'Triceps'], cue: 'Back on the pad, lower to your upper chest, press straight overhead.' },
  'SEATED BARBELL OVERHEAD PRESS': { muscles: ['Shoulders', 'Triceps'], cue: 'Sit tall, brace, and press from your upper chest to a full lockout.' },
  'DUMBBELL OVERHEAD PRESS': { muscles: ['Shoulders', 'Triceps'], cue: 'Stand braced, glutes tight, press the bells from your shoulders to lockout.', weightPerSide: true },
  'MACHINE LATERAL RAISE': { muscles: ['Side delts'], cue: 'Pads on the outside of your elbows, raise to shoulder height, lower slowly.' },
  'RESISTANCE BAND LATERAL RAISE': { muscles: ['Side delts'], cue: 'Stand on the band, lead with the elbows, out to shoulder height.' },
  'PLATE LATERAL RAISE': { muscles: ['Side delts'], cue: 'Plates at your sides, lift them out to shoulder height without swinging.', weightPerSide: true },

  // arms
  'CLOSE-GRIP DUMBBELL BENCH PRESS': { muscles: ['Triceps', 'Chest'], cue: 'Bells touching, palms facing, elbows tucked; press them up together.', weightPerSide: true },
  'DUMBBELL TRICEP KICKBACK': { muscles: ['Triceps'], cue: 'Hinge over, upper arm still by your side, straighten the arm fully.', perSide: true, weightPerSide: true },
  'V-BAR PRESSDOWN': { muscles: ['Triceps'], cue: 'Elbows pinned to your sides, press down to lockout, control the way up.' },
  'SINGLE-ARM ROPE TRICEP PRESSDOWN': { muscles: ['Triceps'], cue: 'Elbow at your side, push down and slightly out to lockout.', perSide: true, weightPerSide: true },
  'EZ BAR SKULL CRUSHER': { muscles: ['Triceps'], cue: 'Upper arms stay still; lower the bar behind your head, then extend.' },
  'FLOOR PRESS': { muscles: ['Triceps', 'Chest'], cue: 'Lower until your upper arms rest on the floor, pause, press up.' },
  'PIN PRESS': { muscles: ['Triceps', 'Chest'], cue: 'Bar starts on pins a few inches above your chest; press from a dead stop.' },
  'JM PRESS': { muscles: ['Triceps'], cue: 'Elbows forward, lower the bar toward your chin, then press back up.' },
  'CABLE CURL': { muscles: ['Biceps'], cue: 'Elbows by your sides, curl up, keep the tension on the way down.' },
  'BARBELL CURL': { muscles: ['Biceps'], cue: 'Shoulder-width grip, elbows still, no hip swing.' },
  'SINGLE-ARM DUMBBELL CURL': { muscles: ['Biceps'], cue: 'Elbow still, turn the palm up as you curl, lower slowly.', perSide: true, weightPerSide: true },
  'INCLINE DUMBBELL CURL': { muscles: ['Biceps'], cue: 'Arms hang behind you on the incline; curl without moving the elbows.', weightPerSide: true },
  'EZ BAR REVERSE GRIP CURL': { muscles: ['Forearms', 'Biceps'], cue: 'Palms down, elbows pinned, curl up and lower slowly.' },
  'ROPE HAMMER CURL': { muscles: ['Biceps', 'Forearms'], cue: 'Thumbs up on the rope, elbows still, curl to your shoulders.' },

  // legs
  'HACK SQUAT': { muscles: ['Quads', 'Glutes'], cue: 'Back flat on the pad, sink deep with control, drive through the whole foot.' },
  'SMITH MACHINE SQUAT': { muscles: ['Quads', 'Glutes'], cue: 'Feet slightly in front of the bar, sit straight down, chest up.' },
  'SISSY SQUAT': { muscles: ['Quads'], cue: 'Hold on, rise onto your toes and let the knees travel forward as you lean back.' },
  'SMITH MACHINE REVERSE LUNGE': { muscles: ['Quads', 'Glutes'], cue: 'Step back, drop the back knee toward the floor, drive up through the front foot.', perSide: true },
  'BULGARIAN SPLIT SQUAT': { equip: 'dumbbell', muscles: ['Quads', 'Glutes'], cue: 'Back foot on the bench, sink straight down, keep the front heel planted.', perSide: true, weightPerSide: true },
  'WALKING LUNGE': { equip: 'dumbbell', muscles: ['Quads', 'Glutes'], cue: 'Long steady steps, back knee toward the floor, drive through the front heel.', perSide: true, weightPerSide: true },
  'TRAP BAR DEADLIFT': { muscles: ['Quads', 'Glutes', 'Hamstrings'], cue: 'Stand in the middle, chest up, push the floor away and stand tall.' },
  'SUMO DEADLIFT': { muscles: ['Glutes', 'Hamstrings', 'Quads'], cue: 'Wide stance, knees out, pull the slack out of the bar, then stand up.' },
  'LEG EXTENSION MACHINE HIP THRUST': { muscles: ['Glutes'], cue: 'Upper back on the seat, pad across your hips, drive up and squeeze at the top.' },
  'GLUTE BRIDGE': { muscles: ['Glutes', 'Hamstrings'], cue: 'Feet close to your hips, ribs down, lift with your glutes and pause at the top.' },
  'DUMBBELL 45° HYPEREXTENSION': { muscles: ['Glutes', 'Hamstrings', 'Lower back'], cue: 'Bell at your chest, round down slowly, squeeze your glutes to come up level.' },
  'CABLE PULL-THROUGH': { muscles: ['Glutes', 'Hamstrings'], cue: 'Face away from the stack, hinge back, snap your hips through to stand.' },
  'GLUTE HAM RAISE': { muscles: ['Hamstrings', 'Glutes'], cue: 'Knees just behind the pad, lower with a straight body, curl yourself back up.', weightLabel: null },
  'SWISS BALL CURL': { muscles: ['Hamstrings'], cue: 'Heels on the ball, hips up, curl it in without letting your hips drop.', weightLabel: null },
  'SINGLE-LEG SWISS BALL CURL': { muscles: ['Hamstrings'], cue: 'One heel on the ball, hips up, curl in and roll out slowly.', perSide: true, weightLabel: null },
  'SLIDING LEG CURL': { equip: 'bodyweight', muscles: ['Hamstrings'], cue: 'Heels on sliders, hips up; pull them in, then slide them out slowly.', weightLabel: null },
  'SINGLE-LEG SLIDING LEG CURL': { equip: 'bodyweight', muscles: ['Hamstrings'], cue: 'One heel on a slider, hips up; pull in, then slide out with control.', perSide: true, weightLabel: null },
  'LATERAL BAND WALK': { muscles: ['Glutes'], cue: 'Band above your knees, half squat, small steps sideways with the band tight.', weightLabel: null },
  'CABLE HIP ABDUCTION': { muscles: ['Glutes'], cue: 'Cuff on the outside ankle, sweep the leg out without leaning.', perSide: true, weightPerSide: true },
  'SEATED CALF RAISE': { muscles: ['Calves'], cue: 'Pad on your knees, full stretch at the bottom, pause at the top.' },
  'LEG PRESS CALF PRESS': { muscles: ['Calves'], cue: 'Balls of your feet on the platform’s edge, deep stretch, push all the way up.' },

  // core
  'CABLE CRUNCH': { equip: 'cable', muscles: ['Abs'], cue: 'Kneel with the rope by your head; curl your ribs toward your hips, hips still.' },
  'V SIT-UP': { muscles: ['Abs'], cue: 'Lift your legs and torso together, reach for your toes, lower slowly.', weightLabel: null },
  'REVERSE CRUNCH': { muscles: ['Abs'], cue: 'Lying down, roll your hips off the floor toward your chest, lower slowly.', weightLabel: null },
  "CAPTAIN'S CHAIR CRUNCH": { muscles: ['Abs'], cue: 'Back on the pad, bring your knees to your chest and tilt your pelvis up.', weightLabel: null },
  'HANGING LEG RAISE HOLD': { muscles: ['Abs'], cue: 'Hang still with your legs raised to hip height and hold without swinging.', weightLabel: null },
  'PALLOF PRESS': { muscles: ['Core', 'Obliques'], cue: 'Side-on to the cable, press the handle straight out and don’t let it turn you.', perSide: true },
}
