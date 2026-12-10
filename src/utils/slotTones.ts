import { TIME_SLOTS, type RoomDaySchedule } from '../shared/rooms';

export type SlotClassTone = 0 | 1 | 2;

export interface SlotVisualMeta {
  occupied: boolean;
  toneIndex: SlotClassTone;
  classKey: string | null;
  isClassStart: boolean;
  isClassEnd: boolean;
  /** True when this slot starts a new class immediately after another class ended */
  hasLeftClassBoundary: boolean;
}

/**
 * Three distinct class colors (gray, purple, yellow — no black)
 * so consecutive back-to-back classes are immediately distinguishable on screen,
 * in printouts, and in exported PNG images.
 */
export const CLASS_TONE_HEX: Record<SlotClassTone, string> = {
  0: '#9ca3af', // Gris
  1: '#9333ea', // Morado
  2: '#facc15', // Amarillo
};

export const CLASS_TONE_GRAYSCALE_HEX: Record<SlotClassTone, string> = {
  0: '#94a3b8',
  1: '#334155',
  2: '#cbd5e1',
};

export const CLASS_TONE_CSS_CLASS: Record<SlotClassTone, string> = {
  0: 'timetable-slot-tone-0',
  1: 'timetable-slot-tone-1',
  2: 'timetable-slot-tone-2',
};

export const CLASS_TONE_SCREEN_CLASS: Record<SlotClassTone, string> = {
  0: 'timetable-slot-tone-0 bg-gray-400 hover:bg-gray-500 border-gray-500/45',
  1: 'timetable-slot-tone-1 bg-purple-600 hover:bg-purple-700 border-purple-700/45',
  2: 'timetable-slot-tone-2 bg-yellow-400 hover:bg-yellow-500 border-yellow-500/55',
};

export const CLASS_TONE_DIMMED_SCREEN_CLASS: Record<SlotClassTone, string> = {
  0: 'timetable-slot-tone-0 bg-gray-400/40 hover:bg-gray-500/65 border-gray-400/40',
  1: 'timetable-slot-tone-1 bg-purple-600/35 hover:bg-purple-700/60 border-purple-400/40',
  2: 'timetable-slot-tone-2 bg-yellow-400/40 hover:bg-yellow-500/65 border-yellow-400/45',
};

function getCanonicalSlotClassKey(
  room: RoomDaySchedule,
  slotIndex: number
): string | null {
  if (!room.occupiedSlots[slotIndex]) return null;
  const details = room.slotDetails[slotIndex] ?? [];
  if (details.length === 0) {
    return 'occupied:default';
  }
  const parts = Array.from(
    new Set(
      details.map(
        (d) =>
          `${d.blockStartLabel}|${d.blockEndLabel}|${d.subject}|${d.group}|${d.teacher}|${d.lessonType}`
      )
    )
  ).sort();
  return parts.join('||');
}

export function computeRoomSlotVisuals(room: RoomDaySchedule): SlotVisualMeta[] {
  const keys = TIME_SLOTS.map((slot) =>
    getCanonicalSlotClassKey(room, slot.index)
  );
  const visuals: SlotVisualMeta[] = [];

  let classCounter = -1;
  let prevKey: string | null = null;
  let prevOccupied = false;

  for (let i = 0; i < TIME_SLOTS.length; i++) {
    const key = keys[i];
    if (key === null) {
      visuals.push({
        occupied: false,
        toneIndex: 0,
        classKey: null,
        isClassStart: false,
        isClassEnd: false,
        hasLeftClassBoundary: false,
      });
      prevKey = null;
      prevOccupied = false;
      continue;
    }

    const isNewClass = key !== prevKey;
    if (isNewClass) {
      classCounter += 1;
    }

    const nextKey = i < TIME_SLOTS.length - 1 ? keys[i + 1] : null;
    const isClassEnd = nextKey !== key;

    visuals.push({
      occupied: true,
      toneIndex: (classCounter % 3) as SlotClassTone,
      classKey: key,
      isClassStart: isNewClass,
      isClassEnd,
      hasLeftClassBoundary: isNewClass && prevOccupied,
    });

    prevKey = key;
    prevOccupied = true;
  }

  return visuals;
}
