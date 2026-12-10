export type BuildingId = 'A' | 'B' | 'C' | 'G' | 'ESPECIALES';

export interface BuildingDefinition {
  id: BuildingId;
  name: string;
  shortName: string;
  subtitle: string;
  isSpecial?: boolean;
  rooms: readonly string[];
}

export const SCHOOL_INFO = {
  centerCode: '306',
  departmentId: 238,
  name: 'Escuela de Ingeniería de Bilbao',
  university: 'UPV/EHU',
  webUntisBaseUrl: 'https://ehu.webuntis.com/WebUntis/',
} as const;

export const BUILDING_GROUPS: readonly BuildingDefinition[] = [
  {
    id: 'A',
    name: 'Edificio A',
    shortName: 'Edif. A',
    subtitle: 'Plantas S1, P0, P1 y P2',
    rooms: [
      'P0A1I_345',
      'P0A3A_345',
      'P0A6A_345',
      'P0A8A_345',
      'P0A9A_345',
      'P1A5I_345',
      'P1A7S_345',
      'P1A9A_345',
      'P2A10A_345',
      'P2A2A_345',
      'P2A4A_345',
      'P2A7A_345',
      'P2A9A_345',
      'S1A6A_345',
      'S1A7A_345',
      'S1A8A_345',
    ],
  },
  {
    id: 'B',
    name: 'Edificio B',
    shortName: 'Edif. B',
    subtitle: 'Plantas P0, P2, P3 y P4',
    rooms: [
      'P0B10I_345',
      'P0B11I_345',
      'P0B12I_345',
      'P0B16I_345',
      'P0B17I_345',
      'P0B18I_345',
      'P0B19I_345',
      'P0B2A_345',
      'P0B9I_345',
      'P2B10L_345',
      'P2B1A_345',
      'P2B2S_345',
      'P2B4A_345',
      'P2B5S_345',
      'P3B1A_345',
      'P4B4A_345',
    ],
  },
  {
    id: 'C',
    name: 'Edificio C',
    shortName: 'Edif. C',
    subtitle: 'Planta P3',
    rooms: [
      'P3C3A_345',
      'P3C4A_345',
      'P3C5A_345',
      'P3C6A_345',
      'P3C7A_345',
      'P3C8A_345',
    ],
  },
  {
    id: 'G',
    name: 'Edificio G',
    shortName: 'Edif. G',
    subtitle: 'Plantas P0, P1, P2 y P3',
    rooms: [
      'P0G3S_345',
      'P0G8S_345',
      'P1G1A_345',
      'P1G2A_345',
      'P1G3A_345',
      'P1G4A_345',
      'P1G5S_345',
      'P1G6A_345',
      'P1G7S_345',
      'P2G10S_345',
      'P2G1A_345',
      'P2G2A_345',
      'P2G3A_345',
      'P2G4A_345',
      'P2G5A_345',
      'P2G6A_345',
      'P2G7S_345',
      'P3G1A_345',
      'P3G2A_345',
      'P3G3A_345',
    ],
  },
  {
    id: 'ESPECIALES',
    name: 'Reservas Especiales',
    shortName: 'Especiales',
    subtitle: 'Salas de grados, juntas, conferencias y aulas magnas',
    isSpecial: true,
    rooms: [
      'P0E1 S.CONFER Edif I',
      'P0I1 A.MAGNA Edif II',
      'P0M2 A.MAGNA Edif II',
      'P0P1 S.ACTOS Edif.P',
      'P1A1 A.GRADOS Edif I',
      'P1I15 JUNTAS Edif II',
      'P1I1 S.GRADOS II-I',
      'P1M1 JUNTAS Edif II',
      'P1P18 S.GRADOS Ed.P',
      'P1P1 S. JUNTAS Ed.P',
      'P6M7',
      'P6P1 Puente alto',
    ],
  },
] as const;

export const ALL_TARGET_ROOMS: readonly string[] = BUILDING_GROUPS.flatMap(
  (b) => b.rooms
);

export interface TimeSlotDef {
  index: number;
  startMinutes: number;
  endMinutes: number;
  hhmm: number;
  endHhmm: number;
  hourStr: string;
  minStr: string;
  label: string;
  endLabel: string;
}

export const TIME_SLOTS: readonly TimeSlotDef[] = Array.from(
  { length: 26 },
  (_, index) => {
    const startMinutes = 8 * 60 + index * 30;
    const endMinutes = startMinutes + 30;
    const startH = Math.floor(startMinutes / 60);
    const startM = startMinutes % 60;
    const endH = Math.floor(endMinutes / 60);
    const endM = endMinutes % 60;
    const hourStr = String(startH).padStart(2, '0');
    const minStr = String(startM).padStart(2, '0');
    const endHourStr = String(endH).padStart(2, '0');
    const endMinStr = String(endM).padStart(2, '0');
    return {
      index,
      startMinutes,
      endMinutes,
      hhmm: startH * 100 + startM,
      endHhmm: endH * 100 + endM,
      hourStr,
      minStr,
      label: `${hourStr}:${minStr}`,
      endLabel: `${endHourStr}:${endMinStr}`,
    };
  }
);

export interface TeacherInfo {
  id: number;
  code: string;
  fullName: string;
}

export interface PeriodDetail {
  id: number;
  startTime: number;
  endTime: number;
  startLabel: string;
  endLabel: string;
  blockStartLabel: string;
  blockEndLabel: string;
  subject: string;
  group: string;
  teacher: string;
  teachers: TeacherInfo[];
  reservedBy: string;
  lessonType: string;
  cellState: string;
}

export interface RoomDaySchedule {
  code: string;
  longName: string;
  roomId: number | null;
  capacity: number;
  occupiedSlots: boolean[];
  slotDetails: Record<number, PeriodDetail[]>;
  occupiedSlotCount: number;
}

export interface BuildingSchedule {
  id: BuildingId;
  name: string;
  shortName: string;
  subtitle: string;
  isSpecial?: boolean;
  rooms: RoomDaySchedule[];
  totalSlots: number;
  occupiedSlots: number;
}

export interface DaySummary {
  date: string;
  occupiedSlots: number;
  activeRooms: number;
}

export interface TimetableResponse {
  date: string;
  weekMonday: string;
  fetchedAt: string;
  lastImportTimestamp: number | null;
  cached: boolean;
  staleFallback?: boolean;
  syncedRooms: number;
  totalRooms: number;
  failedRooms: number;
  failedRoomCodes?: string[];
  school: typeof SCHOOL_INFO;
  buildings: BuildingSchedule[];
  weekSummary: DaySummary[];
}

export interface TeacherDaySession {
  id: number;
  startTime: number;
  endTime: number;
  startLabel: string;
  endLabel: string;
  subject: string;
  group: string;
  rooms: string[];
  lessonType: string;
}

export interface TeacherScheduleResponse {
  date: string;
  teacher: TeacherInfo;
  sessions: TeacherDaySession[];
}
