import { motion } from 'framer-motion'
import { easeOut } from '../lib/motion'
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react'
import {
  ArrowDataTransferHorizontalIcon,
  Undo02Icon,
  DragDropVerticalIcon,
  MinusSignCircleIcon,
  MinusSignIcon,
  PlusSignIcon,
  Search01Icon,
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
  SnowflakeIcon,
  PulleyIcon,
  ShoulderIcon,
  StretchHorizontalIcon,
  WeightIcon,
  WorkoutGymnasticsIcon,
  YogaMatIcon,
  PauseIcon,
  PlayIcon,
  ArrowReloadHorizontalIcon,
  Copy01Icon,
  CloudOffIcon,
  CloudUploadIcon,
  CloudSavingDone01Icon,
  CloudAlertIcon,
  Cancel01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  ArrowRight02Icon,
  SkipForwardIcon,
  ArrowLeftRightIcon,
  PencilEdit01Icon,
  Delete02Icon,
  StopWatchIcon,
  UndoIcon,
  LeftToRightListBulletIcon,
  Tick02Icon,
  Settings02Icon,
  ChartLineData01Icon,
  YoutubeIcon,
  ChampionIcon,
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
      transition={{ duration: 0.2, ease: easeOut }}
    >
      {icon}
    </motion.span>
  )
}

/* small UI icons — all Hugeicons, stroke · rounded (the free set's style), at stroke 2 */
type IP = { size?: number }

export const IconClose = ({ size = 22 }: IP) => <HugeiconsIcon icon={Cancel01Icon} size={size} strokeWidth={2} color="currentColor" />
export const IconBack = ({ size = 22 }: IP) => <HugeiconsIcon icon={ArrowLeft01Icon} size={size} strokeWidth={2} color="currentColor" />
export const IconNext = ({ size = 22 }: IP) => <HugeiconsIcon icon={ArrowRight02Icon} size={size} strokeWidth={2} color="currentColor" />
export const IconChevron = ({ size = 22 }: IP) => <HugeiconsIcon icon={ArrowRight01Icon} size={size} strokeWidth={2} color="currentColor" />
export const IconSkip = ({ size = 22 }: IP) => <HugeiconsIcon icon={SkipForwardIcon} size={size} strokeWidth={2} color="currentColor" />
export const IconSwap = ({ size = 22 }: IP) => <HugeiconsIcon icon={ArrowLeftRightIcon} size={size} strokeWidth={2} color="currentColor" />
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
/** back to how it was (a changed number → the program's) */
export function IconUndo({ size = 14 }: IP) {
  return <HugeiconsIcon icon={Undo02Icon} size={size} strokeWidth={2.2} color="currentColor" />
}
/** a stepper's − and + */
export const IconMinus = ({ size = 14 }: IP) => <HugeiconsIcon icon={MinusSignIcon} size={size} strokeWidth={2.6} color="currentColor" />
export const IconAdd = ({ size = 14 }: IP) => <HugeiconsIcon icon={PlusSignIcon} size={size} strokeWidth={2.6} color="currentColor" />
/** convert between two units (kg ⇄ lb) */
export function IconConvert({ size = 14 }: IP) {
  return <HugeiconsIcon icon={ArrowDataTransferHorizontalIcon} size={size} strokeWidth={2} color="currentColor" />
}
export const IconPencil = ({ size = 22 }: IP) => <HugeiconsIcon icon={PencilEdit01Icon} size={size} strokeWidth={2} color="currentColor" />
export const IconTrash = ({ size = 22 }: IP) => <HugeiconsIcon icon={Delete02Icon} size={size} strokeWidth={2} color="currentColor" />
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

export const IconTimer = ({ size = 22 }: IP) => <HugeiconsIcon icon={StopWatchIcon} size={size} strokeWidth={2} color="currentColor" />
export const IconRewind = ({ size = 22 }: IP) => <HugeiconsIcon icon={UndoIcon} size={size} strokeWidth={2} color="currentColor" />
export const IconList = ({ size = 22 }: IP) => <HugeiconsIcon icon={LeftToRightListBulletIcon} size={size} strokeWidth={2} color="currentColor" />
export const IconCheck = ({ size = 22 }: IP) => <HugeiconsIcon icon={Tick02Icon} size={size} strokeWidth={2} color="currentColor" />
export const IconGear = ({ size = 22 }: IP) => <HugeiconsIcon icon={Settings02Icon} size={size} strokeWidth={2} color="currentColor" />
/** a new version of the app (the update toast) */
export const IconRefresh = ({ size = 18 }: IP) => <HugeiconsIcon icon={ArrowReloadHorizontalIcon} size={size} strokeWidth={2} color="currentColor" />
/** pause / play: the warm-up timer's Pause ⇄ Resume, and the Start buttons */
export const IconPause = ({ size = 18 }: IP) => <HugeiconsIcon icon={PauseIcon} size={size} strokeWidth={2} color="currentColor" />
export const IconPlay = ({ size = 18 }: IP) => <HugeiconsIcon icon={PlayIcon} size={size} strokeWidth={2} color="currentColor" />
export const IconChart = ({ size = 22 }: IP) => <HugeiconsIcon icon={ChartLineData01Icon} size={size} strokeWidth={2} color="currentColor" />
export const IconPlus = ({ size = 22 }: IP) => <HugeiconsIcon icon={PlusSignIcon} size={size} strokeWidth={2} color="currentColor" />
/** YouTube links — follows currentColor */
export const IconYouTube = ({ size = 20 }: IP) => <HugeiconsIcon icon={YoutubeIcon} size={size} strokeWidth={1.8} color="currentColor" />
/** the finish screen's trophy */
export const IconTrophy = ({ size = 26 }: IP) => <HugeiconsIcon icon={ChampionIcon} size={size} strokeWidth={2} color="currentColor" />
/** Hugeicons' tick as a path, for a check that draws itself in (the finish screen's) */
export const TICK_PATH = String(Tick02Icon[0][1].d)

export function IconFire({ size = 16 }: IP) {
  return <HugeiconsIcon icon={FireIcon} size={size} strokeWidth={1.8} color="currentColor" />
}

export function IconHeart({ size = 16 }: IP) {
  return <HugeiconsIcon icon={FavouriteIcon} size={size} strokeWidth={2} color="currentColor" />
}

export function IconSnowflake({ size = 16 }: IP) {
  return <HugeiconsIcon icon={SnowflakeIcon} size={size} strokeWidth={2} color="currentColor" />
}

export function IconInfo({ size = 16 }: IP) {
  return <HugeiconsIcon icon={InformationCircleIcon} size={size} strokeWidth={1.8} color="currentColor" />
}

export const IconCopy = ({ size = 18 }: IP) => <HugeiconsIcon icon={Copy01Icon} size={size} strokeWidth={2} color="currentColor" />

// sync's status (the pill by the logo, SyncPill)
export const IconCloudOff = ({ size = 16 }: IP) => <HugeiconsIcon icon={CloudOffIcon} size={size} strokeWidth={2} color="currentColor" />
export const IconCloudUp = ({ size = 16 }: IP) => <HugeiconsIcon icon={CloudUploadIcon} size={size} strokeWidth={2} color="currentColor" />
export const IconCloudDone = ({ size = 16 }: IP) => <HugeiconsIcon icon={CloudSavingDone01Icon} size={size} strokeWidth={2} color="currentColor" />
export const IconCloudAlert = ({ size = 16 }: IP) => <HugeiconsIcon icon={CloudAlertIcon} size={size} strokeWidth={2} color="currentColor" />
