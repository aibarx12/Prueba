import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  CalendarClock,
  Clock,
  GraduationCap,
  Highlighter,
  ImageDown,
  MapPin,
  Printer,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  SCHOOL_INFO,
  TIME_SLOTS,
  type BuildingId,
  type BuildingSchedule,
  type PeriodDetail,
  type RoomDaySchedule,
  type TeacherInfo,
  type TeacherScheduleResponse,
} from '../shared/rooms';
import {
  formatWebUntisHeaderDate,
  normalizeSearchText,
} from '../utils/dateUtils';
import {
  CLASS_TONE_DIMMED_SCREEN_CLASS,
  CLASS_TONE_SCREEN_CLASS,
  computeRoomSlotVisuals,
} from '../utils/slotTones';

interface TimetableGridProps {
  building: BuildingSchedule;
  dateIso: string;
  currentSlotIndex: number | null;
  highlightedSlotIndex: number | null;
  subjectQuery: string;
  teacherQuery: string;
  onSelectSubject: (subjectName: string) => void;
  onSelectTeacher: (teacherName: string) => void;
  onPrintBuilding: (buildingId: BuildingId) => void;
  onDownloadImage: (buildingId: BuildingId) => void | Promise<void>;
  newAlertRoomCodes?: ReadonlySet<string>;
  highlightedRoomCode?: string | null;
  onRoomAlertInspect?: (roomCode: string) => void;
}

interface SelectedCell {
  room: RoomDaySchedule;
  slotIndex: number;
  occupied: boolean;
  details: PeriodDetail[];
}

const teacherScheduleClientCache = new Map<string, TeacherScheduleResponse>();

function computeFreeWindow(room: RoomDaySchedule, slotIndex: number): {
  startLabel: string;
  endLabel: string;
  durationMinutes: number;
} {
  let start = slotIndex;
  while (start > 0 && !room.occupiedSlots[start - 1]) {
    start--;
  }
  let end = slotIndex;
  while (end < TIME_SLOTS.length - 1 && !room.occupiedSlots[end + 1]) {
    end++;
  }
  return {
    startLabel: TIME_SLOTS[start].label,
    endLabel: TIME_SLOTS[end].endLabel,
    durationMinutes: (end - start + 1) * 30,
  };
}

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} min`;
}

function matchesSubjectPeriod(
  detail: PeriodDetail,
  normalizedSubject: string
): boolean {
  if (!normalizedSubject) return false;
  return (
    normalizeSearchText(detail.subject).includes(normalizedSubject) ||
    normalizeSearchText(detail.group).includes(normalizedSubject)
  );
}

function matchesTeacherPeriod(
  detail: PeriodDetail,
  normalizedTeacher: string
): boolean {
  if (!normalizedTeacher) return false;
  if (normalizeSearchText(detail.teacher).includes(normalizedTeacher)) return true;
  if (normalizeSearchText(detail.reservedBy).includes(normalizedTeacher)) return true;
  return (detail.teachers ?? []).some(
    (t) =>
      normalizeSearchText(t.fullName).includes(normalizedTeacher) ||
      normalizeSearchText(t.code).includes(normalizedTeacher)
  );
}

export function TimetableGrid({
  building,
  dateIso,
  currentSlotIndex,
  highlightedSlotIndex,
  subjectQuery,
  teacherQuery,
  onSelectSubject,
  onSelectTeacher,
  onPrintBuilding,
  onDownloadImage,
  newAlertRoomCodes,
  highlightedRoomCode,
  onRoomAlertInspect,
}: TimetableGridProps) {
  const normalizedSubject = useMemo(
    () => normalizeSearchText(subjectQuery),
    [subjectQuery]
  );
  const normalizedTeacher = useMemo(
    () => normalizeSearchText(teacherQuery),
    [teacherQuery]
  );
  const hasActiveSearchHighlight =
    normalizedSubject.length > 0 || normalizedTeacher.length > 0;
  const [selectedCell, setSelectedCell] = useState<SelectedCell | null>(null);
  const [selectedTeacherId, setSelectedTeacherId] = useState<number | null>(null);
  const [teacherSchedule, setTeacherSchedule] =
    useState<TeacherScheduleResponse | null>(null);
  const [teacherLoading, setTeacherLoading] = useState(false);
  const [teacherError, setTeacherError] = useState<string | null>(null);
  const [downloadingImage, setDownloadingImage] = useState(false);

  useEffect(() => {
    setSelectedCell(null);
    setSelectedTeacherId(null);
    setTeacherSchedule(null);
    setTeacherError(null);
  }, [dateIso]);

  const cellTeachers: TeacherInfo[] = useMemo(() => {
    if (!selectedCell || !selectedCell.occupied) return [];
    const map = new Map<number, TeacherInfo>();
    for (const d of selectedCell.details) {
      for (const t of d.teachers ?? []) {
        if (!map.has(t.id)) map.set(t.id, t);
      }
    }
    return Array.from(map.values());
  }, [selectedCell]);

  useEffect(() => {
    if (cellTeachers.length > 0) {
      setSelectedTeacherId((prev) =>
        prev && cellTeachers.some((t) => t.id === prev) ? prev : cellTeachers[0].id
      );
    } else {
      setSelectedTeacherId(null);
      setTeacherSchedule(null);
      setTeacherError(null);
    }
  }, [cellTeachers]);

  useEffect(() => {
    if (!selectedTeacherId) {
      setTeacherSchedule(null);
      setTeacherLoading(false);
      return;
    }

    const cacheKey = `${selectedTeacherId}:${dateIso}`;
    const cached = teacherScheduleClientCache.get(cacheKey);
    if (cached) {
      setTeacherSchedule(cached);
      setTeacherLoading(false);
      setTeacherError(null);
      return;
    }

    const controller = new AbortController();
    setTeacherLoading(true);
    setTeacherError(null);

    const qs = new URLSearchParams({
      teacherId: String(selectedTeacherId),
      date: dateIso,
    });

    fetch(`/api/teacher-schedule?${qs.toString()}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = (await res.json()) as TeacherScheduleResponse & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || `Error HTTP ${res.status}`);
        }
        teacherScheduleClientCache.set(cacheKey, data);
        setTeacherSchedule(data);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setTeacherError('No se pudo cargar el horario completo del docente.');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setTeacherLoading(false);
        }
      });

    return () => controller.abort();
  }, [selectedTeacherId, dateIso]);

  const webUntisDateHeader = formatWebUntisHeaderDate(dateIso);
  const occupancyPct =
    building.totalSlots > 0
      ? Math.round((building.occupiedSlots / building.totalSlots) * 100)
      : 0;

  const freeWindow = useMemo(() => {
    if (!selectedCell || selectedCell.occupied) return null;
    return computeFreeWindow(selectedCell.room, selectedCell.slotIndex);
  }, [selectedCell]);

  const roomColWidthClass = building.isSpecial ? 'w-[196px]' : 'w-[134px]';

  return (
    <section
      id={`edificio-${building.id.toLowerCase()}`}
      data-building-id={building.id}
      className="printable-grid bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden scroll-mt-20"
    >
      {/* Print-Only Institutional Header */}
      <div className="print-only hidden mb-2 pb-1.5 border-b border-slate-400">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h2 className="print-sheet-title font-bold text-slate-900">
              {SCHOOL_INFO.university} · {SCHOOL_INFO.name} (Centro{' '}
              {SCHOOL_INFO.centerCode}) — {building.name}
            </h2>
            <p className="print-sheet-subtitle text-slate-600">
              {building.subtitle} · {building.rooms.length}{' '}
              {building.isSpecial ? 'espacios' : 'aulas'} · Fuente:
              ehu.webuntis.com
              {normalizedSubject.length > 0 && ` · Asignatura: ${subjectQuery.trim()}`}
              {normalizedTeacher.length > 0 && ` · Profesorado: ${teacherQuery.trim()}`}
            </p>
          </div>
          <div className="print-sheet-title text-right font-mono tabular-nums font-semibold text-slate-900">
            {webUntisDateHeader}
          </div>
        </div>
      </div>

      {/* Screen Card Header */}
      <div className="no-print px-5 py-4 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-4 bg-white">
        <div className="min-w-0 space-y-1">
          <div className="flex items-baseline gap-3 flex-wrap">
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              {building.name}
            </h2>
            <div className="flex items-center gap-1.5 text-xs text-slate-500 tabular-nums">
              <span>{building.subtitle}</span>
              <span aria-hidden="true">·</span>
              <span>
                {building.rooms.length}{' '}
                {building.isSpecial
                  ? building.rooms.length === 1
                    ? 'espacio'
                    : 'espacios'
                  : building.rooms.length === 1
                  ? 'aula'
                  : 'aulas'}
              </span>
            </div>
          </div>

          {/* Clean architectural charcoal occupancy bar */}
          <div className="flex items-center gap-2.5">
            <div className="w-28 h-1.5 bg-slate-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-zinc-800 rounded-full transition-all duration-300"
                style={{ width: `${occupancyPct}%` }}
              />
            </div>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              {occupancyPct}% ocupación ({building.occupiedSlots}/
              {building.totalSlots} franjas)
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={downloadingImage}
            onClick={async () => {
              setDownloadingImage(true);
              try {
                await onDownloadImage(building.id);
              } finally {
                window.setTimeout(() => setDownloadingImage(false), 600);
              }
            }}
            title={`Descargar ${building.name} como imagen PNG`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 hover:border-slate-400 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ImageDown className="w-3.5 h-3.5 text-slate-600" />
            <span>{downloadingImage ? 'Descargando...' : 'Descargar imagen'}</span>
          </button>
          <button
            type="button"
            onClick={() => onPrintBuilding(building.id)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 hover:border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-slate-500" />
            <span>Imprimir cuadrícula</span>
          </button>
        </div>
      </div>

      {/* Smoothly Expanding Cell & Teacher Inspector Drawer */}
      <AnimatePresence initial={false}>
        {selectedCell && (
          <motion.div
            key={`${selectedCell.room.code}-${selectedCell.slotIndex}`}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="no-print overflow-hidden border-b border-slate-200 bg-slate-50/90"
          >
            <div className="px-5 py-4">
              {/* Top drawer bar */}
              <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-200/80">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="text-sm font-bold font-mono text-slate-900">
                      {selectedCell.room.code}
                    </span>
                    {selectedCell.room.longName &&
                      selectedCell.room.longName !== selectedCell.room.code && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs text-slate-600">
                            {selectedCell.room.longName}
                          </span>
                        </>
                      )}
                    {selectedCell.room.capacity > 0 && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs text-slate-600 tabular-nums">
                          <Users className="w-3.5 h-3.5 text-slate-400" />
                          {selectedCell.room.capacity} plazas
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-1 text-xs tabular-nums">
                    <span className="font-mono font-medium text-slate-700">
                      Franja {TIME_SLOTS[selectedCell.slotIndex].label} –{' '}
                      {TIME_SLOTS[selectedCell.slotIndex].endLabel}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span
                      className={
                        selectedCell.occupied
                          ? 'font-semibold text-zinc-900'
                          : 'font-semibold text-emerald-700'
                      }
                    >
                      {selectedCell.occupied ? 'Ocupada' : 'Disponible'}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedCell(null)}
                  aria-label="Cerrar panel de detalle"
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {selectedCell.occupied ? (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 pt-4">
                  {/* Left: Session / Booking details */}
                  <div className="xl:col-span-6 space-y-3">
                    <h3 className="text-xs font-semibold text-slate-500">
                      Información de la ocupación
                    </h3>

                    <div className="space-y-3">
                      {selectedCell.details.map((detail) => {
                        const detailMatchesSubject = matchesSubjectPeriod(
                          detail,
                          normalizedSubject
                        );
                        const detailMatchesTeacher = matchesTeacherPeriod(
                          detail,
                          normalizedTeacher
                        );
                        const isExactSubject =
                          normalizeSearchText(detail.subject) ===
                            normalizedSubject && normalizedSubject.length > 0;
                        return (
                          <div
                            key={`${detail.id}-${detail.startTime}`}
                            className={`bg-white border rounded-xl p-3.5 space-y-2 ${
                              detailMatchesSubject
                                ? 'border-emerald-300 ring-1 ring-emerald-200/70'
                                : detailMatchesTeacher
                                ? 'border-blue-300 ring-1 ring-blue-200/70'
                                : 'border-slate-200'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-start gap-2 min-w-0">
                                <BookOpen
                                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                                    detailMatchesSubject
                                      ? 'text-emerald-600'
                                      : detailMatchesTeacher
                                      ? 'text-blue-600'
                                      : 'text-zinc-700'
                                  }`}
                                />
                                <p className="text-sm font-semibold text-slate-900 leading-snug">
                                  {detail.subject}
                                </p>
                              </div>
                              <span
                                className={`font-mono tabular-nums text-xs font-semibold whitespace-nowrap shrink-0 ${
                                  detailMatchesSubject
                                    ? 'text-emerald-700'
                                    : detailMatchesTeacher
                                    ? 'text-blue-700'
                                    : 'text-zinc-800'
                                }`}
                              >
                                {detail.blockStartLabel} – {detail.blockEndLabel}
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs text-slate-600">
                              {detail.teachers.length > 0 && (
                                <div className="flex items-start gap-1.5">
                                  <User className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                                  <div className="min-w-0">
                                    <span className="text-slate-400 block text-[11px]">
                                      Profesorado / Responsable
                                    </span>
                                    <div className="flex flex-wrap gap-x-1.5 gap-y-0.5">
                                      {detail.teachers.map((t, i) => (
                                        <button
                                          key={t.id}
                                          type="button"
                                          onClick={() =>
                                            onSelectTeacher(
                                              normalizeSearchText(teacherQuery) ===
                                                normalizeSearchText(t.fullName)
                                                ? ''
                                                : t.fullName
                                            )
                                          }
                                          title="Marcar horario de este profesor en azul"
                                          className="font-medium text-slate-900 hover:text-blue-700 underline-offset-2 hover:underline text-left cursor-pointer"
                                        >
                                          {t.fullName !== t.code
                                            ? `${t.fullName} (${t.code})`
                                            : t.code}
                                          {i < detail.teachers.length - 1 ? ',' : ''}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                </div>
                              )}

                              {detail.group && (
                                <div className="flex items-start gap-1.5">
                                  <GraduationCap className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                                  <div className="min-w-0">
                                    <span className="text-slate-400 block text-[11px]">
                                      Grupo / Titulación
                                    </span>
                                    <span className="text-slate-800">
                                      {detail.group}
                                    </span>
                                  </div>
                                </div>
                              )}

                              <div className="flex items-start gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                                <div className="min-w-0">
                                  <span className="text-slate-400 block text-[11px]">
                                    Tipo y bloque horario
                                  </span>
                                  <span className="text-slate-800 font-mono tabular-nums">
                                    {detail.lessonType} · {detail.blockStartLabel}–
                                    {detail.blockEndLabel}
                                  </span>
                                </div>
                              </div>

                              {detail.reservedBy && (
                                <div className="flex items-start gap-1.5">
                                  <CalendarClock className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                                  <div className="min-w-0">
                                    <span className="text-slate-400 block text-[11px]">
                                      Gestionado por
                                    </span>
                                    <span className="font-mono text-slate-700">
                                      {detail.reservedBy}
                                    </span>
                                  </div>
                                </div>
                              )}
                            </div>

                            {detail.subject && (
                              <div className="pt-1 flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSelectSubject(
                                      isExactSubject ? '' : detail.subject
                                    )
                                  }
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer ${
                                    isExactSubject
                                      ? 'bg-emerald-700 text-white border-emerald-700'
                                      : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                                  }`}
                                >
                                  <Highlighter className="w-3 h-3" />
                                  <span>
                                    {isExactSubject
                                      ? 'Quitar resalte verde'
                                      : 'Resaltar asignatura en verde'}
                                  </span>
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right: Full Daily Schedule of the Occupying Professor */}
                  <div className="xl:col-span-6 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-slate-500">
                        Horario del profesorado hoy ({webUntisDateHeader})
                      </h3>

                      {cellTeachers.length > 1 && (
                        <div className="flex flex-wrap items-center gap-1">
                          {cellTeachers.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setSelectedTeacherId(t.id)}
                              className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                                selectedTeacherId === t.id
                                  ? 'bg-slate-900 text-white'
                                  : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {t.fullName}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                      {cellTeachers.length === 0 ? (
                        <p className="text-xs text-slate-500 py-2">
                          Esta reserva no tiene un profesor asignado en WebUntis.
                        </p>
                      ) : teacherLoading ? (
                        <div className="space-y-2 py-1">
                          <div className="h-4 w-44 bg-slate-100 rounded animate-pulse" />
                          <div className="h-9 w-full bg-slate-100 rounded animate-pulse" />
                          <div className="h-9 w-full bg-slate-100 rounded animate-pulse" />
                        </div>
                      ) : teacherError ? (
                        <p className="text-xs text-zinc-700 font-medium py-2">
                          {teacherError}
                        </p>
                      ) : teacherSchedule ? (
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-slate-100">
                            <div className="text-xs">
                              <span className="font-semibold text-slate-900">
                                {teacherSchedule.teacher.fullName}
                              </span>
                              {teacherSchedule.teacher.code !==
                                teacherSchedule.teacher.fullName && (
                                <span className="ml-1.5 font-mono text-[11px] text-slate-500">
                                  {teacherSchedule.teacher.code}
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] font-mono tabular-nums text-slate-500">
                              {teacherSchedule.sessions.length}{' '}
                              {teacherSchedule.sessions.length === 1
                                ? 'sesión hoy'
                                : 'sesiones hoy'}
                            </span>
                          </div>

                          {teacherSchedule.sessions.length === 0 ? (
                            <p className="text-xs text-slate-500 py-1">
                              Sin otras sesiones registradas hoy para este
                              docente.
                            </p>
                          ) : (
                            <ul className="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
                              {teacherSchedule.sessions.map((session) => {
                                const slotHhmm =
                                  TIME_SLOTS[selectedCell.slotIndex].hhmm;
                                const isCurrentSession =
                                  session.rooms.includes(selectedCell.room.code) &&
                                  session.startTime <= slotHhmm &&
                                  session.endTime > slotHhmm;

                                return (
                                  <li
                                    key={`${session.id}-${session.startTime}`}
                                    className={`px-3 py-2 rounded-lg border text-xs transition-colors ${
                                      isCurrentSession
                                        ? 'bg-zinc-200/80 border-zinc-400'
                                        : 'bg-slate-50/70 border-slate-200/70'
                                    }`}
                                  >
                                    <div className="flex items-start justify-between gap-3">
                                      <div className="min-w-0">
                                        <p className="font-semibold text-slate-900 leading-snug">
                                          {session.subject}
                                        </p>
                                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 mt-0.5">
                                          {session.rooms.length > 0 && (
                                            <span className="inline-flex items-center gap-1 font-mono font-medium text-slate-700">
                                              <MapPin className="w-3 h-3 text-slate-400" />
                                              {session.rooms.join(', ')}
                                            </span>
                                          )}
                                          {session.group && (
                                            <>
                                              <span
                                                className="text-slate-300"
                                                aria-hidden="true"
                                              >
                                                ·
                                              </span>
                                              <span className="truncate max-w-[240px]">
                                                {session.group}
                                              </span>
                                            </>
                                          )}
                                        </div>
                                      </div>

                                      <span className="font-mono tabular-nums text-[11px] font-semibold whitespace-nowrap shrink-0 text-slate-700">
                                        {session.startLabel}–{session.endLabel}
                                      </span>
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="pt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      Espacio disponible sin clases ni reservas registradas en
                      esta franja.
                    </span>
                  </div>
                  {freeWindow && (
                    <span className="font-mono tabular-nums font-medium text-emerald-800">
                      Tramo libre continuo: {freeWindow.startLabel} –{' '}
                      {freeWindow.endLabel} (
                      {formatDuration(freeWindow.durationMinutes)})
                    </span>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Timetable Matrix with Gray / Purple / Yellow Class Tones + Green Subject & Blue Teacher Highlights */}
      <div className="timetable-scroll-wrap overflow-x-auto">
        <table className="timetable-table w-full min-w-[820px] border-collapse table-fixed">
          <thead>
            <tr className="bg-slate-50/90">
              <th
                rowSpan={2}
                scope="col"
                className={`timetable-room-col sticky left-0 z-10 ${roomColWidthClass} bg-slate-50 border-r border-b border-slate-300 px-3 py-2 text-left text-xs font-semibold text-slate-700 align-middle`}
              >
                {building.isSpecial ? 'Espacios' : 'Aulas'}
              </th>
              <th
                colSpan={TIME_SLOTS.length}
                scope="colgroup"
                className="border-b border-slate-300 py-1.5 text-center text-xs font-semibold text-slate-700 font-mono tabular-nums tracking-tight"
              >
                {webUntisDateHeader}
              </th>
            </tr>
            <tr className="bg-slate-50/70">
              {TIME_SLOTS.map((slot) => {
                const isNow = currentSlotIndex === slot.index;
                const isHighlighted = highlightedSlotIndex === slot.index;
                const isFullHour = slot.minStr === '00';
                return (
                  <th
                    key={slot.index}
                    scope="col"
                    className={`border-b border-r last:border-r-0 border-slate-300 py-1 text-center font-mono tabular-nums leading-[1.15] select-none ${
                      isHighlighted
                        ? 'bg-emerald-50 text-emerald-900 font-semibold'
                        : isNow
                        ? 'bg-amber-50 text-amber-900 font-semibold'
                        : isFullHour
                        ? 'text-slate-800 font-semibold'
                        : 'text-slate-400 font-normal'
                    }`}
                  >
                    <span className="block text-[10.5px] print:text-[1em]">
                      {slot.hourStr}
                    </span>
                    <span className="block text-[10px] print:text-[0.92em]">
                      {slot.minStr}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {building.rooms.map((room) => {
              const isRowActive = selectedCell?.room.code === room.code;
              const isRowHighlighted = highlightedRoomCode === room.code;
              const hasNewBookingAlert = Boolean(newAlertRoomCodes?.has(room.code));
              const slotVisuals = computeRoomSlotVisuals(room);
              return (
                <tr
                  key={room.code}
                  data-room-code={room.code}
                  className={`group transition-colors ${
                    isRowHighlighted
                      ? 'bg-purple-100/75'
                      : isRowActive
                      ? 'bg-zinc-100/80'
                      : hasNewBookingAlert
                      ? 'bg-purple-50/40 hover:bg-purple-50/70'
                      : 'hover:bg-slate-50/70'
                  }`}
                >
                  <th
                    scope="row"
                    title={
                      room.capacity > 0
                        ? `${room.code} (${room.longName}) · Aforo: ${room.capacity} plazas`
                        : `${room.code} (${room.longName})`
                    }
                    className={`timetable-room-col sticky left-0 z-10 border-r border-b border-slate-300 px-3 py-1.5 text-left font-mono tabular-nums text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                      isRowHighlighted
                        ? 'bg-purple-100 text-purple-950 font-semibold'
                        : isRowActive
                        ? 'bg-zinc-200/80 text-slate-950 font-semibold'
                        : hasNewBookingAlert
                        ? 'bg-purple-50/70 group-hover:bg-purple-100/60 text-slate-900 font-semibold'
                        : 'bg-white group-hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">{room.code}</span>
                      <span className="no-print flex items-center gap-1.5 shrink-0">
                        {hasNewBookingAlert && (
                          <span className="font-sans text-[10px] font-semibold text-purple-700">
                            Nueva
                          </span>
                        )}
                        {building.isSpecial && room.capacity > 0 && (
                          <span className="text-[10px] text-slate-400 font-normal">
                            {room.capacity}
                          </span>
                        )}
                      </span>
                    </div>
                  </th>

                  {TIME_SLOTS.map((slot) => {
                    const visual = slotVisuals[slot.index];
                    const occupied = visual.occupied;
                    const details = occupied
                      ? room.slotDetails[slot.index] ?? []
                      : [];
                    const isSubjectMatch =
                      normalizedSubject.length > 0 &&
                      occupied &&
                      details.some((d) =>
                        matchesSubjectPeriod(d, normalizedSubject)
                      );
                    const isTeacherMatch =
                      normalizedTeacher.length > 0 &&
                      occupied &&
                      details.some((d) =>
                        matchesTeacherPeriod(d, normalizedTeacher)
                      );
                    const isSelected =
                      selectedCell?.room.code === room.code &&
                      selectedCell?.slotIndex === slot.index;
                    const isNow = currentSlotIndex === slot.index;
                    const isHighlighted = highlightedSlotIndex === slot.index;

                    const tooltipTitle = occupied
                      ? `${room.code} · ${slot.label}–${slot.endLabel}: ${details
                          .map((d) => {
                            const prof = d.teacher ? ` · Prof: ${d.teacher}` : '';
                            return `${d.subject} (${d.blockStartLabel}–${d.blockEndLabel})${prof}`;
                          })
                          .join(' / ')}`
                      : `${room.code} · ${slot.label}–${slot.endLabel}: Libre`;

                    const cellColorClass = isSubjectMatch
                      ? 'timetable-slot-subject-match bg-emerald-600 hover:bg-emerald-700 border-emerald-700/40'
                      : isTeacherMatch
                      ? 'timetable-slot-teacher-match bg-blue-600 hover:bg-blue-700 border-blue-700/40'
                      : occupied
                      ? hasActiveSearchHighlight
                        ? CLASS_TONE_DIMMED_SCREEN_CLASS[visual.toneIndex]
                        : CLASS_TONE_SCREEN_CLASS[visual.toneIndex]
                      : isHighlighted
                      ? 'timetable-slot-free bg-emerald-50/70 hover:bg-emerald-100/70 border-slate-200'
                      : isNow
                      ? 'timetable-slot-free bg-zinc-100 hover:bg-zinc-200/80 border-slate-200'
                      : 'timetable-slot-free bg-white hover:bg-slate-100 border-slate-200';

                    const boundaryClass = visual.hasLeftClassBoundary
                      ? 'timetable-class-boundary border-l-2 border-l-white'
                      : '';

                    return (
                      <td
                        key={slot.index}
                        onClick={() => {
                          if (hasNewBookingAlert && onRoomAlertInspect) {
                            onRoomAlertInspect(room.code);
                          }
                          setSelectedCell(
                            isSelected
                              ? null
                              : {
                                  room,
                                  slotIndex: slot.index,
                                  occupied,
                                  details,
                                }
                          );
                        }}
                        title={tooltipTitle}
                        className={`print-slot-cell h-[28px] border-b border-r last:border-r-0 p-0 cursor-pointer transition-colors ${cellColorClass} ${boundaryClass} ${
                          isSelected
                            ? 'ring-2 ring-inset ring-slate-950 relative z-[1]'
                            : ''
                        }`}
                      />
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Print-Only Compact Legend */}
      <div className="print-only print-sheet-subtitle hidden mt-2 pt-1 flex items-center justify-between text-slate-600">
        <div className="flex items-center gap-4">
          {normalizedSubject.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-2.5 bg-emerald-600 border border-emerald-700 timetable-slot-subject-match" />
              Asignatura buscada
            </span>
          )}
          {normalizedTeacher.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-2.5 bg-blue-600 border border-blue-700 timetable-slot-teacher-match" />
              Profesorado buscado
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex items-center border border-slate-400 overflow-hidden">
              <span className="inline-block w-2 h-2.5 bg-purple-300 timetable-slot-tone-0" />
              <span className="inline-block w-2 h-2.5 border-l border-white bg-purple-600 timetable-slot-tone-1" />
              <span className="inline-block w-2 h-2.5 border-l border-white bg-purple-900 timetable-slot-tone-2" />
            </span>
            Clases ocupadas (cambio de tono = nueva clase)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3 h-2.5 bg-white border border-slate-400" />
            Franja libre
          </span>
        </div>
        <span className="tabular-nums">
          Horario 08:00–21:00 · Centro 306 Escuela de Ingeniería
        </span>
      </div>
    </section>
  );
}
