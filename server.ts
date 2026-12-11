import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALL_TARGET_ROOMS,
  BUILDING_GROUPS,
  SCHOOL_INFO,
  TIME_SLOTS,
  type BuildingSchedule,
  type DaySummary,
  type PeriodDetail,
  type RoomDaySchedule,
  type TeacherDaySession,
  type TeacherInfo,
  type TeacherScheduleResponse,
  type TimetableResponse,
} from './src/shared/rooms.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const WEBUNTIS_ORIGIN = 'https://ehu.webuntis.com';
const PAGECONFIG_TTL_MS = 20 * 60 * 1000;
const WEEK_CACHE_TTL_MS = 5 * 60 * 1000;
const FORCE_COOLDOWN_MS = 2 * 1000;
const MAX_CACHED_WEEKS = 24;
const MAX_CACHED_TEACHERS = 120;
const FETCH_CONCURRENCY = 10;
const UPSTREAM_TIMEOUT_MS = 14_000;
const MIN_HEALTHY_SYNC_RATIO = 0.7;

interface WebUntisRoomMeta {
  id: number;
  name: string;
  longName: string;
  capacity: number;
}

interface PageConfigCache {
  cookie: string;
  departmentId: number;
  formatId: number;
  roomsByName: Map<string, WebUntisRoomMeta>;
  roomsByNormalizedName: Map<string, WebUntisRoomMeta>;
  teachersById: Map<number, TeacherInfo>;
  teachersByCode: Map<string, TeacherInfo>;
  lastImportTimestamp: number | null;
  fetchedAt: number;
}

interface RawWebUntisElement {
  type: number;
  id: number;
  name?: string;
  forename?: string;
  longName?: string;
  displayname?: string;
  alternatename?: string;
}

interface RawWebUntisPeriodElementRef {
  type: number;
  id: number;
  missing?: boolean;
  state?: string;
}

interface RawWebUntisPeriod {
  id: number;
  date: number;
  startTime: number;
  endTime: number;
  lessonCode?: string;
  lessonText?: string;
  periodText?: string;
  user?: string;
  cellState?: string;
  is?: {
    cancelled?: boolean;
    event?: boolean;
    confirmed?: boolean;
  };
  elements?: RawWebUntisPeriodElementRef[];
}

interface ParsedRoomPeriod extends PeriodDetail {
  dateNum: number;
}

interface WeekCacheEntry {
  weekMonday: string;
  fetchedAt: number;
  lastImportTimestamp: number | null;
  syncedRooms: number;
  failedRooms: number;
  failedRoomCodes: string[];
  roomMeta: Map<string, WebUntisRoomMeta>;
  periodsByRoom: Map<string, ParsedRoomPeriod[]>;
}

interface TeacherWeekCacheEntry {
  fetchedAt: number;
  sessionsByDateNum: Map<number, TeacherDaySession[]>;
}

let pageConfigCache: PageConfigCache | null = null;
let pageConfigInFlight: Promise<PageConfigCache> | null = null;
let lastKnownDepartmentId: number = SCHOOL_INFO.departmentId;

const weekCache = new Map<string, WeekCacheEntry>();
const weekInFlight = new Map<string, Promise<WeekCacheEntry>>();

const teacherWeekCache = new Map<string, TeacherWeekCacheEntry>();
const teacherWeekInFlight = new Map<string, Promise<TeacherWeekCacheEntry>>();

function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (y < 2020 || y > 2035 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function getMondayIso(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diff);
  return dt.toISOString().slice(0, 10);
}

function addDaysIso(dateStr: string, offsetDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  return dt.toISOString().slice(0, 10);
}

function isoToDateNum(dateStr: string): number {
  return Number(dateStr.replace(/-/g, ''));
}

function formatHhmm(hhmm: number): string {
  const h = Math.floor(hhmm / 100);
  const m = hhmm % 100;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function toTitleCaseName(raw: string): string {
  const minor = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'i']);
  return raw
    .trim()
    .split(/\s+/)
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (idx > 0 && minor.has(lower)) return lower;
      return lower
        .split('-')
        .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1) : ''))
        .join('-');
    })
    .join(' ');
}

function formatTeacherFullName(el: RawWebUntisElement): string {
  const forename = (el.forename || '').trim();
  const surname = (el.longName || '').trim();
  const code = (el.name || '').trim();

  if (forename && surname && surname !== code) {
    return toTitleCaseName(`${forename} ${surname}`);
  }
  if (surname && surname !== code) {
    return toTitleCaseName(surname);
  }
  if (el.displayname && el.displayname !== code) {
    return toTitleCaseName(el.displayname);
  }
  return code;
}

function normalizeRoomKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toUpperCase();
}

function mergeCookieStrings(baseCookie: string, incomingCookie: string): string {
  const jar = new Map<string, string>();
  for (const source of [baseCookie, incomingCookie]) {
    if (!source) continue;
    for (const part of source.split(';')) {
      const trimmed = part.trim();
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx > 0) {
        const key = trimmed.slice(0, eqIdx).trim();
        const val = trimmed.slice(eqIdx + 1).trim();
        if (key) jar.set(key, val);
      }
    }
  }
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function extractCookies(response: Response): string {
  const headersWithGetSetCookie = response.headers as Headers & {
    getSetCookie?: () => string[];
  };
  if (typeof headersWithGetSetCookie.getSetCookie === 'function') {
    return headersWithGetSetCookie
      .getSetCookie()
      .map((c) => c.split(';')[0].trim())
      .filter(Boolean)
      .join('; ');
  }
  const single = response.headers.get('set-cookie');
  if (!single) return '';
  return single
    .split(',')
    .map((part) => part.split(';')[0].trim())
    .filter((part) => part.includes('='))
    .join('; ');
}

interface RawPageConfigResponse {
  data?: {
    lastImportTimestamp?: number;
    elements?: Array<
      RawWebUntisElement & {
        capacity?: number;
      }
    >;
    formats?: Array<{ id: number; name?: string }>;
    departments?: Array<{ id: number; name?: string; label?: string }>;
    filters?: Array<{
      property?: string;
      selected?: number;
      elements?: Array<{ id: number; name?: string; label?: string }>;
    }>;
  };
}

function resolveRoomMeta(
  code: string,
  roomsByName: Map<string, WebUntisRoomMeta>,
  roomsByNormalizedName: Map<string, WebUntisRoomMeta>
): WebUntisRoomMeta | undefined {
  return roomsByName.get(code) ?? roomsByNormalizedName.get(normalizeRoomKey(code));
}

function countMatchedTargetRooms(
  roomsByName: Map<string, WebUntisRoomMeta>,
  roomsByNormalizedName: Map<string, WebUntisRoomMeta>
): number {
  let matched = 0;
  for (const code of ALL_TARGET_ROOMS) {
    if (resolveRoomMeta(code, roomsByName, roomsByNormalizedName)) {
      matched++;
    }
  }
  return matched;
}

function discoverEngineeringDepartmentId(json: RawPageConfigResponse): number | null {
  const candidates = [
    ...(json.data?.departments ?? []),
    ...(json.data?.filters?.find((f) => f.property === 'departmentId')?.elements ?? []),
  ];
  for (const dept of candidates) {
    if (!dept || typeof dept.id !== 'number') continue;
    const text = `${dept.name ?? ''} ${dept.label ?? ''}`
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    if (
      (text.includes('ingenier') && text.includes('bilbao')) ||
      (text.includes('ingeniaritz') && text.includes('bilbo'))
    ) {
      return dept.id;
    }
  }
  return null;
}

function pickPreferredFormatId(json: RawPageConfigResponse): number {
  const formats = json.data?.formats ?? [];
  const eibRoomsFmt = formats.find(
    (f) => typeof f.id === 'number' && /306_eib_aulas/i.test(f.name ?? '')
  );
  if (eibRoomsFmt) return eibRoomsFmt.id;
  const defaultFmt = formats.find((f) => f.id === 1);
  if (defaultFmt) return defaultFmt.id;
  const firstValid = formats.find((f) => typeof f.id === 'number' && f.id > 0);
  return firstValid?.id ?? 1;
}

async function fetchRawPageConfig(
  elementType: 2 | 4,
  departmentId: number,
  existingCookie = ''
): Promise<{ json: RawPageConfigResponse; cookie: string }> {
  const params = new URLSearchParams({
    type: String(elementType),
    'filter.departmentId': String(departmentId),
  });
  const url = `${WEBUNTIS_ORIGIN}/WebUntis/api/public/timetable/weekly/pageconfig?${params.toString()}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'Ingenieria306-Horarios/1.0',
  };
  if (existingCookie) {
    headers.Cookie = existingCookie;
  }

  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(
      `WebUntis pageconfig (type=${elementType}, dept=${departmentId}) respondió con HTTP ${res.status}`
    );
  }

  const nextCookie = mergeCookieStrings(existingCookie, extractCookies(res));
  const json = (await res.json()) as RawPageConfigResponse;
  return { json, cookie: nextCookie };
}

function populateRoomMaps(
  elements: Array<RawWebUntisElement & { capacity?: number }> | undefined,
  roomsByName: Map<string, WebUntisRoomMeta>,
  roomsByNormalizedName: Map<string, WebUntisRoomMeta>
): void {
  for (const el of elements ?? []) {
    if (el && typeof el.id === 'number' && typeof el.name === 'string') {
      const meta: WebUntisRoomMeta = {
        id: el.id,
        name: el.name,
        longName: el.longName || el.name,
        capacity: typeof el.capacity === 'number' ? el.capacity : 0,
      };
      if (!roomsByName.has(el.name)) {
        roomsByName.set(el.name, meta);
      }
      const normKey = normalizeRoomKey(el.name);
      if (!roomsByNormalizedName.has(normKey)) {
        roomsByNormalizedName.set(normKey, meta);
      }
    }
  }
}

async function getPageConfig(forceRefresh = false): Promise<PageConfigCache> {
  const now = Date.now();
  if (
    !forceRefresh &&
    pageConfigCache &&
    now - pageConfigCache.fetchedAt < PAGECONFIG_TTL_MS &&
    countMatchedTargetRooms(
      pageConfigCache.roomsByName,
      pageConfigCache.roomsByNormalizedName
    ) >= Math.ceil(ALL_TARGET_ROOMS.length * MIN_HEALTHY_SYNC_RATIO)
  ) {
    return pageConfigCache;
  }

  if (pageConfigInFlight) {
    return pageConfigInFlight;
  }

  pageConfigInFlight = (async () => {
    const roomsByName = new Map<string, WebUntisRoomMeta>();
    const roomsByNormalizedName = new Map<string, WebUntisRoomMeta>();

    // Step 1: Query Engineering department explicitly (prevents WebUntis defaulting to another school)
    let activeDeptId = lastKnownDepartmentId;
    let { json: roomsJson, cookie } = await fetchRawPageConfig(4, activeDeptId);
    populateRoomMaps(roomsJson.data?.elements, roomsByName, roomsByNormalizedName);

    let matchedCount = countMatchedTargetRooms(roomsByName, roomsByNormalizedName);

    // Step 2: If department ID ever changed on WebUntis, auto-discover Engineering Bilbao department
    if (matchedCount < ALL_TARGET_ROOMS.length) {
      const discoveredDept = discoverEngineeringDepartmentId(roomsJson);
      if (discoveredDept !== null && discoveredDept !== activeDeptId) {
        try {
          const discoveredRes = await fetchRawPageConfig(4, discoveredDept, cookie);
          cookie = discoveredRes.cookie;
          roomsJson = discoveredRes.json;
          populateRoomMaps(
            roomsJson.data?.elements,
            roomsByName,
            roomsByNormalizedName
          );
          const newMatched = countMatchedTargetRooms(
            roomsByName,
            roomsByNormalizedName
          );
          if (newMatched > matchedCount) {
            activeDeptId = discoveredDept;
            lastKnownDepartmentId = discoveredDept;
            matchedCount = newMatched;
          }
        } catch (err) {
          console.warn('Auto-discovery de departamento en WebUntis falló:', err);
        }
      }
    }

    // Step 3: Universal fallback (filter.departmentId=-1) if any target rooms sit outside activeDeptId
    if (matchedCount < ALL_TARGET_ROOMS.length) {
      try {
        const allRes = await fetchRawPageConfig(4, -1, cookie);
        cookie = allRes.cookie;
        populateRoomMaps(
          allRes.json.data?.elements,
          roomsByName,
          roomsByNormalizedName
        );
        matchedCount = countMatchedTargetRooms(roomsByName, roomsByNormalizedName);
      } catch (err) {
        console.warn('Fallback global de aulas (dept=-1) falló:', err);
      }
    }

    if (matchedCount === 0) {
      throw new Error(
        'No se pudieron localizar las aulas de la Escuela de Ingeniería (Centro 306) en el catálogo de WebUntis.'
      );
    }

    // Step 4: Load teacher catalog for Engineering department (with global fallback)
    let teacherElements: RawWebUntisElement[] = [];
    try {
      const teachersRes = await fetchRawPageConfig(2, activeDeptId, cookie);
      cookie = teachersRes.cookie;
      teacherElements = teachersRes.json.data?.elements ?? [];
      if (teacherElements.length === 0) {
        const allTeachersRes = await fetchRawPageConfig(2, -1, cookie);
        cookie = allTeachersRes.cookie;
        teacherElements = allTeachersRes.json.data?.elements ?? [];
      }
    } catch {
      teacherElements = [];
    }

    const teachersById = new Map<number, TeacherInfo>();
    const teachersByCode = new Map<string, TeacherInfo>();
    for (const t of teacherElements) {
      if (t && typeof t.id === 'number' && typeof t.name === 'string') {
        const info: TeacherInfo = {
          id: t.id,
          code: t.name,
          fullName: formatTeacherFullName(t),
        };
        teachersById.set(t.id, info);
        teachersByCode.set(t.name.toUpperCase(), info);
      }
    }

    const entry: PageConfigCache = {
      cookie,
      departmentId: activeDeptId,
      formatId: pickPreferredFormatId(roomsJson),
      roomsByName,
      roomsByNormalizedName,
      teachersById,
      teachersByCode,
      lastImportTimestamp:
        typeof roomsJson.data?.lastImportTimestamp === 'number'
          ? roomsJson.data.lastImportTimestamp
          : null,
      fetchedAt: Date.now(),
    };
    pageConfigCache = entry;
    return entry;
  })();

  try {
    return await pageConfigInFlight;
  } finally {
    pageConfigInFlight = null;
  }
}

/** Merge consecutive periods of the same session on the same day so continuous block hours are shown */
function computeMergedBlocks(periods: ParsedRoomPeriod[]): ParsedRoomPeriod[] {
  const byDay = new Map<number, ParsedRoomPeriod[]>();
  for (const p of periods) {
    const arr = byDay.get(p.dateNum) ?? [];
    arr.push(p);
    byDay.set(p.dateNum, arr);
  }

  for (const dayList of byDay.values()) {
    dayList.sort((a, b) => a.startTime - b.startTime || a.endTime - b.endTime);

    // Group consecutive periods sharing same subject + group + teacher + lessonType
    const chains: ParsedRoomPeriod[][] = [];
    for (const p of dayList) {
      const key = `${p.subject}|${p.group}|${p.teacher}|${p.lessonType}`;
      const matchChain = chains.find((c) => {
        const last = c[c.length - 1];
        const lastKey = `${last.subject}|${last.group}|${last.teacher}|${last.lessonType}`;
        return lastKey === key && p.startTime <= last.endTime;
      });
      if (matchChain) {
        matchChain.push(p);
      } else {
        chains.push([p]);
      }
    }

    for (const chain of chains) {
      const minStart = Math.min(...chain.map((c) => c.startTime));
      const maxEnd = Math.max(...chain.map((c) => c.endTime));
      const blockStartLabel = formatHhmm(minStart);
      const blockEndLabel = formatHhmm(maxEnd);
      for (const item of chain) {
        item.blockStartLabel = blockStartLabel;
        item.blockEndLabel = blockEndLabel;
      }
    }
  }

  return periods;
}

async function fetchRoomWeekPeriods(
  roomMeta: WebUntisRoomMeta,
  weekMonday: string,
  config: PageConfigCache
): Promise<ParsedRoomPeriod[]> {
  const params = new URLSearchParams({
    elementType: '4',
    elementId: String(roomMeta.id),
    date: weekMonday,
    formatId: String(config.formatId),
  });
  const url = `${WEBUNTIS_ORIGIN}/WebUntis/api/public/timetable/weekly/data?${params.toString()}`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      Cookie: config.cookie,
      'User-Agent': 'Ingenieria306-Horarios/1.0',
    },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} para aula ${roomMeta.name}`);
  }

  const json = (await res.json()) as {
    data?: {
      error?: unknown;
      result?: {
        data?: {
          elementPeriods?: Record<string, RawWebUntisPeriod[]>;
          elements?: RawWebUntisElement[];
        };
      };
    };
  };

  if (json.data?.error) {
    throw new Error(`WebUntis devolvió error de sesión para aula ${roomMeta.name}`);
  }

  const payload = json.data?.result?.data;
  if (!payload || typeof payload.elementPeriods !== 'object' || payload.elementPeriods === null) {
    throw new Error(`Respuesta incompleta de WebUntis para aula ${roomMeta.name}`);
  }

  const elementLookup = new Map<string, RawWebUntisElement>();
  for (const el of payload.elements ?? []) {
    elementLookup.set(`${el.type}:${el.id}`, el);
  }

  const rawPeriods = payload.elementPeriods[String(roomMeta.id)] ?? [];
  const parsed: ParsedRoomPeriod[] = [];

  for (const p of rawPeriods) {
    if (!p || typeof p.date !== 'number') continue;
    if (p.cellState === 'CANCEL' || p.is?.cancelled) continue;

    const subjects: string[] = [];
    const groups: string[] = [];
    const teachers: TeacherInfo[] = [];
    const seenTeacherIds = new Set<number>();

    for (const ref of p.elements ?? []) {
      const resolved = elementLookup.get(`${ref.type}:${ref.id}`);
      if (!resolved) continue;
      if (ref.type === 3) {
        const label = resolved.longName || resolved.name || '';
        if (label && !subjects.includes(label)) subjects.push(label);
      } else if (ref.type === 1) {
        const label =
          resolved.alternatename || resolved.longName || resolved.name || '';
        if (label && !groups.includes(label)) groups.push(label);
      } else if (ref.type === 2) {
        if (!seenTeacherIds.has(resolved.id)) {
          seenTeacherIds.add(resolved.id);
          const catalogMatch = config.teachersById.get(resolved.id);
          teachers.push(
            catalogMatch ?? {
              id: resolved.id,
              code: resolved.name || String(resolved.id),
              fullName: formatTeacherFullName(resolved),
            }
          );
        }
      }
    }

    const rawText = (p.lessonText || p.periodText || '').trim();
    const isActivity = p.lessonCode === 'WEBUNTIS_ACTIVITY';

    // For special bookings / activities, lessonText holds the event title!
    const subjectLabel =
      subjects.length > 0
        ? subjects.join(' · ')
        : rawText || (isActivity ? 'Reserva especial' : 'Docencia programada');

    const lessonType = isActivity
      ? 'Reserva / Actividad'
      : rawText || 'Docencia';

    const reservedBy = (p.user || '').trim();
    const startLabel = formatHhmm(p.startTime);
    const endLabel = formatHhmm(p.endTime);

    parsed.push({
      id: p.id,
      dateNum: p.date,
      startTime: p.startTime,
      endTime: p.endTime,
      startLabel,
      endLabel,
      blockStartLabel: startLabel,
      blockEndLabel: endLabel,
      subject: subjectLabel,
      group: groups.join(', '),
      teacher: teachers.map((t) => t.fullName).join(', '),
      teachers,
      reservedBy,
      lessonType,
      cellState: p.cellState || 'STANDARD',
    });
  }

  return computeMergedBlocks(parsed);
}

async function fetchTeacherWeekSessions(
  teacherId: number,
  weekMonday: string
): Promise<TeacherWeekCacheEntry> {
  const cacheKey = `${teacherId}:${weekMonday}`;
  const now = Date.now();
  const cached = teacherWeekCache.get(cacheKey);
  if (cached && now - cached.fetchedAt < WEEK_CACHE_TTL_MS) {
    return cached;
  }

  const inflight = teacherWeekInFlight.get(cacheKey);
  if (inflight) return inflight;

  const promise = (async (): Promise<TeacherWeekCacheEntry> => {
    const fetchTeacherPayload = async (cfg: PageConfigCache) => {
      const params = new URLSearchParams({
        elementType: '2',
        elementId: String(teacherId),
        date: weekMonday,
        formatId: String(cfg.formatId),
      });
      const url = `${WEBUNTIS_ORIGIN}/WebUntis/api/public/timetable/weekly/data?${params.toString()}`;
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          Cookie: cfg.cookie,
          'User-Agent': 'Ingenieria306-Horarios/1.0',
        },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} al consultar horario del profesor`);
      }
      return res;
    };

    let config = await getPageConfig(false);
    let res: Response;
    try {
      res = await fetchTeacherPayload(config);
    } catch {
      config = await getPageConfig(true);
      res = await fetchTeacherPayload(config);
    }

    const json = (await res.json()) as {
      data?: {
        result?: {
          data?: {
            elementPeriods?: Record<string, RawWebUntisPeriod[]>;
            elements?: RawWebUntisElement[];
          };
        };
      };
    };

    const payload = json.data?.result?.data;
    const elementLookup = new Map<string, RawWebUntisElement>();
    for (const el of payload?.elements ?? []) {
      elementLookup.set(`${el.type}:${el.id}`, el);
    }

    const rawPeriods = payload?.elementPeriods?.[String(teacherId)] ?? [];
    const byDateNum = new Map<number, TeacherDaySession[]>();

    for (const p of rawPeriods) {
      if (!p || typeof p.date !== 'number') continue;
      if (p.cellState === 'CANCEL' || p.is?.cancelled) continue;

      const subjects: string[] = [];
      const groups: string[] = [];
      const rooms: string[] = [];

      for (const ref of p.elements ?? []) {
        const resolved = elementLookup.get(`${ref.type}:${ref.id}`);
        if (!resolved) continue;
        if (ref.type === 3) {
          const label = resolved.longName || resolved.name || '';
          if (label && !subjects.includes(label)) subjects.push(label);
        } else if (ref.type === 1) {
          const label =
            resolved.alternatename || resolved.longName || resolved.name || '';
          if (label && !groups.includes(label)) groups.push(label);
        } else if (ref.type === 4) {
          const label = resolved.name || resolved.longName || '';
          if (label && !rooms.includes(label)) rooms.push(label);
        }
      }

      const rawText = (p.lessonText || p.periodText || '').trim();
      const isActivity = p.lessonCode === 'WEBUNTIS_ACTIVITY';
      const subject =
        subjects.length > 0
          ? subjects.join(' · ')
          : rawText || (isActivity ? 'Reserva / Actividad' : 'Docencia');
      const lessonType = isActivity ? 'Reserva / Actividad' : rawText || 'Docencia';

      const list = byDateNum.get(p.date) ?? [];
      list.push({
        id: p.id,
        startTime: p.startTime,
        endTime: p.endTime,
        startLabel: formatHhmm(p.startTime),
        endLabel: formatHhmm(p.endTime),
        subject,
        group: groups.join(', '),
        rooms,
        lessonType,
      });
      byDateNum.set(p.date, list);
    }

    // Merge consecutive identical sessions per day so the teacher's day timeline is clean
    const mergedByDate = new Map<number, TeacherDaySession[]>();
    for (const [dateNum, list] of byDateNum.entries()) {
      list.sort((a, b) => a.startTime - b.startTime || a.endTime - b.endTime);
      const merged: TeacherDaySession[] = [];
      for (const item of list) {
        const prev = merged[merged.length - 1];
        if (
          prev &&
          prev.subject === item.subject &&
          prev.group === item.group &&
          prev.rooms.join(',') === item.rooms.join(',') &&
          prev.lessonType === item.lessonType &&
          item.startTime <= prev.endTime
        ) {
          if (item.endTime > prev.endTime) {
            prev.endTime = item.endTime;
            prev.endLabel = formatHhmm(item.endTime);
          }
        } else {
          merged.push({ ...item });
        }
      }
      mergedByDate.set(dateNum, merged);
    }

    const entry: TeacherWeekCacheEntry = {
      fetchedAt: Date.now(),
      sessionsByDateNum: mergedByDate,
    };

    if (teacherWeekCache.size >= MAX_CACHED_TEACHERS) {
      const oldest = teacherWeekCache.keys().next().value;
      if (oldest) teacherWeekCache.delete(oldest);
    }
    teacherWeekCache.set(cacheKey, entry);

    return entry;
  })();

  teacherWeekInFlight.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    teacherWeekInFlight.delete(cacheKey);
  }
}

async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  const runners = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (true) {
        const idx = cursor++;
        if (idx >= items.length) break;
        results[idx] = await worker(items[idx]);
      }
    }
  );

  await Promise.all(runners);
  return results;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getWeekData(
  weekMonday: string,
  forceRefresh: boolean
): Promise<{ entry: WeekCacheEntry; cached: boolean; staleFallback?: boolean }> {
  const now = Date.now();
  const existing = weekCache.get(weekMonday);
  const minHealthyRooms = Math.ceil(
    ALL_TARGET_ROOMS.length * MIN_HEALTHY_SYNC_RATIO
  );

  if (existing && existing.syncedRooms >= minHealthyRooms) {
    const age = now - existing.fetchedAt;
    if (!forceRefresh && age < WEEK_CACHE_TTL_MS) {
      return { entry: existing, cached: true };
    }
    if (forceRefresh && age < FORCE_COOLDOWN_MS) {
      return { entry: existing, cached: true };
    }
  }

  const inflight = weekInFlight.get(weekMonday);
  if (inflight) {
    const entry = await inflight;
    return { entry, cached: false };
  }

  const promise = (async (): Promise<WeekCacheEntry> => {
    let config = await getPageConfig(forceRefresh);

    const resolveTargetList = (cfg: PageConfigCache) => {
      const list: Array<{ code: string; meta: WebUntisRoomMeta }> = [];
      for (const code of ALL_TARGET_ROOMS) {
        const meta = resolveRoomMeta(
          code,
          cfg.roomsByName,
          cfg.roomsByNormalizedName
        );
        if (meta) list.push({ code, meta });
      }
      return list;
    };

    let resolvedRooms = resolveTargetList(config);
    if (resolvedRooms.length < minHealthyRooms) {
      config = await getPageConfig(true);
      resolvedRooms = resolveTargetList(config);
    }

    if (resolvedRooms.length === 0) {
      pageConfigCache = null;
      throw new Error(
        'No se pudieron resolver las aulas del centro 306 desde WebUntis.'
      );
    }

    const periodsByRoom = new Map<string, ParsedRoomPeriod[]>();
    const roomMeta = new Map<string, WebUntisRoomMeta>();
    for (const { code, meta } of resolvedRooms) {
      roomMeta.set(code, meta);
    }

    let refreshPromise: Promise<PageConfigCache> | null = null;
    const ensureFreshConfig = async (): Promise<PageConfigCache> => {
      if (!refreshPromise) {
        refreshPromise = getPageConfig(true).then((fresh) => {
          config = fresh;
          return fresh;
        });
      }
      return refreshPromise;
    };

    let failedRooms = 0;
    const failedRoomCodesSet = new Set<string>();
    const resolvedCodeSet = new Set(resolvedRooms.map((r) => r.code));
    for (const code of ALL_TARGET_ROOMS) {
      if (!resolvedCodeSet.has(code)) {
        failedRoomCodesSet.add(code);
      }
    }

    await runWithConcurrency(
      resolvedRooms,
      FETCH_CONCURRENCY,
      async ({ code, meta }) => {
        try {
          const periods = await fetchRoomWeekPeriods(meta, weekMonday, config);
          periodsByRoom.set(code, periods);
          return;
        } catch {
          // Retry once after refreshing WebUntis session cookie & small backoff
          try {
            const freshCfg = await ensureFreshConfig();
            const freshMeta =
              resolveRoomMeta(
                code,
                freshCfg.roomsByName,
                freshCfg.roomsByNormalizedName
              ) ?? meta;
            await sleep(220);
            const periods = await fetchRoomWeekPeriods(
              freshMeta,
              weekMonday,
              freshCfg
            );
            roomMeta.set(code, freshMeta);
            periodsByRoom.set(code, periods);
            return;
          } catch {
            failedRooms++;
            failedRoomCodesSet.add(code);
            periodsByRoom.set(code, []);
          }
        }
      }
    );

    const missingCount = ALL_TARGET_ROOMS.length - resolvedRooms.length;
    const totalFailed = failedRooms + missingCount;
    const syncedRooms = ALL_TARGET_ROOMS.length - totalFailed;

    if (syncedRooms === 0) {
      pageConfigCache = null;
      throw new Error(
        'WebUntis no devolvió datos de ninguna aula (0/70). Se ha reiniciado la sesión para reintentar.'
      );
    }

    const entry: WeekCacheEntry = {
      weekMonday,
      fetchedAt: Date.now(),
      lastImportTimestamp: config.lastImportTimestamp,
      syncedRooms,
      failedRooms: totalFailed,
      failedRoomCodes: Array.from(failedRoomCodesSet),
      roomMeta,
      periodsByRoom,
    };

    // Only cache healthy snapshots so transient upstream errors never poison the cache
    if (syncedRooms >= minHealthyRooms) {
      if (weekCache.size >= MAX_CACHED_WEEKS) {
        const oldestKey = weekCache.keys().next().value;
        if (oldestKey) weekCache.delete(oldestKey);
      }
      weekCache.set(weekMonday, entry);
    } else {
      pageConfigCache = null;
    }

    return entry;
  })();

  weekInFlight.set(weekMonday, promise);
  try {
    const entry = await promise;
    return { entry, cached: false };
  } catch (err) {
    // Stale-while-error: serve last healthy cached week instead of wiping out the user's screen
    if (existing && existing.syncedRooms >= minHealthyRooms) {
      console.warn(
        `WebUntis refresh falló para ${weekMonday}; sirviendo última copia válida en caché.`,
        err
      );
      return { entry: existing, cached: true, staleFallback: true };
    }
    throw err;
  } finally {
    weekInFlight.delete(weekMonday);
  }
}

function buildDayTimetable(
  dateStr: string,
  entry: WeekCacheEntry,
  cached: boolean,
  staleFallback = false
): TimetableResponse {
  const targetDateNum = isoToDateNum(dateStr);

  const buildings: BuildingSchedule[] = BUILDING_GROUPS.map((group) => {
    let buildingOccupied = 0;

    const rooms: RoomDaySchedule[] = group.rooms.map((code) => {
      const meta = entry.roomMeta.get(code);
      const allWeekPeriods = entry.periodsByRoom.get(code) ?? [];
      const dayPeriods = allWeekPeriods.filter((p) => p.dateNum === targetDateNum);

      const occupiedSlots: boolean[] = new Array(TIME_SLOTS.length).fill(false);
      const slotDetails: Record<number, PeriodDetail[]> = {};
      let occupiedSlotCount = 0;

      for (const slot of TIME_SLOTS) {
        const matching = dayPeriods.filter(
          (p) => p.startTime < slot.endHhmm && p.endTime > slot.hhmm
        );
        if (matching.length > 0) {
          occupiedSlots[slot.index] = true;
          occupiedSlotCount++;
          const uniqueMap = new Map<number, PeriodDetail>();
          for (const m of matching) {
            if (!uniqueMap.has(m.id)) {
              uniqueMap.set(m.id, {
                id: m.id,
                startTime: m.startTime,
                endTime: m.endTime,
                startLabel: m.startLabel,
                endLabel: m.endLabel,
                blockStartLabel: m.blockStartLabel,
                blockEndLabel: m.blockEndLabel,
                subject: m.subject,
                group: m.group,
                teacher: m.teacher,
                teachers: m.teachers,
                reservedBy: m.reservedBy,
                lessonType: m.lessonType,
                cellState: m.cellState,
              });
            }
          }
          slotDetails[slot.index] = Array.from(uniqueMap.values());
        }
      }

      buildingOccupied += occupiedSlotCount;

      return {
        code,
        longName: meta?.longName ?? code,
        roomId: meta?.id ?? null,
        capacity: meta?.capacity ?? 0,
        occupiedSlots,
        slotDetails,
        occupiedSlotCount,
      };
    });

    return {
      id: group.id,
      name: group.name,
      shortName: group.shortName,
      subtitle: group.subtitle,
      isSpecial: group.isSpecial,
      rooms,
      totalSlots: group.rooms.length * TIME_SLOTS.length,
      occupiedSlots: buildingOccupied,
    };
  });

  const weekSummary: DaySummary[] = Array.from({ length: 6 }, (_, dayOffset) => {
    const dayIso = addDaysIso(entry.weekMonday, dayOffset);
    const dayNum = isoToDateNum(dayIso);
    let occupiedSlots = 0;
    let activeRooms = 0;

    for (const code of ALL_TARGET_ROOMS) {
      const periods = (entry.periodsByRoom.get(code) ?? []).filter(
        (p) => p.dateNum === dayNum
      );
      if (periods.length === 0) continue;

      let roomSlots = 0;
      for (const slot of TIME_SLOTS) {
        if (periods.some((p) => p.startTime < slot.endHhmm && p.endTime > slot.hhmm)) {
          roomSlots++;
        }
      }
      if (roomSlots > 0) {
        activeRooms++;
        occupiedSlots += roomSlots;
      }
    }

    return {
      date: dayIso,
      occupiedSlots,
      activeRooms,
    };
  });

  return {
    date: dateStr,
    weekMonday: entry.weekMonday,
    fetchedAt: new Date(entry.fetchedAt).toISOString(),
    lastImportTimestamp: entry.lastImportTimestamp,
    cached,
    staleFallback,
    syncedRooms: entry.syncedRooms,
    totalRooms: ALL_TARGET_ROOMS.length,
    failedRooms: entry.failedRooms,
    failedRoomCodes: entry.failedRoomCodes,
    school: SCHOOL_INFO,
    buildings,
    weekSummary,
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      departmentId: pageConfigCache?.departmentId ?? lastKnownDepartmentId,
      formatId: pageConfigCache?.formatId ?? null,
      matchedRooms: pageConfigCache
        ? countMatchedTargetRooms(
            pageConfigCache.roomsByName,
            pageConfigCache.roomsByNormalizedName
          )
        : 0,
      targetRooms: ALL_TARGET_ROOMS.length,
      cachedWeeks: weekCache.size,
    });
  });

  app.get('/api/timetable', async (req, res) => {
    const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const force =
      req.query.force === '1' ||
      req.query.force === 'true' ||
      req.query.refresh === '1' ||
      req.query.refresh === 'true';

    const todayMadrid = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Madrid',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const targetDate = rawDate || todayMadrid;

    if (!isValidIsoDate(targetDate)) {
      res.status(400).json({
        error: 'Fecha no válida. Usa el formato AAAA-MM-DD (entre 2020 y 2035).',
      });
      return;
    }

    try {
      const weekMonday = getMondayIso(targetDate);
      const { entry, cached, staleFallback } = await getWeekData(
        weekMonday,
        force
      );
      const payload = buildDayTimetable(
        targetDate,
        entry,
        cached,
        Boolean(staleFallback)
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    } catch (err) {
      console.error('Error fetching WebUntis timetable:', err);
      res.status(502).json({
        error: 'No se pudo sincronizar con WebUntis en este momento. Pulsa «Reintentar» en unos segundos.',
      });
    }
  });

  app.get('/api/teacher-schedule', async (req, res) => {
    const rawTeacherId =
      typeof req.query.teacherId === 'string' ? req.query.teacherId.trim() : '';
    const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';

    if (!/^\d{1,8}$/.test(rawTeacherId) || Number(rawTeacherId) <= 0) {
      res.status(400).json({ error: 'Identificador de docente no válido.' });
      return;
    }
    if (!isValidIsoDate(rawDate)) {
      res.status(400).json({ error: 'Fecha no válida.' });
      return;
    }

    const teacherId = Number(rawTeacherId);

    try {
      const config = await getPageConfig(false);
      const weekMonday = getMondayIso(rawDate);
      const entry = await fetchTeacherWeekSessions(teacherId, weekMonday);
      const dateNum = isoToDateNum(rawDate);
      const sessions = entry.sessionsByDateNum.get(dateNum) ?? [];
      const teacher = config.teachersById.get(teacherId) ?? {
        id: teacherId,
        code: String(teacherId),
        fullName: `Docente #${teacherId}`,
      };

      const payload: TeacherScheduleResponse = {
        date: rawDate,
        teacher,
        sessions,
      };
      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    } catch (err) {
      console.error('Error fetching WebUntis teacher schedule:', err);
      res.status(502).json({
        error: 'No se pudo consultar el horario del profesor en WebUntis.',
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Ingeniería 306 · Servidor de horarios activo en http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Error al iniciar el servidor:', err);
  process.exit(1);
});
