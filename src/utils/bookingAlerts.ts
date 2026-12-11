import {
  TIME_SLOTS,
  type BuildingId,
  type PeriodDetail,
  type TimetableResponse,
} from '../shared/rooms';
import { getMadridNowMinutes, getTodayMadridIso, normalizeSearchText } from './dateUtils';

export type BookingSoundPreset = 'campana' | 'timbre' | 'doble' | 'digital';

export interface SoundPresetOption {
  id: BookingSoundPreset;
  label: string;
  description: string;
}

export const SOUND_PRESET_OPTIONS: readonly SoundPresetOption[] = [
  {
    id: 'campana',
    label: 'Campana suave',
    description: 'Dos notas cálidas ascendentes',
  },
  {
    id: 'timbre',
    label: 'Timbre clásico',
    description: 'Timbre de recepción de dos tonos',
  },
  {
    id: 'doble',
    label: 'Aviso doble',
    description: 'Pulso rápido y claro de atención',
  },
  {
    id: 'digital',
    label: 'Tono digital',
    description: 'Acorde breve de tres notas',
  },
] as const;

export interface DetectedBookingAlert {
  id: string;
  date: string;
  detectedAt: string;
  buildingId: BuildingId;
  buildingName: string;
  roomCode: string;
  roomLongName: string;
  startLabel: string;
  endLabel: string;
  startMinutes: number;
  subject: string;
  group: string;
  teacher: string;
  reservedBy: string;
  lessonType: string;
  slotIndices: number[];
  read: boolean;
  resolved: boolean;
  resolvedAt?: string | null;
}

/**
 * In-memory live session baseline for today's schedule.
 * Tracks synced rooms, already-occupied slots, already-seen WebUntis period IDs,
 * and canonical booking keys so pre-existing reservations (booked on earlier days
 * or before opening the app) NEVER trigger alerts.
 */
export interface TodayBookingsBaseline {
  date: string;
  fetchedAt: string;
  syncedRoomCodes: string[];
  occupiedSlotsByRoom: Record<string, number[]>;
  periodIdsByRoom: Record<string, number[]>;
  bookingKeys: string[];
}

export interface BookingAlertPrefs {
  enabled: boolean;
  soundEnabled: boolean;
  soundPreset: BookingSoundPreset;
  soundVolume: number;
  desktopEnabled: boolean;
}

const INBOX_STORAGE_KEY = 'ingenieria306_booking_inbox_v3';
const LEGACY_KEYS_TO_CLEAN = [
  'ingenieria306_today_bookings_baseline_v1',
  'ingenieria306_today_booking_alerts_v1',
  'ingenieria306_booking_inbox_v2',
] as const;
const PREFS_STORAGE_KEY = 'ingenieria306_booking_alert_prefs_v1';

export const DEFAULT_BOOKING_ALERT_PREFS: BookingAlertPrefs = {
  enabled: true,
  soundEnabled: true,
  soundPreset: 'campana',
  soundVolume: 0.75,
  desktopEnabled: false,
};

function labelToMinutes(label: string): number {
  const [hStr, mStr] = label.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function formatEntryDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  const datePart = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(dt);
  const timePart = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(dt);
  return `${datePart} · ${timePart}`;
}

export function formatIsoShortDate(dateIso: string): string {
  const [y, m, d] = dateIso.split('-');
  if (!y || !m || !d) return dateIso;
  return `${d}/${m}/${y}`;
}

export function buildCanonicalBookingKey(
  dateIso: string,
  roomCode: string,
  detail: PeriodDetail
): string {
  const start = (detail.blockStartLabel || detail.startLabel || '').trim();
  const end = (detail.blockEndLabel || detail.endLabel || '').trim();
  const subject = normalizeSearchText(detail.subject || '');
  const group = normalizeSearchText(detail.group || '');
  return `${dateIso}|${roomCode}|${start}|${end}|${subject}|${group}`;
}

interface ExtractedBookingCandidate
  extends Omit<DetectedBookingAlert, 'detectedAt' | 'read' | 'resolved' | 'resolvedAt'> {
  endMinutes: number;
  periodIds: number[];
}

interface ExtractedRoomSnapshot {
  roomCode: string;
  occupiedSlots: number[];
  periodIds: number[];
  bookings: Map<string, ExtractedBookingCandidate>;
}

function extractHealthyTodayRoomSnapshots(
  data: TimetableResponse
): ExtractedRoomSnapshot[] | null {
  // Only inspect 100% healthy, live, non-fallback snapshots of TODAY (Europe/Madrid)
  if (
    data.staleFallback ||
    data.syncedRooms === 0 ||
    data.failedRooms > 0 ||
    data.syncedRooms < data.totalRooms
  ) {
    return null;
  }

  const realToday = getTodayMadridIso();
  if (data.date !== realToday) {
    return null;
  }

  const failedSet = new Set(data.failedRoomCodes ?? []);
  const results: ExtractedRoomSnapshot[] = [];

  for (const building of data.buildings) {
    for (const room of building.rooms) {
      if (failedSet.has(room.code)) continue;

      const occupiedSlots: number[] = [];
      const periodIdSet = new Set<number>();
      const bookings = new Map<string, ExtractedBookingCandidate>();

      for (const slot of TIME_SLOTS) {
        if (room.occupiedSlots[slot.index]) {
          occupiedSlots.push(slot.index);
        }
        const details = room.slotDetails[slot.index];
        if (!details || details.length === 0) continue;

        for (const detail of details) {
          if (typeof detail.id === 'number') {
            periodIdSet.add(detail.id);
          }

          const key = buildCanonicalBookingKey(data.date, room.code, detail);
          const existing = bookings.get(key);
          if (existing) {
            if (!existing.slotIndices.includes(slot.index)) {
              existing.slotIndices.push(slot.index);
            }
            if (
              typeof detail.id === 'number' &&
              !existing.periodIds.includes(detail.id)
            ) {
              existing.periodIds.push(detail.id);
            }
          } else {
            const startLabel =
              detail.blockStartLabel || detail.startLabel || slot.label;
            const endLabel =
              detail.blockEndLabel || detail.endLabel || slot.endLabel;
            bookings.set(key, {
              id: key,
              date: data.date,
              buildingId: building.id,
              buildingName: building.name,
              roomCode: room.code,
              roomLongName: room.longName || room.code,
              startLabel,
              endLabel,
              startMinutes: labelToMinutes(startLabel),
              endMinutes: labelToMinutes(endLabel),
              subject: detail.subject || 'Reserva / Actividad',
              group: detail.group || '',
              teacher: detail.teacher || '',
              reservedBy: detail.reservedBy || '',
              lessonType: detail.lessonType || '',
              slotIndices: [slot.index],
              periodIds: typeof detail.id === 'number' ? [detail.id] : [],
            });
          }
        }
      }

      results.push({
        roomCode: room.code,
        occupiedSlots,
        periodIds: Array.from(periodIdSet),
        bookings,
      });
    }
  }

  return results;
}

/**
 * Strictly detects ONLY brand-new reservations added LIVE on the current day (`todayIso`):
 * 1. First complete live sync of the session establishes the baseline silently (0 alerts).
 *    Everything already in WebUntis (booked on previous days or earlier) is recorded as baseline.
 * 2. Subsequent fresh live syncs (`fetchedAt` changed) only alert when:
 *    - `data.date` is strictly today (Europe/Madrid)
 *    - 100% of rooms synced cleanly (0 failed rooms, not staleFallback)
 *    - The reservation occupies at least one slot that was previously FREE in that room
 *    - None of its WebUntis period IDs were already present in that room
 *    - The reservation has not already ended in the past (`endMinutes > nowMinutes`)
 */
export function diffNewTodayBookings(
  data: TimetableResponse,
  prevBaseline: TodayBookingsBaseline | null
): {
  nextBaseline: TodayBookingsBaseline | null;
  newAlerts: DetectedBookingAlert[];
} {
  const snapshots = extractHealthyTodayRoomSnapshots(data);
  if (!snapshots) {
    return { nextBaseline: prevBaseline, newAlerts: [] };
  }

  // First clean live snapshot for today in this session -> build silent baseline (0 alerts)
  if (!prevBaseline || prevBaseline.date !== data.date) {
    const syncedRoomCodes: string[] = [];
    const occupiedSlotsByRoom: Record<string, number[]> = {};
    const periodIdsByRoom: Record<string, number[]> = {};
    const bookingKeys: string[] = [];

    for (const snap of snapshots) {
      syncedRoomCodes.push(snap.roomCode);
      occupiedSlotsByRoom[snap.roomCode] = snap.occupiedSlots;
      periodIdsByRoom[snap.roomCode] = snap.periodIds;
      for (const key of snap.bookings.keys()) {
        bookingKeys.push(key);
      }
    }

    return {
      nextBaseline: {
        date: data.date,
        fetchedAt: data.fetchedAt,
        syncedRoomCodes,
        occupiedSlotsByRoom,
        periodIdsByRoom,
        bookingKeys,
      },
      newAlerts: [],
    };
  }

  // Same cached snapshot as before -> nothing changed
  if (prevBaseline.fetchedAt === data.fetchedAt) {
    return { nextBaseline: prevBaseline, newAlerts: [] };
  }

  const nowIso = new Date().toISOString();
  const nowMinutes = getMadridNowMinutes();

  const knownRooms = new Set(prevBaseline.syncedRoomCodes);
  const knownKeys = new Set(prevBaseline.bookingKeys);
  const nextOccupiedSlotsByRoom: Record<string, number[]> = {
    ...prevBaseline.occupiedSlotsByRoom,
  };
  const nextPeriodIdsByRoom: Record<string, number[]> = {
    ...prevBaseline.periodIdsByRoom,
  };
  const newAlerts: DetectedBookingAlert[] = [];

  for (const snap of snapshots) {
    const wasRoomBaselined = knownRooms.has(snap.roomCode);
    knownRooms.add(snap.roomCode);

    const prevRoomSlots = new Set(prevBaseline.occupiedSlotsByRoom[snap.roomCode] ?? []);
    const prevRoomPeriodIds = new Set(prevBaseline.periodIdsByRoom[snap.roomCode] ?? []);

    // Merge into cumulative sets so transient removals never re-alert
    const mergedSlots = new Set(prevRoomSlots);
    for (const s of snap.occupiedSlots) mergedSlots.add(s);
    nextOccupiedSlotsByRoom[snap.roomCode] = Array.from(mergedSlots);

    const mergedPeriodIds = new Set(prevRoomPeriodIds);
    for (const pid of snap.periodIds) mergedPeriodIds.add(pid);
    nextPeriodIdsByRoom[snap.roomCode] = Array.from(mergedPeriodIds);

    for (const [key, item] of snap.bookings.entries()) {
      const alreadySeenKey = knownKeys.has(key);
      knownKeys.add(key);

      if (!wasRoomBaselined || alreadySeenKey) {
        continue;
      }

      // Verify at least one slot of this reservation was previously FREE
      const hasNewlyOccupiedSlot = item.slotIndices.some(
        (slotIdx) => !prevRoomSlots.has(slotIdx)
      );

      // Verify none of its WebUntis period IDs were already known on this room
      const hasAlreadyKnownPeriodId = item.periodIds.some((pid) =>
        prevRoomPeriodIds.has(pid)
      );

      // Ignore past reservations that already ended before the current moment
      const isActiveOrUpcomingToday = item.endMinutes > nowMinutes;

      if (
        hasNewlyOccupiedSlot &&
        !hasAlreadyKnownPeriodId &&
        isActiveOrUpcomingToday
      ) {
        const { endMinutes: _endMinutes, periodIds: _periodIds, ...alertBase } = item;
        newAlerts.push({
          ...alertBase,
          slotIndices: [...item.slotIndices].sort((a, b) => a - b),
          detectedAt: nowIso,
          read: false,
          resolved: false,
          resolvedAt: null,
        });
      }
    }
  }

  newAlerts.sort(
    (a, b) =>
      a.startMinutes - b.startMinutes || a.roomCode.localeCompare(b.roomCode, 'es')
  );

  return {
    nextBaseline: {
      date: data.date,
      fetchedAt: data.fetchedAt,
      syncedRoomCodes: Array.from(knownRooms),
      occupiedSlotsByRoom: nextOccupiedSlotsByRoom,
      periodIdsByRoom: nextPeriodIdsByRoom,
      bookingKeys: Array.from(knownKeys),
    },
    newAlerts,
  };
}

function normalizeInboxAlert(
  raw: Partial<DetectedBookingAlert>
): DetectedBookingAlert | null {
  if (!raw || typeof raw.id !== 'string' || typeof raw.roomCode !== 'string') {
    return null;
  }
  return {
    id: raw.id,
    date: typeof raw.date === 'string' ? raw.date : '',
    detectedAt:
      typeof raw.detectedAt === 'string'
        ? raw.detectedAt
        : new Date().toISOString(),
    buildingId: raw.buildingId ?? 'A',
    buildingName: typeof raw.buildingName === 'string' ? raw.buildingName : '',
    roomCode: raw.roomCode,
    roomLongName:
      typeof raw.roomLongName === 'string' ? raw.roomLongName : raw.roomCode,
    startLabel: typeof raw.startLabel === 'string' ? raw.startLabel : '',
    endLabel: typeof raw.endLabel === 'string' ? raw.endLabel : '',
    startMinutes: typeof raw.startMinutes === 'number' ? raw.startMinutes : 0,
    subject:
      typeof raw.subject === 'string' ? raw.subject : 'Reserva / Actividad',
    group: typeof raw.group === 'string' ? raw.group : '',
    teacher: typeof raw.teacher === 'string' ? raw.teacher : '',
    reservedBy: typeof raw.reservedBy === 'string' ? raw.reservedBy : '',
    lessonType: typeof raw.lessonType === 'string' ? raw.lessonType : '',
    slotIndices: Array.isArray(raw.slotIndices) ? raw.slotIndices : [],
    read: Boolean(raw.read),
    resolved: Boolean(raw.resolved),
    resolvedAt: typeof raw.resolvedAt === 'string' ? raw.resolvedAt : null,
  };
}

/**
 * Loads ONLY today's live-detected inbox entries and cleans up legacy keys
 * so reservations from previous days never appear in the inbox.
 */
export function loadTodayInboxAlerts(todayIso: string): DetectedBookingAlert[] {
  try {
    for (const legacyKey of LEGACY_KEYS_TO_CLEAN) {
      window.localStorage.removeItem(legacyKey);
    }
    const raw = window.localStorage.getItem(INBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as {
      date?: string;
      alerts?: Partial<DetectedBookingAlert>[];
    };
    if (!parsed || parsed.date !== todayIso || !Array.isArray(parsed.alerts)) {
      window.localStorage.removeItem(INBOX_STORAGE_KEY);
      return [];
    }
    return parsed.alerts
      .map((item) => normalizeInboxAlert(item))
      .filter(
        (item): item is DetectedBookingAlert =>
          item !== null && item.date === todayIso
      );
  } catch {
    return [];
  }
}

export function saveTodayInboxAlerts(
  todayIso: string,
  alerts: DetectedBookingAlert[]
): void {
  try {
    const todayOnly = alerts
      .filter((a) => a.date === todayIso)
      .slice(0, 120);
    window.localStorage.setItem(
      INBOX_STORAGE_KEY,
      JSON.stringify({ date: todayIso, alerts: todayOnly })
    );
  } catch {
    // Ignore storage write errors
  }
}

const VALID_SOUND_PRESETS = new Set<BookingSoundPreset>([
  'campana',
  'timbre',
  'doble',
  'digital',
]);

export function loadAlertPrefs(): BookingAlertPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_BOOKING_ALERT_PREFS;
    const parsed = JSON.parse(raw) as Partial<BookingAlertPrefs>;
    const preset =
      typeof parsed.soundPreset === 'string' &&
      VALID_SOUND_PRESETS.has(parsed.soundPreset as BookingSoundPreset)
        ? (parsed.soundPreset as BookingSoundPreset)
        : DEFAULT_BOOKING_ALERT_PREFS.soundPreset;
    const vol =
      typeof parsed.soundVolume === 'number' &&
      Number.isFinite(parsed.soundVolume)
        ? Math.min(1, Math.max(0.15, parsed.soundVolume))
        : DEFAULT_BOOKING_ALERT_PREFS.soundVolume;

    return {
      enabled:
        typeof parsed.enabled === 'boolean'
          ? parsed.enabled
          : DEFAULT_BOOKING_ALERT_PREFS.enabled,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_BOOKING_ALERT_PREFS.soundEnabled,
      soundPreset: preset,
      soundVolume: vol,
      desktopEnabled:
        typeof parsed.desktopEnabled === 'boolean'
          ? parsed.desktopEnabled
          : DEFAULT_BOOKING_ALERT_PREFS.desktopEnabled,
    };
  } catch {
    return DEFAULT_BOOKING_ALERT_PREFS;
  }
}

export function saveAlertPrefs(prefs: BookingAlertPrefs): void {
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage write errors
  }
}

// Reusable Web Audio context unlocked on first user gesture so background polling chimes reliably
let sharedAudioContext: AudioContext | null = null;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    sharedAudioContext = new AudioCtx();
  }
  return sharedAudioContext;
}

export function unlockAlertAudio(): void {
  try {
    const ctx = getOrCreateAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // Ignore audio context unlock failures
  }
}

export function playNewBookingChime(
  preset: BookingSoundPreset = 'campana',
  volume = 0.75
): void {
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const clampedVol = Math.min(1, Math.max(0.1, volume));
    const peakGain = 0.22 * clampedVol;
    const now = ctx.currentTime + 0.01;

    const scheduleNote = (
      freq: number,
      startOffset: number,
      duration: number,
      wave: OscillatorType = 'sine',
      gainMultiplier = 1
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(
        Math.max(0.001, peakGain * gainMultiplier),
        now + startOffset + 0.02
      );
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        now + startOffset + duration
      );
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.03);
    };

    switch (preset) {
      case 'timbre':
        scheduleNote(659.25, 0, 0.32, 'triangle', 0.95);
        scheduleNote(1318.5, 0, 0.16, 'sine', 0.25);
        scheduleNote(523.25, 0.22, 0.45, 'triangle', 1.0);
        scheduleNote(1046.5, 0.22, 0.22, 'sine', 0.2);
        break;
      case 'doble':
        scheduleNote(783.99, 0, 0.12, 'sine', 0.9);
        scheduleNote(783.99, 0.16, 0.12, 'sine', 0.9);
        scheduleNote(987.77, 0.32, 0.26, 'sine', 1.0);
        break;
      case 'digital':
        scheduleNote(523.25, 0, 0.16, 'triangle', 0.85);
        scheduleNote(659.25, 0.11, 0.18, 'triangle', 0.92);
        scheduleNote(783.99, 0.22, 0.32, 'sine', 1.0);
        break;
      case 'campana':
      default:
        scheduleNote(587.33, 0, 0.28, 'sine', 0.95);
        scheduleNote(1174.66, 0, 0.15, 'sine', 0.22);
        scheduleNote(880.0, 0.16, 0.38, 'sine', 1.0);
        scheduleNote(1760.0, 0.16, 0.18, 'sine', 0.18);
        break;
    }
  } catch {
    // Autoplay policies or unsupported browsers
  }
}

export function sendBrowserBookingNotification(
  alerts: DetectedBookingAlert[],
  onClickFocus?: (first: DetectedBookingAlert) => void
): void {
  try {
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      Notification.permission !== 'granted' ||
      alerts.length === 0
    ) {
      return;
    }

    const first = alerts[0];
    const title =
      alerts.length === 1
        ? `Nueva reserva hoy · ${first.roomCode}`
        : `${alerts.length} nuevas reservas hoy · Ingeniería 306`;

    const body =
      alerts.length === 1
        ? `${first.startLabel}–${first.endLabel} · ${first.subject}${
            first.teacher ? ` (${first.teacher})` : ''
          }`
        : alerts
            .slice(0, 3)
            .map(
              (a) =>
                `${a.roomCode} (${a.startLabel}–${a.endLabel}): ${a.subject}`
            )
            .join('\n');

    const notification = new Notification(title, {
      body,
      tag: `ingenieria306-booking-${first.date}`,
    });

    notification.onclick = () => {
      window.focus();
      if (onClickFocus) onClickFocus(first);
      notification.close();
    };
  } catch {
    // Ignore notification errors in restricted frames
  }
}
