import {
  TIME_SLOTS,
  type BuildingId,
  type PeriodDetail,
  type TimetableResponse,
} from '../shared/rooms';
import { normalizeSearchText } from './dateUtils';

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

export interface TodayBookingsBaseline {
  date: string;
  syncedRoomCodes: string[];
  bookingKeys: string[];
  updatedAt: string;
}

export interface BookingAlertPrefs {
  enabled: boolean;
  soundEnabled: boolean;
  soundPreset: BookingSoundPreset;
  soundVolume: number;
  desktopEnabled: boolean;
}

const BASELINE_STORAGE_KEY = 'ingenieria306_today_bookings_baseline_v1';
const INBOX_STORAGE_KEY = 'ingenieria306_booking_inbox_v2';
const LEGACY_ALERTS_STORAGE_KEY = 'ingenieria306_today_booking_alerts_v1';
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
  const teacher = normalizeSearchText(detail.teacher || '');
  const lessonType = normalizeSearchText(detail.lessonType || '');
  return `${dateIso}|${roomCode}|${start}|${end}|${subject}|${group}|${teacher}|${lessonType}`;
}

interface ExtractedRoomSnapshot {
  roomCode: string;
  bookings: Map<
    string,
    Omit<DetectedBookingAlert, 'detectedAt' | 'read' | 'resolved' | 'resolvedAt'>
  >;
}

function extractCleanRoomSnapshots(
  data: TimetableResponse
): ExtractedRoomSnapshot[] | null {
  if (data.staleFallback || data.syncedRooms === 0) {
    return null;
  }

  // If the backend didn't send per-room failure codes while reporting failures,
  // avoid diffing to guarantee zero false-positive alerts.
  if (data.failedRooms > 0 && !Array.isArray(data.failedRoomCodes)) {
    return null;
  }

  const failedSet = new Set(data.failedRoomCodes ?? []);
  const results: ExtractedRoomSnapshot[] = [];

  for (const building of data.buildings) {
    for (const room of building.rooms) {
      if (failedSet.has(room.code)) continue;

      const bookings = new Map<
        string,
        Omit<
          DetectedBookingAlert,
          'detectedAt' | 'read' | 'resolved' | 'resolvedAt'
        >
      >();

      for (const slot of TIME_SLOTS) {
        const details = room.slotDetails[slot.index];
        if (!details || details.length === 0) continue;

        for (const detail of details) {
          const key = buildCanonicalBookingKey(data.date, room.code, detail);
          const existing = bookings.get(key);
          if (existing) {
            if (!existing.slotIndices.includes(slot.index)) {
              existing.slotIndices.push(slot.index);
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
              subject: detail.subject || 'Reserva / Actividad',
              group: detail.group || '',
              teacher: detail.teacher || '',
              reservedBy: detail.reservedBy || '',
              lessonType: detail.lessonType || '',
              slotIndices: [slot.index],
            });
          }
        }
      }

      results.push({ roomCode: room.code, bookings });
    }
  }

  return results;
}

/**
 * Compares a freshly synced timetable for `todayIso` against the previous baseline.
 * - On the first snapshot of the day, builds the baseline silently with zero false alerts.
 * - On subsequent snapshots, reports any booking that newly appeared in a previously synced room.
 * - Accumulates known booking keys across the day so transient hiccups never re-alert.
 */
export function diffNewTodayBookings(
  data: TimetableResponse,
  prevBaseline: TodayBookingsBaseline | null
): {
  nextBaseline: TodayBookingsBaseline | null;
  newAlerts: DetectedBookingAlert[];
} {
  const snapshots = extractCleanRoomSnapshots(data);
  if (!snapshots) {
    return { nextBaseline: prevBaseline, newAlerts: [] };
  }

  const nowIso = new Date().toISOString();

  // First snapshot for this day -> establish baseline without firing alerts
  if (!prevBaseline || prevBaseline.date !== data.date) {
    const syncedRoomCodes: string[] = [];
    const bookingKeys: string[] = [];

    for (const snap of snapshots) {
      syncedRoomCodes.push(snap.roomCode);
      for (const key of snap.bookings.keys()) {
        bookingKeys.push(key);
      }
    }

    return {
      nextBaseline: {
        date: data.date,
        syncedRoomCodes,
        bookingKeys,
        updatedAt: nowIso,
      },
      newAlerts: [],
    };
  }

  const knownRooms = new Set(prevBaseline.syncedRoomCodes);
  const knownKeys = new Set(prevBaseline.bookingKeys);
  const newAlerts: DetectedBookingAlert[] = [];

  for (const snap of snapshots) {
    const wasRoomBaselined = knownRooms.has(snap.roomCode);
    knownRooms.add(snap.roomCode);

    for (const [key, item] of snap.bookings.entries()) {
      // Check both new date-prefixed key and legacy unprefixed key for seamless upgrade
      const legacyKey = key.startsWith(`${data.date}|`)
        ? key.slice(data.date.length + 1)
        : key;
      if (!knownKeys.has(key) && !knownKeys.has(legacyKey)) {
        knownKeys.add(key);
        if (wasRoomBaselined) {
          newAlerts.push({
            ...item,
            slotIndices: [...item.slotIndices].sort((a, b) => a - b),
            detectedAt: nowIso,
            read: false,
            resolved: false,
            resolvedAt: null,
          });
        }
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
      syncedRoomCodes: Array.from(knownRooms),
      bookingKeys: Array.from(knownKeys),
      updatedAt: nowIso,
    },
    newAlerts,
  };
}

export function loadTodayBaseline(todayIso: string): TodayBookingsBaseline | null {
  try {
    const raw = window.localStorage.getItem(BASELINE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TodayBookingsBaseline>;
    if (
      parsed &&
      parsed.date === todayIso &&
      Array.isArray(parsed.syncedRoomCodes) &&
      Array.isArray(parsed.bookingKeys)
    ) {
      return {
        date: parsed.date,
        syncedRoomCodes: parsed.syncedRoomCodes.filter(
          (v): v is string => typeof v === 'string'
        ),
        bookingKeys: parsed.bookingKeys.filter(
          (v): v is string => typeof v === 'string'
        ),
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export function saveTodayBaseline(baseline: TodayBookingsBaseline): void {
  try {
    window.localStorage.setItem(BASELINE_STORAGE_KEY, JSON.stringify(baseline));
  } catch {
    // Ignore quota/private mode errors
  }
}

function normalizeInboxAlert(raw: Partial<DetectedBookingAlert>): DetectedBookingAlert | null {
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

export function loadInboxAlerts(): DetectedBookingAlert[] {
  try {
    const raw = window.localStorage.getItem(INBOX_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => normalizeInboxAlert(item as Partial<DetectedBookingAlert>))
          .filter((item): item is DetectedBookingAlert => item !== null);
      }
    }

    // One-time migration from legacy v1 day-scoped alerts
    const legacyRaw = window.localStorage.getItem(LEGACY_ALERTS_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as {
        alerts?: Partial<DetectedBookingAlert>[];
      };
      if (legacy && Array.isArray(legacy.alerts)) {
        return legacy.alerts
          .map((item) => normalizeInboxAlert(item))
          .filter((item): item is DetectedBookingAlert => item !== null);
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return [];
}

export function saveInboxAlerts(alerts: DetectedBookingAlert[]): void {
  try {
    window.localStorage.setItem(
      INBOX_STORAGE_KEY,
      JSON.stringify(alerts.slice(0, 120))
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
        // Classic warm reception ding-dong (E5 -> C5) with soft harmonic
        scheduleNote(659.25, 0, 0.32, 'triangle', 0.95);
        scheduleNote(1318.5, 0, 0.16, 'sine', 0.25);
        scheduleNote(523.25, 0.22, 0.45, 'triangle', 1.0);
        scheduleNote(1046.5, 0.22, 0.22, 'sine', 0.2);
        break;
      case 'doble':
        // Crisp two-pulse notification (G5 -> G5 -> B5)
        scheduleNote(783.99, 0, 0.12, 'sine', 0.9);
        scheduleNote(783.99, 0.16, 0.12, 'sine', 0.9);
        scheduleNote(987.77, 0.32, 0.26, 'sine', 1.0);
        break;
      case 'digital':
        // Clean rising triad (C5 -> E5 -> G5)
        scheduleNote(523.25, 0, 0.16, 'triangle', 0.85);
        scheduleNote(659.25, 0.11, 0.18, 'triangle', 0.92);
        scheduleNote(783.99, 0.22, 0.32, 'sine', 1.0);
        break;
      case 'campana':
      default:
        // Warm ascending bell (D5 -> A5) with subtle overtone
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
