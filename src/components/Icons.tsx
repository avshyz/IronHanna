import { motion } from 'framer-motion'
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react'
import {
  ArrowDataTransferHorizontalIcon,
  DragDropVerticalIcon,
  MinusSignCircleIcon,
  Search01Icon,
  Undo02Icon,
  BackMuscleBodyIcon,
  BicepsFlexedIcon,
  BodyPartLegIcon,
  BodyPartSixPackIcon,
  BodyWeightIcon,
  Dumbbell02Icon,
  Dumbbell03Icon,
  EquipmentBenchPressIcon,
  EquipmentChestPressIcon,
  EquipmentGym01Icon,
  EquipmentGym02Icon,
  FavouriteIcon,
  FireIcon,
  InformationCircleIcon,
  IceCubesIcon,
  SnowflakeIcon,
  PulleyIcon,
  ShoulderIcon,
  StretchHorizontalIcon,
  WeightIcon,
  WorkoutGymnasticsIcon,
  YogaMatIcon,
  PauseIcon,
  PlayIcon,
} from '@hugeicons/core-free-icons'
import type { Equipment } from '../data'

// All equipment icons come from Hugeicons (free set, MIT).
const EQUIP: Record<Equipment, IconSvgElement> = {
  barbell: Dumbbell02Icon,
  ezbar: Dumbbell02Icon,
  bench: EquipmentBenchPressIcon,
  dumbbell: Dumbbell03Icon,
  cable: PulleyIcon,
  machine: EquipmentGym01Icon,
  chestMachine: EquipmentChestPressIcon,
  bar: EquipmentGym02Icon,
  bodyweight: BodyWeightIcon,
  mat: YogaMatIcon,
  band: StretchHorizontalIcon,
  plate: WeightIcon,
}

/** Equipment icon. `draw` gives it a small pop-in (used on the exercise header only). */
export function EquipIcon({ type, size = 96, draw = false }: { type: Equipment; size?: number; draw?: boolean }) {
  const icon = <HugeiconsIcon icon={EQUIP[type] ?? EquipmentGym01Icon} size={size} strokeWidth={1.6} color="currentColor" />
  if (!draw) return icon
  return (
    <motion.span
      style={{ display: 'grid' }}
      initial={{ opacity: 0, transform: 'scale(0.85)' }}
      animate={{ opacity: 1, transform: 'scale(1)' }}
      transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
    >
      {icon}
    </motion.span>
  )
}

/* small UI icons */
type IP = { size?: number }
const s = (size = 22) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
})

export const IconClose = ({ size }: IP) => (
  <svg {...s(size)}><path d="M6 6l12 12M18 6L6 18" /></svg>
)
export const IconBack = ({ size }: IP) => (
  <svg {...s(size)}><path d="M15 5l-7 7 7 7" /></svg>
)
export const IconNext = ({ size }: IP) => (
  <svg {...s(size)}><path d="M5 12h14M13 6l6 6-6 6" /></svg>
)
export const IconChevron = ({ size }: IP) => (
  <svg {...s(size)}><path d="M9 6l6 6-6 6" /></svg>
)
export const IconSkip = ({ size }: IP) => (
  <svg {...s(size)}><path d="M5 5l9 7-9 7V5zM18 5v14" /></svg>
)
export const IconSwap = ({ size }: IP) => (
  <svg {...s(size)}><path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" /></svg>
)
/** search field */
export function IconSearch({ size = 16 }: IP) {
  return <HugeiconsIcon icon={Search01Icon} size={size} strokeWidth={2} color="currentColor" />
}
/** drag handle on a row you can reorder */
export function IconGrip({ size = 20 }: IP) {
  return <HugeiconsIcon icon={DragDropVerticalIcon} size={size} strokeWidth={2} color="currentColor" />
}
/** remove something you added */
export function IconRemove({ size = 20 }: IP) {
  return <HugeiconsIcon icon={MinusSignCircleIcon} size={size} strokeWidth={1.8} color="currentColor" />
}
/** undo a change (put the planned exercise back) */
export function IconUndo({ size = 18 }: IP) {
  return <HugeiconsIcon icon={Undo02Icon} size={size} strokeWidth={2} color="currentColor" />
}
/** convert between two units (kg ⇄ lb) */
export function IconConvert({ size = 14 }: IP) {
  return <HugeiconsIcon icon={ArrowDataTransferHorizontalIcon} size={size} strokeWidth={2} color="currentColor" />
}
export const IconPencil = ({ size }: IP) => (
  <svg {...s(size)}><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" /></svg>
)
export const IconPin = ({ size }: IP) => (
  <svg {...s(size)}><path d="M9 4h6l-1 5 3 3v2H7v-2l3-3-1-5zM12 14v6" /></svg>
)
export const IconTrash = ({ size }: IP) => (
  <svg {...s(size)}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>
)
/** Which part of the body a workout trains — a small figure with that region lit. */
export type BodyFocus = 'full' | 'upper' | 'lower' | 'chest' | 'back' | 'legsAbs' | 'shoulders'

export function bodyFocusFor(title: string): BodyFocus {
  const t = title.toLowerCase()
  if (t.startsWith('full')) return 'full'
  if (t.startsWith('upper')) return 'upper'
  if (t.startsWith('lower')) return 'lower'
  if (t.startsWith('chest')) return 'chest'
  if (t.startsWith('back')) return 'back'
  if (t.startsWith('legs')) return 'legsAbs'
  if (t.startsWith('shoulders')) return 'shoulders'
  return 'full'
}

const BODY: Record<BodyFocus, IconSvgElement> = {
  full: WorkoutGymnasticsIcon,
  upper: BicepsFlexedIcon,
  lower: BodyPartLegIcon,
  chest: BodyWeightIcon,
  back: BackMuscleBodyIcon,
  legsAbs: BodyPartSixPackIcon,
  shoulders: ShoulderIcon,
}

export function WorkoutIcon({ focus, size = 24 }: { focus: BodyFocus; size?: number }) {
  return <HugeiconsIcon icon={BODY[focus]} size={size} strokeWidth={1.6} color="currentColor" />
}

export const IconTimer = ({ size }: IP) => (
  <svg {...s(size)}><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9 2h6" /></svg>
)
export const IconRewind = ({ size }: IP) => (
  <svg {...s(size)}><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
)
export const IconList = ({ size }: IP) => (
  <svg {...s(size)}><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" /></svg>
)
export const IconCheck = ({ size }: IP) => (
  <svg {...s(size)}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
)
export const IconGear = ({ size }: IP) => (
  <svg {...s(size)}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </svg>
)
/** pause / play for the warm-up timer (Hugeicons) */
export const IconPauseHi = ({ size = 18 }: IP) => <HugeiconsIcon icon={PauseIcon} size={size} strokeWidth={2} color="currentColor" />
export const IconPlayHi = ({ size = 18 }: IP) => <HugeiconsIcon icon={PlayIcon} size={size} strokeWidth={2} color="currentColor" />
export const IconPlay = ({ size }: IP) => (
  <svg {...s(size)} fill="currentColor" stroke="none"><path d="M8 5.5v13l11-6.5z" /></svg>
)
export const IconPause = ({ size }: IP) => (
  <svg {...s(size)} fill="currentColor" stroke="none"><rect x="6.5" y="5" width="4" height="14" rx="1.3" /><rect x="13.5" y="5" width="4" height="14" rx="1.3" /></svg>
)
export const IconChart = ({ size }: IP) => (
  <svg {...s(size)}><path d="M4 19h16M7 15l4-4 3 3 5-6" /></svg>
)
export const IconPlus = ({ size }: IP) => (
  <svg {...s(size)}><path d="M12 5v14M5 12h14" /></svg>
)
/** monochrome outline "play" mark for YouTube links — follows currentColor */
export const IconYouTube = ({ size = 20 }: IP) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
    <rect x="2.5" y="5" width="19" height="14" rx="4.5" />
    <path d="M10 9.2v5.6l4.8-2.8z" />
  </svg>
)

export function IconFire({ size = 16 }: IP) {
  return <HugeiconsIcon icon={FireIcon} size={size} strokeWidth={1.8} color="currentColor" />
}

export function IconHeart({ size = 16 }: IP) {
  return <HugeiconsIcon icon={FavouriteIcon} size={size} strokeWidth={2} color="currentColor" fill="currentColor" />
}

export function IconIce({ size = 16 }: IP) {
  return <HugeiconsIcon icon={IceCubesIcon} size={size} strokeWidth={1.8} color="currentColor" />
}

export function IconSnowflake({ size = 16 }: IP) {
  return <HugeiconsIcon icon={SnowflakeIcon} size={size} strokeWidth={2} color="currentColor" />
}

export function IconInfo({ size = 16 }: IP) {
  return <HugeiconsIcon icon={InformationCircleIcon} size={size} strokeWidth={1.8} color="currentColor" />
}
