import raw from './program.json'
import { ALT_META } from './alternatives'
import { ALT_PARENT, guessEquip, SUBS } from './subs'

export type ProgramId = 'fullbody' | 'upperlower' | 'bodypart'
/** where a workout comes from: one of the three routines, or `custom` — a workout you built yourself (its `day`
 *  is the workout's id, see State.custom) */
export type RoutineId = ProgramId | 'custom'

export interface Exercise {
  name: string
  sets: number
  reps: number
  unit: 'reps' | 'sec'
  rpe: number
  /** rest range in minutes, [low, high] */
  rest: [number, number]
}

export interface Workout {
  title: string
  exercises: Exercise[]
}

export interface Program {
  name: string
  weeks: Workout[][]
}

export const PROGRAMS = raw as unknown as Record<ProgramId, Program>

export const PROGRAM_META: Record<ProgramId, { days: number; blurb: string; schedule: string }> = {
  fullbody: { days: 3, blurb: 'Every muscle, three times a week', schedule: 'Mon · Wed · Fri' },
  upperlower: { days: 4, blurb: 'Alternate lower and upper days', schedule: 'Mon · Tue · Thu · Fri' },
  bodypart: { days: 5, blurb: 'One or two muscle groups per day', schedule: 'Mon · Tue · Wed · Fri · Sat' },
}

export const PROGRAM_IDS = Object.keys(PROGRAM_META) as ProgramId[]

/** "Upper/Lower", or "Your workouts" for one you built */
export const routineName = (id: RoutineId) => (id === 'custom' ? 'Your workouts' : PROGRAMS[id].name)
export const TOTAL_WEEKS = 8

export type Equipment = 'barbell' | 'ezbar' | 'bench' | 'dumbbell' | 'cable' | 'machine' | 'chestMachine' | 'bar' | 'bodyweight' | 'mat' | 'band' | 'plate'

interface ExerciseMeta {
  equip: Equipment
  muscles: string[]
  /** short form cue */
  cue: string
  /** reps are counted per side */
  perSide?: boolean
  /** weight field label override; null hides it */
  weightLabel?: string | null
  /** the weight is what one side lifts: one of two dumbbells or cable handles, or the one arm or leg that works */
  weightPerSide?: boolean
}

const M: Record<string, ExerciseMeta> = {
  'ASSISTED DIP': { equip: 'bar', muscles: ['Chest', 'Triceps'], cue: 'Lean a little forward and sink until your shoulders pass your elbows.', weightLabel: 'Assist' },
  'BACK SQUAT': { equip: 'barbell', muscles: ['Quads', 'Glutes'], cue: 'Big breath, brace, sit down between your heels and drive the floor away.' },
  'BARBELL BENCH PRESS': { equip: 'bench', muscles: ['Chest', 'Triceps', 'Front delts'], cue: 'Pin your shoulder blades, touch low chest, press up and slightly back.' },
  'BARBELL BENT OVER ROW': { equip: 'barbell', muscles: ['Upper back', 'Lats'], cue: 'Hinge to about 45°, row the bar to your belly button, no swinging.' },
  'BARBELL HIP THRUST': { equip: 'barbell', muscles: ['Glutes'], cue: 'Upper back on the bench, ribs down, finish the rep with your glutes.' },
  'BENT OVER REVERSE DUMBBELL FLYE': { equip: 'dumbbell', muscles: ['Rear delts'], cue: 'Hinge over, soft elbows, sweep the bells wide — not up.', weightPerSide: true },
  'BICYCLE CRUNCH': { equip: 'mat', muscles: ['Abs', 'Obliques'], cue: 'Rotate through the ribcage, slow and deliberate, no neck pulling.', weightLabel: null, perSide: true },
  'CABLE FLYE': { equip: 'cable', muscles: ['Chest'], cue: 'Lock a slight elbow bend and hug a big tree; squeeze at the middle.', weightPerSide: true },
  'CABLE LATERAL RAISE': { equip: 'cable', muscles: ['Side delts'], cue: 'Lead with the elbow and raise out to shoulder height.', perSide: true, weightPerSide: true },
  'CABLE REVERSE FLYE': { equip: 'cable', muscles: ['Rear delts'], cue: 'Cross the cables and pull out wide at shoulder height.', weightPerSide: true },
  'CABLE SEATED ROW': { equip: 'cable', muscles: ['Mid back', 'Lats'], cue: 'Tall chest, pull to your stomach, let the blades reach forward on the way back.' },
  'CABLE TRICEP KICKBACK': { equip: 'cable', muscles: ['Triceps'], cue: 'Upper arm glued to your side, extend all the way back.', perSide: true, weightPerSide: true },
  'CHEST-SUPPORTED T-BAR ROW': { equip: 'machine', muscles: ['Upper back', 'Lats'], cue: 'Chest stays on the pad; drive the elbows back and pause up top.' },
  'CLOSE-GRIP BENCH PRESS': { equip: 'bench', muscles: ['Triceps', 'Chest'], cue: 'Shoulder-width grip, elbows tucked close, touch low chest.' },
  'CRUNCH': { equip: 'mat', muscles: ['Abs'], cue: 'Curl your ribs toward your hips and exhale hard at the top.', weightLabel: null },
  'DEADLIFT': { equip: 'barbell', muscles: ['Hamstrings', 'Glutes', 'Back'], cue: 'Bar over mid-foot, lats tight, push the floor away and keep it close.' },
  'DUMBBELL FLOOR PRESS': { equip: 'dumbbell', muscles: ['Chest', 'Triceps'], cue: 'Lower until the elbows kiss the floor, then press straight up.', weightPerSide: true },
  'DUMBBELL INCLINE PRESS': { equip: 'dumbbell', muscles: ['Upper chest', 'Front delts'], cue: 'Bench around 30–45°, deep stretch at the bottom, press up and in.', weightPerSide: true },
  'DUMBBELL LATERAL RAISE': { equip: 'dumbbell', muscles: ['Side delts'], cue: 'Think “out” toward the walls, stop around shoulder height.', weightPerSide: true },
  'DUMBBELL ROW': { equip: 'dumbbell', muscles: ['Lats', 'Upper back'], cue: 'Brace on the bench and pull the bell toward your hip.', perSide: true, weightPerSide: true },
  'DUMBBELL SEATED SHOULDER PRESS': { equip: 'dumbbell', muscles: ['Shoulders', 'Triceps'], cue: 'Back on the pad, full range from shoulders to lockout.', weightPerSide: true },
  'DUMBBELL SINGLE-LEG HIP THRUST': { equip: 'dumbbell', muscles: ['Glutes'], cue: 'One foot planted, weight on the hip, drive up and squeeze.', perSide: true, weightPerSide: true },
  'DUMBBELL SKULL CRUSHER': { equip: 'dumbbell', muscles: ['Triceps'], cue: 'Upper arms stay still; lower beside your head and extend.', weightPerSide: true },
  'DUMBBELL SUPINATED CURL': { equip: 'dumbbell', muscles: ['Biceps'], cue: 'Palms up, elbows pinned, hard squeeze at the top.', weightPerSide: true },
  'DUMBBELL WALKING LUNGE': { equip: 'dumbbell', muscles: ['Quads', 'Glutes'], cue: 'Medium steps, back knee toward the floor, push through the front foot.', perSide: true, weightPerSide: true },
  'EZ BAR CURL': { equip: 'ezbar', muscles: ['Biceps'], cue: 'Elbows by your sides, no hip swing, control the lowering.' },
  'GOBLET SQUAT': { equip: 'dumbbell', muscles: ['Quads', 'Glutes'], cue: 'Hold the bell at your chest, sit between your knees, stay tall.' },
  'HAMMER CURL': { equip: 'dumbbell', muscles: ['Biceps', 'Forearms'], cue: 'Neutral grip, thumbs up, curl without rocking.', weightPerSide: true },
  'HANGING LEG RAISE': { equip: 'bar', muscles: ['Abs'], cue: 'Kill the swing and tilt your pelvis up as the legs rise.', weightLabel: null },
  'LAT PULLDOWN': { equip: 'cable', muscles: ['Lats', 'Biceps'], cue: 'Chest up, drive the elbows down to your sides.' },
  'LEG CURL': { equip: 'machine', muscles: ['Hamstrings'], cue: 'Curl all the way in and control the way back.' },
  'LEG EXTENSION': { equip: 'machine', muscles: ['Quads'], cue: 'Squeeze the quads to lock out, slow on the way down.' },
  'LEG PRESS': { equip: 'machine', muscles: ['Quads', 'Glutes'], cue: 'Go deep without your lower back peeling off the pad.' },
  'LYING LEG CURL': { equip: 'machine', muscles: ['Hamstrings'], cue: 'Hips pressed into the pad, curl fully, control down.' },
  'MACHINE INCLINE CHEST PRESS': { equip: 'chestMachine', muscles: ['Upper chest'], cue: 'Shoulder blades back, full stretch, press smoothly.' },
  'MACHINE SEATED HIP ABDUCTION': { equip: 'machine', muscles: ['Glutes'], cue: 'Lean slightly forward and push the pads out with your glutes.' },
  'NEUTRAL-GRIP PULLDOWN': { equip: 'cable', muscles: ['Lats'], cue: 'Palms facing, pull the handle to your upper chest.' },
  'OVERHEAD PRESS': { equip: 'barbell', muscles: ['Shoulders', 'Triceps'], cue: 'Glutes tight, move your head out of the way, press up and back.' },
  'PEC DECK': { equip: 'chestMachine', muscles: ['Chest'], cue: 'Big stretch at the open, full squeeze when the pads meet.' },
  'PLANK': { equip: 'mat', muscles: ['Core'], cue: 'Straight line from head to heels, squeeze glutes and abs.', weightLabel: null },
  'REVERSE PEC DECK': { equip: 'chestMachine', muscles: ['Rear delts'], cue: 'Sweep the handles out and back, keep the traps quiet.' },
  'REVERSE-GRIP LAT PULLDOWN': { equip: 'cable', muscles: ['Lats', 'Biceps'], cue: 'Underhand, shoulder-width grip; elbows down to your sides.' },
  'ROMANIAN DEADLIFT': { equip: 'barbell', muscles: ['Hamstrings', 'Glutes'], cue: 'Push the hips back with a neutral spine until the hamstrings stretch.' },
  'SEATED FACE PULL': { equip: 'cable', muscles: ['Rear delts', 'Upper back'], cue: 'Pull the rope toward your face, hands finishing wide.' },
  'SEATED LEG CURL': { equip: 'machine', muscles: ['Hamstrings'], cue: 'Lean forward slightly for extra stretch, curl fully.' },
  'SINGLE-ARM CABLE CURL': { equip: 'cable', muscles: ['Biceps'], cue: 'Face away from the stack, arm slightly behind you, curl.', perSide: true, weightPerSide: true },
  'SINGLE-ARM PULLDOWN': { equip: 'cable', muscles: ['Lats'], cue: 'Weaker arm first, then match those reps with the other.', perSide: true, weightPerSide: true },
  'SINGLE-ARM ROPE TRICEP EXTENSION': { equip: 'cable', muscles: ['Triceps'], cue: 'Elbow fixed, extend fully and pause at lockout.', perSide: true, weightPerSide: true },
  'SINGLE-LEG LEG EXTENSION': { equip: 'machine', muscles: ['Quads'], cue: 'One leg at a time, squeeze hard at the top.', perSide: true, weightPerSide: true },
  'SINGLE-LEG LYING LEG CURL': { equip: 'machine', muscles: ['Hamstrings'], cue: 'One leg at a time, hips down, full curl.', perSide: true, weightPerSide: true },
  'STANDING CALF RAISE': { equip: 'machine', muscles: ['Calves'], cue: 'All the way up on your toes, deep stretch at the bottom, no bouncing.' },
  // not in any routine or the book's substitutes: having meta here is what makes them addable to a workout
  'SMITH MACHINE SHOULDER PRESS': { equip: 'machine', muscles: ['Shoulders', 'Triceps'], cue: 'Bench upright under the bar, lower it to your chin, press straight up to lockout.' },
  'ROMAN CHAIR BACK EXTENSION': { equip: 'machine', muscles: ['Lower back', 'Glutes', 'Hamstrings'], cue: 'Hinge at the hips, round down slowly, squeeze your glutes to come up level — not past it.' },
}

const FALLBACK: ExerciseMeta = { equip: 'machine', muscles: [], cue: '' }

export function metaFor(name: string): ExerciseMeta {
  if (M[name]) return M[name]
  // substitutes from the book: their own cue and muscles (alternatives.ts), the equipment guessed from the name;
  // one without its own (a newer substitute) borrows the muscles of the exercise it replaces
  const parent = ALT_PARENT[name]
  if (parent) {
    const own = ALT_META[name]
    const equip = own?.equip ?? guessEquip(name)
    const noWeight = equip === 'bodyweight' && /CRUNCH|SIT-UP|HOLD|BAND WALK|PUSH-UP/.test(name)
    return {
      equip,
      muscles: own?.muscles ?? M[parent]?.muscles ?? [],
      cue: own?.cue ?? '',
      perSide: own?.perSide,
      weightPerSide: own?.weightPerSide,
      weightLabel: own && own.weightLabel !== undefined ? own.weightLabel : noWeight ? null : undefined,
    }
  }
  return FALLBACK
}

export function prettyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/(^|[\s-])([a-z])/g, (_, p, c) => p + c.toUpperCase())
    .replace(/\bEz\b/, 'EZ')
    .replace(/\bJm\b/, 'JM')
    .replace(/\bV Sit/, 'V-Sit')
    .replace(/\bT-bar\b/i, 'T-Bar')
}

export function youtubeUrl(name: string): string {
  const q = `${prettyName(name)} how to proper form`
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`
}

/** the rest between sets, as the timer counts it: the low end of the program's range ("2 min", "30 s") */
export function formatRest([lo]: [number, number]): string {
  return lo < 1 ? `${Math.round(lo * 60)} s` : `${lo} min`
}

/** "3 × 8 reps", "3 × 30s hold", "3 × 10 reps / side". `name`: the exercise actually done, when it's a swap
 *  (a swap keeps the sets and reps, but whether they're per side is its own) */
export function setsReps(ex: Exercise, name = ex.name): string {
  const amount = ex.unit === 'sec' ? `${ex.reps}s hold` : `${ex.reps} reps${metaFor(name).perSide ? ' / side' : ''}`
  return `${ex.sets} × ${amount}`
}

/** rough session length in minutes: ~40s per set of work + average rest — of the exercises as they'll be done,
 *  with the sets and rest you've set for them (`workoutAsDone` in store.ts) */
export function estimateMinutes(exercises: Pick<Exercise, 'sets' | 'rest'>[]): number {
  const secs = exercises.reduce((acc, e) => {
    const rest = ((e.rest[0] + e.rest[1]) / 2) * 60
    return acc + e.sets * 40 + (e.sets - 1) * rest + 60
  }, 0)
  return Math.round(secs / 60 / 5) * 5
}

/* ---------------------------------------------------------------- adding exercises to a workout */

/** body parts the exercise picker is sorted by, built on each exercise's muscles (its first, main muscle) */
export const BODY_PARTS = ['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core'] as const
export type BodyPart = (typeof BODY_PARTS)[number] | 'Other'

const PART_OF_MUSCLE: Record<string, BodyPart> = {
  Chest: 'Chest',
  'Upper chest': 'Chest',
  Lats: 'Back',
  'Upper back': 'Back',
  'Mid back': 'Back',
  'Lower back': 'Back',
  Back: 'Back',
  Shoulders: 'Shoulders',
  'Front delts': 'Shoulders',
  'Side delts': 'Shoulders',
  'Rear delts': 'Shoulders',
  Biceps: 'Arms',
  Triceps: 'Arms',
  Forearms: 'Arms',
  Quads: 'Legs',
  Hamstrings: 'Legs',
  Glutes: 'Legs',
  Calves: 'Legs',
  Abs: 'Core',
  Obliques: 'Core',
  Core: 'Core',
}

export function bodyPartOf(name: string): BodyPart {
  return PART_OF_MUSCLE[metaFor(name).muscles[0] ?? ''] ?? 'Other'
}

/**
 * The kinds of workout an exercise belongs in, for the picker's top row of filters (a suggested workout, so to
 * speak): Push or Pull by how its main muscle moves the weight, Upper or Lower by where that muscle is. An
 * exercise has one of each (a squat is Push and Lower, a row Pull and Upper); core work has neither.
 */
export const MOVES = ['Push', 'Pull', 'Upper', 'Lower'] as const
export type Move = (typeof MOVES)[number]

const PUSH_MUSCLES = new Set(['Chest', 'Upper chest', 'Shoulders', 'Front delts', 'Side delts', 'Triceps', 'Quads', 'Calves'])
const PULL_MUSCLES = new Set(['Lats', 'Upper back', 'Mid back', 'Lower back', 'Back', 'Rear delts', 'Biceps', 'Forearms', 'Hamstrings', 'Glutes'])

export function movesOf(name: string): Move[] {
  const main = metaFor(name).muscles[0] ?? ''
  const part = bodyPartOf(name)
  const moves: Move[] = []
  if (PUSH_MUSCLES.has(main)) moves.push('Push')
  if (PULL_MUSCLES.has(main)) moves.push('Pull')
  // the lower back works with the hips (back extensions, hinges): a lower-body exercise
  if (part === 'Legs' || main === 'Lower back') moves.push('Lower')
  else if (part !== 'Core' && part !== 'Other') moves.push('Upper')
  return moves
}

/** every exercise the app knows: all three routines' exercises, the book's substitutes, and anything with meta */
export const ALL_EXERCISES: string[] = (() => {
  const names = new Set<string>()
  for (const prog of Object.values(PROGRAMS)) for (const week of prog.weeks) for (const w of week) for (const e of w.exercises) names.add(e.name)
  for (const alts of Object.values(SUBS)) for (const alt of alts) names.add(alt.name)
  for (const name of Object.keys(M)) names.add(name)
  return [...names].sort((a, b) => prettyName(a).localeCompare(prettyName(b)))
})()

const DEFAULT_PRESCRIPTION: Omit<Exercise, 'name'> = { sets: 3, reps: 12, unit: 'reps', rpe: 8, rest: [1, 2] }

/**
 * Sets, reps and rest for an exercise added to a workout. If the program prescribes it anywhere, use that
 * (this week's prescription first, so it progresses with the weeks); a substitute borrows the exercise it
 * stands in for; anything else gets 3 × 12 with 1–2 min rest.
 */
export function prescriptionFor(name: string, program: RoutineId, week: number): Exercise {
  const find = (n: string): Exercise | undefined => {
    const order = [...PROGRAM_IDS.filter((p) => p === program), ...PROGRAM_IDS.filter((p) => p !== program)]
    for (const p of order) {
      const weeks = PROGRAMS[p].weeks
      // this week first, then the nearest weeks
      const byDistance = weeks.map((_, i) => i).sort((a, b) => Math.abs(a - (week - 1)) - Math.abs(b - (week - 1)))
      for (const i of byDistance) for (const w of weeks[i]) for (const e of w.exercises) if (e.name === n) return e
    }
    return undefined
  }
  const hit = find(name) ?? (ALT_PARENT[name] ? find(ALT_PARENT[name]) : undefined)
  return { ...(hit ?? DEFAULT_PRESCRIPTION), name }
}
