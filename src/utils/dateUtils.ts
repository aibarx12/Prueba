export const SPANISH_MONTHS = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const;

export const SPANISH_WEEKDAYS_SHORT = [
  'Lu',
  'Ma',
  'Mi',
  'Ju',
  'Vi',
  'Sá',
  'Do',
] as const;

export const SPANISH_WEEKDAYS_FULL = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;

export function getTodayMadridIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function getMadridNowMinutes(): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hour * 60 + minute;
}

export function parseIsoParts(iso: string): { year: number; month: number; day: number } {
  const [year, month, day] = iso.split('-').map(Number);
  return { year, month, day };
}

export function toIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function addDays(iso: string, delta: number): string {
  const { year, month, day } = parseIsoParts(iso);
  const dt = new Date(Date.UTC(year, month - 1, day + delta));
  return dt.toISOString().slice(0, 10);
}

export function getMondayOfIso(iso: string): string {
  const { year, month, day } = parseIsoParts(iso);
  const dt = new Date(Date.UTC(year, month - 1, day));
  const dow = dt.getUTCDay();
  const offset = dow === 0 ? -6 : 1 - dow;
  dt.setUTCDate(dt.getUTCDate() + offset);
  return dt.toISOString().slice(0, 10);
}

export function getNextMondayIso(fromIso: string): string {
  const { year, month, day } = parseIsoParts(fromIso);
  const dt = new Date(Date.UTC(year, month - 1, day));
  const dow = dt.getUTCDay();
  const daysUntilMonday = dow === 0 ? 1 : 8 - dow;
  dt.setUTCDate(dt.getUTCDate() + daysUntilMonday);
  return dt.toISOString().slice(0, 10);
}

/** Format matching WebUntis header: "Lu, 23.11.2026" */
export function formatWebUntisHeaderDate(iso: string): string {
  const { year, month, day } = parseIsoParts(iso);
  const dt = new Date(Date.UTC(year, month - 1, day));
  const jsDay = dt.getUTCDay(); // 0=Sun..6=Sat
  const monIndex = jsDay === 0 ? 6 : jsDay - 1;
  const shortDay = SPANISH_WEEKDAYS_SHORT[monIndex];
  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  return `${shortDay}, ${dd}.${mm}.${year}`;
}

/** Long readable Spanish date: "Lunes, 23 de noviembre de 2026" */
export function formatSpanishFullDate(iso: string): string {
  const { year, month, day } = parseIsoParts(iso);
  const dt = new Date(Date.UTC(year, month - 1, day));
  const weekday = SPANISH_WEEKDAYS_FULL[dt.getUTCDay()];
  const monthName = SPANISH_MONTHS[month - 1].toLowerCase();
  return `${weekday}, ${day} de ${monthName} de ${year}`;
}

export function formatShortWeekDay(iso: string): { shortDay: string; dayNum: number; isWeekend: boolean } {
  const { year, month, day } = parseIsoParts(iso);
  const dt = new Date(Date.UTC(year, month - 1, day));
  const jsDay = dt.getUTCDay();
  const monIndex = jsDay === 0 ? 6 : jsDay - 1;
  return {
    shortDay: SPANISH_WEEKDAYS_SHORT[monIndex],
    dayNum: day,
    isWeekend: jsDay === 0 || jsDay === 6,
  };
}

export interface CalendarCell {
  iso: string;
  day: number;
  inCurrentMonth: boolean;
  isWeekend: boolean;
}

/** Builds a 42-day (6-week) Monday-first Spanish calendar grid */
export function buildMonthGrid(year: number, month: number): CalendarCell[] {
  const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
  const firstDow = firstOfMonth.getUTCDay();
  const leadingDays = firstDow === 0 ? 6 : firstDow - 1;

  const startDate = new Date(Date.UTC(year, month - 1, 1 - leadingDays));
  const cells: CalendarCell[] = [];

  for (let i = 0; i < 42; i++) {
    const dt = new Date(startDate.getTime() + i * 86_400_000);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    const dow = dt.getUTCDay();
    cells.push({
      iso: toIsoDate(y, m, d),
      day: d,
      inCurrentMonth: y === year && m === month,
      isWeekend: dow === 0 || dow === 6,
    });
  }

  return cells;
}

export function formatSyncTime(isoTimestamp: string | null): string {
  if (!isoTimestamp) return '—';
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return '—';
  return new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(dt);
}

export function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}
