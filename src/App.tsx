import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  ImageDown,
  Inbox,
  Layers,
  Printer,
  RefreshCw,
  SlidersHorizontal,
  User,
  X,
} from 'lucide-react';
import {
  ALL_TARGET_ROOMS,
  BUILDING_GROUPS,
  SCHOOL_INFO,
  TIME_SLOTS,
  type BuildingId,
  type BuildingSchedule,
  type PeriodDetail,
  type TimetableResponse,
} from './shared/rooms';
import {
  addDays,
  formatShortWeekDay,
  formatSpanishFullDate,
  formatSyncTime,
  getMadridNowMinutes,
  getMondayOfIso,
  getTodayMadridIso,
  normalizeSearchText,
} from './utils/dateUtils';
import { CalendarSidebar } from './components/CalendarSidebar';
import { TimetableGrid } from './components/TimetableGrid';
import {
  PrintCenterModal,
  type PrintJobConfig,
  type PrintModalTab,
} from './components/PrintCenterModal';
import { PrintSheet } from './components/PrintSheet';
import {
  applyPrintCssVariables,
  loadPrintStyleOptions,
  savePrintStyleOptions,
  type PrintStyleOptions,
} from './utils/printOptions';
import { exportPrintJobAsImage } from './utils/exportImage';
import {
  BookingAlertToast,
  BookingInboxModal,
} from './components/BookingAlertToast';
import {
  diffNewTodayBookings,
  loadAlertPrefs,
  loadTodayInboxAlerts,
  playNewBookingChime,
  saveAlertPrefs,
  saveTodayInboxAlerts,
  sendBrowserBookingNotification,
  unlockAlertAudio,
  type BookingAlertPrefs,
  type BookingSoundPreset,
  type DetectedBookingAlert,
  type TodayBookingsBaseline,
} from './utils/bookingAlerts';

type ActiveBuildingFilter = 'ALL' | BuildingId;

function detailMatchesTeacherQuery(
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

const AUTO_REFRESH_INTERVAL_MS = 2 * 60 * 1000;

export default function App() {
  const [todayIso, setTodayIso] = useState<string>(() => getTodayMadridIso());
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayMadridIso());
  const [activeBuilding, setActiveBuilding] = useState<ActiveBuildingFilter>('ALL');
  const [roomQuery, setRoomQuery] = useState('');
  const [subjectQuery, setSubjectQuery] = useState('');
  const [teacherQuery, setTeacherQuery] = useState('');
  const [freeAtSlot, setFreeAtSlot] = useState<number | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [mobileCalendarOpen, setMobileCalendarOpen] = useState(false);

  const [alertPrefs, setAlertPrefs] = useState<BookingAlertPrefs>(() =>
    loadAlertPrefs()
  );
  const [inboxAlerts, setInboxAlerts] = useState<DetectedBookingAlert[]>(() =>
    loadTodayInboxAlerts(getTodayMadridIso())
  );
  const [activeToastAlerts, setActiveToastAlerts] = useState<
    DetectedBookingAlert[]
  >([]);
  const [inboxModalOpen, setInboxModalOpen] = useState(false);
  const [highlightedRoomCode, setHighlightedRoomCode] = useState<string | null>(
    null
  );
  const [desktopPermission, setDesktopPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );

  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [printModalTab, setPrintModalTab] = useState<PrintModalTab>('buildings');
  const [printJob, setPrintJob] = useState<PrintJobConfig | null>(null);
  const [printStyleOptions, setPrintStyleOptions] = useState<PrintStyleOptions>(
    () => loadPrintStyleOptions()
  );

  useEffect(() => {
    applyPrintCssVariables(printStyleOptions);
    savePrintStyleOptions(printStyleOptions);
  }, [printStyleOptions]);

  useEffect(() => {
    saveAlertPrefs(alertPrefs);
  }, [alertPrefs]);

  useEffect(() => {
    saveTodayInboxAlerts(todayIso, inboxAlerts);
  }, [todayIso, inboxAlerts]);

  // Desbloquea el contexto de audio con la primera interacción para que el sonido suene en segundo plano
  useEffect(() => {
    const unlock = () => {
      unlockAlertAudio();
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const [timetable, setTimetable] = useState<TimetableResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const todayWatcherAbortRef = useRef<AbortController | null>(null);
  const hasDoneInitialSyncRef = useRef(false);
  const lastSyncAttemptAtRef = useRef(0);
  const todayIsoRef = useRef(todayIso);
  const selectedDateRef = useRef(selectedDate);
  const alertPrefsRef = useRef(alertPrefs);
  // Referencia en memoria de la sesión actual: se construye con la primera carga completa de hoy
  // para no disparar nunca avisos de reservas ya existentes de días anteriores.
  const todayBaselineRef = useRef<TodayBookingsBaseline | null>(null);
  const pendingScrollRoomRef = useRef<string | null>(null);
  const highlightTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    todayIsoRef.current = todayIso;
  }, [todayIso]);

  useEffect(() => {
    selectedDateRef.current = selectedDate;
  }, [selectedDate]);

  useEffect(() => {
    alertPrefsRef.current = alertPrefs;
  }, [alertPrefs]);

  useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current !== null) {
        window.clearTimeout(highlightTimeoutRef.current);
      }
      if (todayWatcherAbortRef.current) {
        todayWatcherAbortRef.current.abort();
      }
    };
  }, []);

  // Al iniciar sesión, eliminamos cualquier parámetro ?date= antiguo de la URL para que siempre abra en el día actual
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has('date')) {
      url.searchParams.delete('date');
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const [nowMinutes, setNowMinutes] = useState<number>(() => getMadridNowMinutes());

  const currentSlotIndex = useMemo(() => {
    if (selectedDate !== todayIso) return null;
    const found = TIME_SLOTS.find(
      (s) => nowMinutes >= s.startMinutes && nowMinutes < s.endMinutes
    );
    return found ? found.index : null;
  }, [selectedDate, todayIso, nowMinutes]);

  const scrollAndHighlightRoom = useCallback((roomCode: string) => {
    const rows = document.querySelectorAll<HTMLTableRowElement>('tr[data-room-code]');
    let targetRow: HTMLTableRowElement | null = null;
    for (const row of rows) {
      if (row.dataset.roomCode === roomCode) {
        targetRow = row;
        break;
      }
    }
    if (!targetRow) return false;

    targetRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedRoomCode(roomCode);
    if (highlightTimeoutRef.current !== null) {
      window.clearTimeout(highlightTimeoutRef.current);
    }
    highlightTimeoutRef.current = window.setTimeout(() => {
      setHighlightedRoomCode((prev) => (prev === roomCode ? null : prev));
    }, 4500);
    return true;
  }, []);

  const handleJumpToAlertRoom = useCallback(
    (alert: DetectedBookingAlert) => {
      setInboxAlerts((prev) =>
        prev.map((a) => (a.id === alert.id ? { ...a, read: true } : a))
      );
      setActiveToastAlerts((prev) => prev.filter((a) => a.id !== alert.id));

      setRoomQuery('');
      setFreeAtSlot(null);
      setSubjectQuery('');
      setTeacherQuery('');
      setActiveBuilding((prev) =>
        prev === 'ALL' || prev === alert.buildingId ? prev : alert.buildingId
      );

      const targetDate = alert.date || todayIsoRef.current;
      if (selectedDateRef.current !== targetDate) {
        pendingScrollRoomRef.current = alert.roomCode;
        setSelectedDate(targetDate);
      } else {
        window.requestAnimationFrame(() => {
          if (!scrollAndHighlightRoom(alert.roomCode)) {
            pendingScrollRoomRef.current = alert.roomCode;
          }
        });
      }
    },
    [scrollAndHighlightRoom]
  );

  const processTodaySnapshot = useCallback(
    (data: TimetableResponse) => {
      if (data.date !== todayIsoRef.current) return;

      const { nextBaseline, newAlerts } = diffNewTodayBookings(
        data,
        todayBaselineRef.current
      );

      if (nextBaseline) {
        todayBaselineRef.current = nextBaseline;
      }

      if (newAlerts.length === 0) return;

      setInboxAlerts((prev) => {
        const existingIds = new Set(prev.map((item) => item.id));
        const uniqueNew = newAlerts.filter((item) => !existingIds.has(item.id));
        if (uniqueNew.length === 0) return prev;
        return [...uniqueNew, ...prev].slice(0, 120);
      });

      if (alertPrefsRef.current.enabled) {
        setActiveToastAlerts((prev) => {
          const existingIds = new Set(prev.map((item) => item.id));
          const uniqueNew = newAlerts.filter((item) => !existingIds.has(item.id));
          if (uniqueNew.length === 0) return prev;
          return [...uniqueNew, ...prev].slice(0, 12);
        });

        if (alertPrefsRef.current.soundEnabled) {
          playNewBookingChime(
            alertPrefsRef.current.soundPreset,
            alertPrefsRef.current.soundVolume
          );
        }

        if (alertPrefsRef.current.desktopEnabled) {
          sendBrowserBookingNotification(newAlerts, handleJumpToAlertRoom);
        }
      }
    },
    [handleJumpToAlertRoom]
  );

  const checkTodayBookingsInBackground = useCallback(
    async (forceRefresh = true) => {
      const targetToday = todayIsoRef.current;
      if (todayWatcherAbortRef.current) {
        todayWatcherAbortRef.current.abort();
      }
      const controller = new AbortController();
      todayWatcherAbortRef.current = controller;

      try {
        const qs = new URLSearchParams({ date: targetToday });
        if (forceRefresh) qs.set('force', '1');
        const res = await fetch(`/api/timetable?${qs.toString()}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as TimetableResponse;
        if (data.syncedRooms > 0) {
          processTodaySnapshot(data);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    },
    [processTodaySnapshot]
  );

  const fetchTimetable = useCallback(
    async (dateIso: string, force = false) => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;
      lastSyncAttemptAtRef.current = Date.now();

      setIsLoading(true);
      setErrorMsg(null);

      try {
        const qs = new URLSearchParams({ date: dateIso });
        if (force) qs.set('force', '1');
        const res = await fetch(`/api/timetable?${qs.toString()}`, {
          signal: controller.signal,
          cache: 'no-store',
        });

        const data = (await res.json()) as TimetableResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || `Error HTTP ${res.status}`);
        }
        if (data.syncedRooms === 0) {
          throw new Error(
            'WebUntis devolvió 0 aulas sincronizadas. Pulsa «Reintentar» para recargar la sesión.'
          );
        }
        hasDoneInitialSyncRef.current = true;
        setTimetable(data);
        if (data.date === todayIsoRef.current) {
          processTodaySnapshot(data);
        }
        if (data.staleFallback) {
          setErrorMsg(
            'WebUntis no respondió temporalmente; se muestra la última copia válida sincronizada.'
          );
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'No se pudo cargar el horario desde WebUntis.'
        );
      } finally {
        if (abortRef.current === controller) {
          setIsLoading(false);
        }
      }
    },
    [processTodaySnapshot]
  );

  useEffect(() => {
    if (!timetable || !pendingScrollRoomRef.current) return;
    if (timetable.date !== selectedDate) return;
    const roomToScroll = pendingScrollRoomRef.current;
    window.requestAnimationFrame(() => {
      if (scrollAndHighlightRoom(roomToScroll)) {
        pendingScrollRoomRef.current = null;
      }
    });
  }, [timetable, selectedDate, activeBuilding, scrollAndHighlightRoom]);

  useEffect(() => {
    const shouldForceStartupSync = !hasDoneInitialSyncRef.current;
    fetchTimetable(selectedDate, shouldForceStartupSync);
  }, [selectedDate, fetchTimetable]);

  useEffect(() => {
    const checkDayRolloverAndFreshness = (isResumingTab: boolean) => {
      setNowMinutes(getMadridNowMinutes());
      const latestToday = getTodayMadridIso();
      const prevToday = todayIsoRef.current;

      if (latestToday !== prevToday) {
        todayIsoRef.current = latestToday;
        todayBaselineRef.current = null;
        setTodayIso(latestToday);
        setInboxAlerts([]);
        setActiveToastAlerts([]);
        if (selectedDateRef.current === prevToday || isResumingTab) {
          hasDoneInitialSyncRef.current = false;
          setSelectedDate(latestToday);
          return;
        }
      }

      if (
        isResumingTab &&
        autoRefresh &&
        Date.now() - lastSyncAttemptAtRef.current >= AUTO_REFRESH_INTERVAL_MS
      ) {
        const currentSelected = selectedDateRef.current;
        fetchTimetable(currentSelected, true);
        if (currentSelected !== latestToday && alertPrefsRef.current.enabled) {
          const sameWeek =
            getMondayOfIso(currentSelected) === getMondayOfIso(latestToday);
          void checkTodayBookingsInBackground(!sameWeek);
        }
      }
    };

    const intervalId = window.setInterval(() => {
      checkDayRolloverAndFreshness(false);
    }, 60_000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkDayRolloverAndFreshness(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [autoRefresh, fetchTimetable, checkTodayBookingsInBackground]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      const currentSelected = selectedDateRef.current;
      const currentToday = todayIsoRef.current;
      fetchTimetable(currentSelected, true).then(() => {
        if (currentSelected !== currentToday && alertPrefsRef.current.enabled) {
          const sameWeek =
            getMondayOfIso(currentSelected) === getMondayOfIso(currentToday);
          void checkTodayBookingsInBackground(!sameWeek);
        }
      });
    }, AUTO_REFRESH_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [autoRefresh, fetchTimetable, checkTodayBookingsInBackground]);

  const handleManualSync = useCallback(() => {
    const currentSelected = selectedDateRef.current;
    const currentToday = todayIsoRef.current;
    fetchTimetable(currentSelected, true).then(() => {
      if (currentSelected !== currentToday && alertPrefsRef.current.enabled) {
        const sameWeek =
          getMondayOfIso(currentSelected) === getMondayOfIso(currentToday);
        void checkTodayBookingsInBackground(!sameWeek);
      }
    });
  }, [fetchTimetable, checkTodayBookingsInBackground]);

  const handleToggleDesktopNotifications = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;

    if (Notification.permission === 'granted') {
      setAlertPrefs((prev) => ({ ...prev, desktopEnabled: !prev.desktopEnabled }));
      return;
    }

    if (Notification.permission === 'denied') {
      setDesktopPermission('denied');
      setAlertPrefs((prev) => ({ ...prev, desktopEnabled: false }));
      return;
    }

    try {
      const result = await Notification.requestPermission();
      setDesktopPermission(result);
      setAlertPrefs((prev) => ({
        ...prev,
        desktopEnabled: result === 'granted',
      }));
    } catch {
      // Ignore permission request errors
    }
  }, []);

  const handleUpdateAlertPrefs = useCallback(
    (patch: Partial<BookingAlertPrefs>) => {
      setAlertPrefs((prev) => ({ ...prev, ...patch }));
    },
    []
  );

  const handleTestBookingSound = useCallback(
    (preset?: BookingSoundPreset, volume?: number) => {
      unlockAlertAudio();
      playNewBookingChime(
        preset ?? alertPrefsRef.current.soundPreset,
        volume ?? alertPrefsRef.current.soundVolume
      );
    },
    []
  );

  const handleToggleResolveAlert = useCallback((id: string) => {
    const nowIso = new Date().toISOString();
    setInboxAlerts((prev) =>
      prev.map((a) => {
        if (a.id !== id) return a;
        const nextResolved = !a.resolved;
        return {
          ...a,
          read: true,
          resolved: nextResolved,
          resolvedAt: nextResolved ? nowIso : null,
        };
      })
    );
    setActiveToastAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const handleDeleteInboxEntry = useCallback((id: string) => {
    setInboxAlerts((prev) => prev.filter((a) => a.id !== id));
    setActiveToastAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const handleDeleteResolvedAlerts = useCallback(() => {
    setInboxAlerts((prev) => prev.filter((a) => !a.resolved));
  }, []);

  const handleResolveAllAlerts = useCallback(() => {
    const nowIso = new Date().toISOString();
    setInboxAlerts((prev) =>
      prev.map((a) =>
        a.resolved
          ? a
          : { ...a, read: true, resolved: true, resolvedAt: nowIso }
      )
    );
    setActiveToastAlerts([]);
  }, []);

  const handleMarkRoomAlertsRead = useCallback((roomCode: string) => {
    setInboxAlerts((prev) => {
      const hasUnread = prev.some(
        (a) => a.roomCode === roomCode && a.date === selectedDateRef.current && !a.read
      );
      if (!hasUnread) return prev;
      return prev.map((a) =>
        a.roomCode === roomCode && a.date === selectedDateRef.current
          ? { ...a, read: true }
          : a
      );
    });
    setActiveToastAlerts((prev) => prev.filter((a) => a.roomCode !== roomCode));
  }, []);

  const pendingInboxCount = useMemo(
    () => inboxAlerts.filter((a) => !a.resolved).length,
    [inboxAlerts]
  );

  const pendingAlertRoomCodes = useMemo(() => {
    return new Set(
      inboxAlerts
        .filter((a) => !a.resolved && a.date === selectedDate)
        .map((a) => a.roomCode)
    );
  }, [inboxAlerts, selectedDate]);

  const todayFullDateLabel = useMemo(
    () => formatSpanishFullDate(todayIso),
    [todayIso]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA')
      ) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setSelectedDate((d) => addDays(d, -1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setSelectedDate((d) => addDays(d, 1));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const executePrintJob = useCallback(
    (config: PrintJobConfig) => {
      applyPrintCssVariables(printStyleOptions);
      setPrintModalOpen(false);
      setPrintJob(config);
      document.body.setAttribute('data-print-mode', 'custom');

      const cleanup = () => {
        document.body.removeAttribute('data-print-mode');
        setPrintJob(null);
      };
      window.addEventListener('afterprint', cleanup, { once: true });

      const readyPromise =
        typeof document !== 'undefined' && document.fonts?.ready
          ? document.fonts.ready.catch(() => undefined)
          : Promise.resolve();

      readyPromise.then(() => {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            window.print();
          });
        });
      });
    },
    [printStyleOptions]
  );

  const openPrintModal = useCallback((tab: PrintModalTab) => {
    setPrintModalTab(tab);
    setPrintModalOpen(true);
  }, []);

  const handlePrintBuilding = useCallback(
    (buildingId: BuildingId) => {
      executePrintJob({
        mode: 'buildings',
        buildingIds: [buildingId],
        pageBreak: false,
      });
    },
    [executePrintJob]
  );

  const executeDownloadImage = useCallback(
    async (config: PrintJobConfig) => {
      if (!timetable) return;
      await exportPrintJobAsImage({
        config,
        buildings: timetable.buildings,
        dateIso: timetable.date,
        subjectQuery,
        teacherQuery,
        styleOptions: printStyleOptions,
      });
    },
    [timetable, subjectQuery, teacherQuery, printStyleOptions]
  );

  const handleDownloadBuildingImage = useCallback(
    (buildingId: BuildingId) => {
      return executeDownloadImage({
        mode: 'buildings',
        buildingIds: [buildingId],
        pageBreak: false,
      });
    },
    [executeDownloadImage]
  );

  const handleDownloadActiveBuildingImage = useCallback(() => {
    if (!timetable) return;
    const buildingIds =
      activeBuilding === 'ALL'
        ? timetable.buildings.map((b) => b.id)
        : [activeBuilding];
    return executeDownloadImage({
      mode: 'buildings',
      buildingIds,
      pageBreak: buildingIds.length > 1,
    });
  }, [timetable, activeBuilding, executeDownloadImage]);

  const handleDownloadAllImage = useCallback(() => {
    if (!timetable) return;
    return executeDownloadImage({
      mode: 'buildings',
      buildingIds: timetable.buildings.map((b) => b.id),
      pageBreak: true,
    });
  }, [timetable, executeDownloadImage]);

  const weekDays = useMemo(() => {
    const monday = getMondayOfIso(selectedDate);
    const summaryMap = new Map(
      (timetable?.weekSummary ?? []).map((s) => [s.date, s])
    );
    const totalPossibleSlots = ALL_TARGET_ROOMS.length * TIME_SLOTS.length;
    return Array.from({ length: 6 }, (_, i) => {
      const iso = addDays(monday, i);
      const info = formatShortWeekDay(iso);
      const summary = summaryMap.get(iso);
      const pct =
        summary && totalPossibleSlots > 0
          ? Math.min(100, Math.round((summary.occupiedSlots / totalPossibleSlots) * 100))
          : 0;
      return {
        iso,
        ...info,
        occupiedSlots: summary?.occupiedSlots ?? null,
        activeRooms: summary?.activeRooms ?? null,
        pct,
      };
    });
  }, [selectedDate, timetable?.weekSummary]);

  const normalizedSubject = useMemo(
    () => normalizeSearchText(subjectQuery),
    [subjectQuery]
  );

  const normalizedTeacher = useMemo(
    () => normalizeSearchText(teacherQuery),
    [teacherQuery]
  );

  // Collect unique scheduled subject names & teachers for the selected day
  const { availableSubjects, availableTeachers } = useMemo(() => {
    if (!timetable) {
      return { availableSubjects: [] as string[], availableTeachers: [] as string[] };
    }
    const subjSet = new Set<string>();
    const teachSet = new Set<string>();
    for (const b of timetable.buildings) {
      for (const r of b.rooms) {
        for (const list of Object.values(r.slotDetails)) {
          for (const d of list) {
            if (d.subject && d.subject.trim().length > 0) {
              subjSet.add(d.subject.trim());
            }
            for (const t of d.teachers ?? []) {
              if (t.fullName && t.fullName.trim().length > 0) {
                teachSet.add(t.fullName.trim());
              }
            }
          }
        }
      }
    }
    return {
      availableSubjects: Array.from(subjSet).sort((a, b) => a.localeCompare(b, 'es')),
      availableTeachers: Array.from(teachSet).sort((a, b) => a.localeCompare(b, 'es')),
    };
  }, [timetable]);

  const filteredBuildings: BuildingSchedule[] = useMemo(() => {
    if (!timetable) return [];
    const normalizedQuery = normalizeSearchText(roomQuery);

    return timetable.buildings
      .filter((b) => activeBuilding === 'ALL' || b.id === activeBuilding)
      .map((b) => {
        const rooms = b.rooms.filter((r) => {
          if (
            normalizedQuery &&
            !normalizeSearchText(r.code).includes(normalizedQuery) &&
            !normalizeSearchText(r.longName).includes(normalizedQuery)
          ) {
            return false;
          }
          if (freeAtSlot !== null && r.occupiedSlots[freeAtSlot]) {
            return false;
          }
          if (normalizedSubject.length > 0) {
            const hasMatchingSubject = Object.values(r.slotDetails).some((list) =>
              list.some(
                (d) =>
                  normalizeSearchText(d.subject).includes(normalizedSubject) ||
                  normalizeSearchText(d.group).includes(normalizedSubject)
              )
            );
            if (!hasMatchingSubject) return false;
          }
          if (normalizedTeacher.length > 0) {
            const hasMatchingTeacher = Object.values(r.slotDetails).some((list) =>
              list.some((d) => detailMatchesTeacherQuery(d, normalizedTeacher))
            );
            if (!hasMatchingTeacher) return false;
          }
          return true;
        });

        const occupiedSlots = rooms.reduce(
          (acc, r) => acc + r.occupiedSlotCount,
          0
        );
        return {
          ...b,
          rooms,
          totalSlots: rooms.length * TIME_SLOTS.length,
          occupiedSlots,
        };
      })
      .filter((b) => b.rooms.length > 0);
  }, [
    timetable,
    activeBuilding,
    roomQuery,
    freeAtSlot,
    normalizedSubject,
    normalizedTeacher,
  ]);

  const searchMatchSummary = useMemo(() => {
    if (normalizedSubject.length === 0 && normalizedTeacher.length === 0) {
      return null;
    }
    let subjectSlots = 0;
    let teacherSlots = 0;
    let matchingRooms = 0;
    for (const b of filteredBuildings) {
      for (const r of b.rooms) {
        let roomHasHit = false;
        for (const list of Object.values(r.slotDetails)) {
          const subjHit =
            normalizedSubject.length > 0 &&
            list.some(
              (d) =>
                normalizeSearchText(d.subject).includes(normalizedSubject) ||
                normalizeSearchText(d.group).includes(normalizedSubject)
            );
          const teachHit =
            normalizedTeacher.length > 0 &&
            list.some((d) => detailMatchesTeacherQuery(d, normalizedTeacher));
          if (subjHit) {
            subjectSlots++;
            roomHasHit = true;
          }
          if (teachHit) {
            teacherSlots++;
            roomHasHit = true;
          }
        }
        if (roomHasHit) matchingRooms++;
      }
    }
    return { subjectSlots, teacherSlots, matchingRooms };
  }, [filteredBuildings, normalizedSubject, normalizedTeacher]);

  const totals = useMemo(() => {
    const roomCount = filteredBuildings.reduce(
      (acc, b) => acc + b.rooms.length,
      0
    );
    const occupiedSlots = filteredBuildings.reduce(
      (acc, b) => acc + b.occupiedSlots,
      0
    );
    const totalSlots = filteredBuildings.reduce(
      (acc, b) => acc + b.totalSlots,
      0
    );
    const pct = totalSlots > 0 ? Math.round((occupiedSlots / totalSlots) * 100) : 0;
    return { roomCount, occupiedSlots, totalSlots, pct };
  }, [filteredBuildings]);

  const fullDateLabel = useMemo(
    () => formatSpanishFullDate(selectedDate),
    [selectedDate]
  );

  return (
    <>
      <div className="screen-app-shell min-h-screen flex flex-col bg-[#f3f5f8] text-slate-900">
        {/* Strict 3-Zone Top Bar */}
        <header className="no-print sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200/90">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
            {/* Zone 1: Single-line Brand Wordmark */}
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                setActiveBuilding('ALL');
                setRoomQuery('');
                setSubjectQuery('');
                setTeacherQuery('');
                setFreeAtSlot(null);
              }}
              className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            >
              Ingeniería 306
            </a>

            {/* Zone 2: 5 concise single-line section links */}
            <nav
              aria-label="Navegación por secciones"
              className="hidden md:flex items-center gap-6 text-sm font-medium"
            >
              {BUILDING_GROUPS.map((b) => {
                const active = activeBuilding === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() =>
                      setActiveBuilding((prev) => (prev === b.id ? 'ALL' : b.id))
                    }
                    className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'border-red-600 text-slate-950 font-semibold'
                        : 'border-transparent text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {b.isSpecial ? 'Especiales' : b.name}
                  </button>
                );
              })}
            </nav>

            {/* Zone 3: Download Image & Print Actions */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownloadAllImage}
                disabled={!timetable || isLoading}
                title="Descargar todos los edificios en imagen PNG"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ImageDown className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden sm:inline">Descargar imagen</span>
              </button>
              <button
                type="button"
                onClick={() => openPrintModal('buildings')}
                disabled={!timetable || isLoading}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimir</span>
              </button>
            </div>
          </div>
        </header>

      {/* Main Workspace */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 flex flex-col lg:flex-row items-start gap-6">
        {/* Mobile Calendar Toggle */}
        <div className="no-print w-full lg:hidden flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setMobileCalendarOpen((v) => !v)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg cursor-pointer shrink-0"
          >
            <CalendarDays className="w-4 h-4 text-slate-500" />
            <span>
              {mobileCalendarOpen
                ? 'Ocultar calendario'
                : 'Calendario y filtros'}
            </span>
          </button>

          <div className="flex items-center gap-1 overflow-x-auto">
            {(['ALL', 'A', 'B', 'C', 'G', 'ESPECIALES'] as const).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveBuilding(id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                  activeBuilding === id
                    ? 'bg-red-600 text-white'
                    : 'bg-white border border-slate-200 text-slate-600'
                }`}
              >
                {id === 'ALL'
                  ? 'Todos'
                  : id === 'ESPECIALES'
                  ? 'Especiales'
                  : `Edif. ${id}`}
              </button>
            ))}
          </div>
        </div>

        {/* Intuitive Calendar & Filters Sidebar */}
        <div
          className={`no-print w-full lg:w-auto ${
            mobileCalendarOpen ? 'block' : 'hidden lg:block'
          }`}
        >
          <CalendarSidebar
            selectedDate={selectedDate}
            todayIso={todayIso}
            onSelectDate={(iso) => {
              setSelectedDate(iso);
              setMobileCalendarOpen(false);
            }}
            roomQuery={roomQuery}
            onRoomQueryChange={setRoomQuery}
            freeAtSlot={freeAtSlot}
            onFreeAtSlotChange={setFreeAtSlot}
            currentSlotIndex={currentSlotIndex}
            autoRefresh={autoRefresh}
            onToggleAutoRefresh={() => setAutoRefresh((v) => !v)}
            onManualRefresh={handleManualSync}
            isLoading={isLoading}
            fetchedAt={timetable?.fetchedAt ?? null}
            lastImportTimestamp={timetable?.lastImportTimestamp ?? null}
            bookingAlertsEnabled={alertPrefs.enabled}
            onToggleBookingAlerts={() =>
              handleUpdateAlertPrefs({ enabled: !alertPrefs.enabled })
            }
            bookingAlertSound={alertPrefs.soundEnabled}
            onToggleBookingAlertSound={() =>
              handleUpdateAlertPrefs({ soundEnabled: !alertPrefs.soundEnabled })
            }
            onTestBookingSound={() => handleTestBookingSound()}
            desktopNotificationsSupported={desktopPermission !== 'unsupported'}
            desktopNotificationPermission={desktopPermission}
            desktopNotificationsEnabled={alertPrefs.desktopEnabled}
            onToggleDesktopNotifications={() => {
              void handleToggleDesktopNotifications();
            }}
            inboxTotalCount={inboxAlerts.length}
            inboxPendingCount={pendingInboxCount}
            onOpenInbox={() => setInboxModalOpen(true)}
          />
        </div>

        {/* Main Content Viewport */}
        <main className="flex-1 min-w-0 w-full space-y-5">
          {/* Architectural Deep-Slate Date Hero & Week Strip */}
          <section className="no-print bg-slate-900 text-white rounded-2xl p-5 sm:p-6 shadow-[0_6px_24px_rgba(15,23,42,0.12)] space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs text-slate-400 tracking-wide">
                  {SCHOOL_INFO.university} · {SCHOOL_INFO.name} · Centro{' '}
                  {SCHOOL_INFO.centerCode}
                </p>
                <h1 className="text-2xl sm:text-[28px] font-bold text-white tracking-tight mt-1 [text-wrap:balance]">
                  {fullDateLabel}
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setInboxModalOpen(true)}
                  title="Abrir buzón de nuevas reservas y configurar sonido"
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                    pendingInboxCount > 0
                      ? 'bg-purple-600 hover:bg-purple-700 text-white border-purple-500'
                      : 'text-slate-200 bg-white/10 hover:bg-white/15 border-white/10'
                  }`}
                >
                  <Inbox className="w-3.5 h-3.5" />
                  <span>
                    {pendingInboxCount > 0
                      ? `Buzón (${pendingInboxCount})`
                      : 'Buzón'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleManualSync}
                  disabled={isLoading}
                  title="Sincronizar ahora con ehu.webuntis.com"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`}
                  />
                  <span>{isLoading ? 'Actualizando...' : 'Actualizar'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate((d) => addDays(d, -1))}
                  aria-label="Día anterior"
                  title="Día anterior (Flecha izquierda)"
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/10 hover:bg-white/15 border border-white/10 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">Anterior</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(todayIso)}
                  className="px-3.5 py-1.5 text-xs font-medium text-slate-900 bg-white hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Hoy
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate((d) => addDays(d, 1))}
                  aria-label="Día siguiente"
                  title="Día siguiente (Flecha derecha)"
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/10 hover:bg-white/15 border border-white/10 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span className="hidden sm:inline">Siguiente</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Interactive Monday-Saturday Week Strip with Crimson Occupancy Bars */}
            <div
              role="tablist"
              aria-label="Días de la semana"
              className="grid grid-cols-3 sm:grid-cols-6 gap-2"
            >
              {weekDays.map((day) => {
                const isSelected = day.iso === selectedDate;
                const isToday = day.iso === todayIso;
                return (
                  <button
                    key={day.iso}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setSelectedDate(day.iso)}
                    className={`px-3 py-2.5 rounded-xl text-left transition-all cursor-pointer border ${
                      isSelected
                        ? 'bg-white text-slate-900 border-white shadow-sm'
                        : 'bg-white/[0.06] text-slate-200 border-white/10 hover:bg-white/[0.11]'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="text-xs font-semibold">
                        {day.shortDay}{' '}
                        <span className="font-mono tabular-nums">
                          {day.dayNum}
                        </span>
                      </span>
                      {isToday && (
                        <span
                          className={`text-[10px] font-semibold ${
                            isSelected ? 'text-red-600' : 'text-red-400'
                          }`}
                        >
                          Hoy
                        </span>
                      )}
                    </div>
                    <div
                      className={`text-[11px] font-mono tabular-nums mt-0.5 truncate ${
                        isSelected ? 'text-slate-500' : 'text-slate-400'
                      }`}
                    >
                      {day.activeRooms !== null
                        ? `${day.activeRooms} activos`
                        : '—'}
                    </div>
                    <div
                      className={`mt-2 h-1 w-full rounded-full overflow-hidden ${
                        isSelected ? 'bg-slate-200' : 'bg-white/15'
                      }`}
                    >
                      <div
                        className="h-full bg-red-600 rounded-full transition-all duration-300"
                        style={{ width: `${day.pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Quiet Unboxed Summary & Legend */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-white/10 text-xs text-slate-300">
              <div className="flex flex-wrap items-center gap-2 tabular-nums">
                <span className="font-semibold text-white">
                  {totals.roomCount}{' '}
                  {totals.roomCount === 1
                    ? 'espacio visible'
                    : 'espacios visibles'}
                </span>
                <span className="text-white/30" aria-hidden="true">
                  ·
                </span>
                <span>{totals.occupiedSlots} franjas ocupadas</span>
                <span className="text-white/30" aria-hidden="true">
                  ·
                </span>
                <span>{totals.pct}% ocupación diaria</span>
                {timetable && (
                  <>
                    <span className="text-white/30" aria-hidden="true">
                      ·
                    </span>
                    {timetable.syncedRooms === timetable.totalRooms &&
                    !timetable.staleFallback &&
                    !errorMsg ? (
                      <span className="inline-flex items-center gap-1 text-emerald-300 font-mono">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {timetable.syncedRooms}/{timetable.totalRooms} WebUntis{' '}
                        {formatSyncTime(timetable.fetchedAt)}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-300 font-mono">
                        <AlertCircle className="w-3.5 h-3.5" />
                        {timetable.syncedRooms}/{timetable.totalRooms} WebUntis{' '}
                        {formatSyncTime(timetable.fetchedAt)}
                      </span>
                    )}
                  </>
                )}
                {inboxAlerts.length > 0 && (
                  <>
                    <span className="text-white/30" aria-hidden="true">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() => setInboxModalOpen(true)}
                      className="inline-flex items-center gap-1 text-purple-300 hover:text-purple-200 font-medium underline-offset-2 hover:underline cursor-pointer"
                    >
                      <Inbox className="w-3.5 h-3.5" />
                      <span>
                        {pendingInboxCount > 0
                          ? `${pendingInboxCount} ${
                              pendingInboxCount === 1
                                ? 'pendiente en buzón'
                                : 'pendientes en buzón'
                            }`
                          : `${inboxAlerts.length} ${
                              inboxAlerts.length === 1
                                ? 'entrada en buzón'
                                : 'entradas en buzón'
                            }`}
                      </span>
                    </button>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-4">
                {normalizedSubject.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
                    <span className="inline-block w-3.5 h-3 rounded-[2px] bg-emerald-600 ring-1 ring-emerald-400/60" />
                    Asignatura buscada
                  </span>
                )}
                {normalizedTeacher.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-blue-300 font-medium">
                    <span className="inline-block w-3.5 h-3 rounded-[2px] bg-blue-600 ring-1 ring-blue-400/60" />
                    Profesorado buscado
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 text-slate-200">
                  <span className="inline-flex items-center rounded-[2px] overflow-hidden ring-1 ring-white/40">
                    <span className="inline-block w-2.5 h-3 bg-purple-300" />
                    <span className="inline-block w-2.5 h-3 bg-purple-600 border-l border-white/80" />
                    <span className="inline-block w-2.5 h-3 bg-purple-900 border-l border-white/80" />
                  </span>
                  Clases (cambio de tono = nueva clase)
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-200">
                  <span className="inline-block w-3.5 h-3 rounded-[2px] bg-white border border-slate-400" />
                  Libre
                </span>
              </div>
            </div>
          </section>

          {/* Dedicated Dual Search Bar: Subject (green) & Faculty/Teacher (blue) */}
          <section
            aria-label="Buscadores por asignatura y profesorado"
            className="no-print bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.04)] p-4 space-y-3"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Subject Search */}
              <div className="relative min-w-0">
                <BookOpen
                  className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${
                    normalizedSubject.length > 0
                      ? 'text-emerald-600'
                      : 'text-slate-400'
                  }`}
                />
                <input
                  type="text"
                  list="asignaturas-del-dia"
                  value={subjectQuery}
                  onChange={(e) => setSubjectQuery(e.target.value)}
                  placeholder="Buscar por asignatura o actividad (marca en verde)..."
                  aria-label="Buscar por nombre de asignatura"
                  className={`w-full pl-9 pr-9 py-2 text-sm text-slate-900 placeholder:text-slate-400 rounded-xl border transition-colors focus:outline-none focus:ring-2 ${
                    normalizedSubject.length > 0
                      ? 'bg-emerald-50/40 border-emerald-300 focus:ring-emerald-600 focus:border-transparent'
                      : 'bg-slate-50 border-slate-200 focus:bg-white focus:ring-emerald-600 focus:border-transparent'
                  }`}
                />
                <datalist id="asignaturas-del-dia">
                  {availableSubjects.map((subj) => (
                    <option key={subj} value={subj} />
                  ))}
                </datalist>
                {subjectQuery && (
                  <button
                    type="button"
                    onClick={() => setSubjectQuery('')}
                    aria-label="Quitar búsqueda de asignatura"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Teacher Search */}
              <div className="relative min-w-0">
                <User
                  className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${
                    normalizedTeacher.length > 0
                      ? 'text-blue-600'
                      : 'text-slate-400'
                  }`}
                />
                <input
                  type="text"
                  list="profesorado-del-dia"
                  value={teacherQuery}
                  onChange={(e) => setTeacherQuery(e.target.value)}
                  placeholder="Buscar por profesorado o código (ej. Apellido, código)..."
                  aria-label="Buscar por profesorado"
                  className={`w-full pl-9 pr-9 py-2 text-sm text-slate-900 placeholder:text-slate-400 rounded-xl border transition-colors focus:outline-none focus:ring-2 ${
                    normalizedTeacher.length > 0
                      ? 'bg-blue-50/40 border-blue-300 focus:ring-blue-600 focus:border-transparent'
                      : 'bg-slate-50 border-slate-200 focus:bg-white focus:ring-blue-600 focus:border-transparent'
                  }`}
                />
                <datalist id="profesorado-del-dia">
                  {availableTeachers.map((teacherName) => (
                    <option key={teacherName} value={teacherName} />
                  ))}
                </datalist>
                {teacherQuery && (
                  <button
                    type="button"
                    onClick={() => setTeacherQuery('')}
                    aria-label="Quitar búsqueda de profesorado"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {searchMatchSummary && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs tabular-nums">
                <div className="flex flex-wrap items-center gap-3">
                  {normalizedSubject.length > 0 && (
                    <span className="text-emerald-800 font-medium">
                      Asignatura: {searchMatchSummary.subjectSlots}{' '}
                      {searchMatchSummary.subjectSlots === 1
                        ? 'franja en verde'
                        : 'franjas en verde'}
                    </span>
                  )}
                  {normalizedTeacher.length > 0 && (
                    <span className="text-blue-800 font-medium">
                      Profesorado: {searchMatchSummary.teacherSlots}{' '}
                      {searchMatchSummary.teacherSlots === 1
                        ? 'franja en azul'
                        : 'franjas en azul'}
                    </span>
                  )}
                  <span className="text-slate-500">
                    · {searchMatchSummary.matchingRooms}{' '}
                    {searchMatchSummary.matchingRooms === 1
                      ? 'aula coincidente'
                      : 'aulas coincidentes'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSubjectQuery('');
                    setTeacherQuery('');
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Quitar filtros
                </button>
              </div>
            )}
          </section>

          {/* Clean Workspace Section Switcher + Custom Print Actions */}
          <div className="no-print flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 p-1 bg-white border border-slate-200/90 rounded-xl overflow-x-auto max-w-full">
              <button
                type="button"
                onClick={() => setActiveBuilding('ALL')}
                className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeBuilding === 'ALL'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                Todos ({ALL_TARGET_ROOMS.length})
              </button>
              {BUILDING_GROUPS.map((b) => {
                const active = activeBuilding === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setActiveBuilding(b.id)}
                    className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-red-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    {b.name}{' '}
                    <span
                      className={`font-mono tabular-nums ${
                        active ? 'text-red-100' : 'text-slate-400'
                      }`}
                    >
                      ({b.rooms.length})
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleDownloadActiveBuildingImage}
                disabled={!timetable || isLoading}
                title={
                  activeBuilding === 'ALL'
                    ? 'Descargar todos los edificios visibles en imagen PNG'
                    : 'Descargar el edificio actual en imagen PNG'
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
              >
                <ImageDown className="w-3.5 h-3.5 text-slate-600" />
                <span>
                  {activeBuilding === 'ALL'
                    ? 'Imagen (todos)'
                    : `Imagen (${
                        BUILDING_GROUPS.find((b) => b.id === activeBuilding)
                          ?.shortName ?? 'bloque'
                      })`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => openPrintModal('buildings')}
                disabled={!timetable || isLoading}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5 text-slate-500" />
                <span>Imprimir varios bloques</span>
              </button>
              <button
                type="button"
                onClick={() => openPrintModal('summary')}
                disabled={!timetable || isLoading}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500" />
                <span>Sumario de aulas</span>
              </button>
              <button
                type="button"
                onClick={() => openPrintModal('style')}
                disabled={!timetable || isLoading}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
                <span>Formato impresión</span>
              </button>
              <div
                role="group"
                aria-label="Orientación rápida"
                className="inline-flex items-center p-0.5 bg-white border border-slate-200/90 rounded-xl"
              >
                <button
                  type="button"
                  onClick={() =>
                    setPrintStyleOptions((prev) => ({
                      ...prev,
                      orientation: 'landscape',
                    }))
                  }
                  title="Imprimir y descargar en formato horizontal"
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    printStyleOptions.orientation === 'landscape'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="inline-block w-3 h-2 border-[1.5px] border-current rounded-[2px]"
                  />
                  <span>Horizontal</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPrintStyleOptions((prev) => ({
                      ...prev,
                      orientation: 'portrait',
                    }))
                  }
                  title="Imprimir y descargar en formato vertical"
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    printStyleOptions.orientation === 'portrait'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="inline-block w-2 h-3 border-[1.5px] border-current rounded-[2px]"
                  />
                  <span>Vertical</span>
                </button>
              </div>
            </div>
          </div>

          {/* Error State */}
          {errorMsg && (
            <div
              role="alert"
              className="no-print bg-white border border-red-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Error de sincronización con WebUntis
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">{errorMsg}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => fetchTimetable(selectedDate, true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reintentar</span>
              </button>
            </div>
          )}

          {/* Loading Skeleton */}
          {isLoading && !timetable && (
            <div className="no-print space-y-5" aria-busy="true">
              {BUILDING_GROUPS.map((g) => (
                <div
                  key={g.id}
                  className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
                >
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <div className="space-y-1.5">
                      <div className="h-4 w-48 bg-slate-200 rounded animate-pulse" />
                      <div className="h-2 w-32 bg-slate-100 rounded animate-pulse" />
                    </div>
                    <div className="h-8 w-36 bg-slate-100 rounded-lg animate-pulse" />
                  </div>
                  <div className="p-4 space-y-2">
                    {Array.from({ length: Math.min(g.rooms.length, 6) }).map(
                      (_, idx) => (
                        <div
                          key={idx}
                          className="h-6 w-full bg-slate-100 rounded animate-pulse"
                        />
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Populated Grids */}
          {timetable && filteredBuildings.length > 0 && (
            <div
              className={`space-y-6 transition-opacity duration-150 ${
                isLoading ? 'opacity-65' : 'opacity-100'
              }`}
            >
              {filteredBuildings.map((building) => (
                <TimetableGrid
                  key={building.id}
                  building={building}
                  dateIso={timetable.date}
                  currentSlotIndex={currentSlotIndex}
                  highlightedSlotIndex={freeAtSlot}
                  subjectQuery={subjectQuery}
                  teacherQuery={teacherQuery}
                  onSelectSubject={setSubjectQuery}
                  onSelectTeacher={setTeacherQuery}
                  onPrintBuilding={handlePrintBuilding}
                  onDownloadImage={handleDownloadBuildingImage}
                  newAlertRoomCodes={pendingAlertRoomCodes}
                  highlightedRoomCode={highlightedRoomCode}
                  onRoomAlertInspect={handleMarkRoomAlertsRead}
                />
              ))}
            </div>
          )}

          {/* Empty Filter State */}
          {timetable && !isLoading && filteredBuildings.length === 0 && (
            <div className="no-print bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-900">
                No hay espacios que coincidan con los filtros activos
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Prueba con otro código de aula, asignatura, profesor o cambia la
                franja horaria para ver los {ALL_TARGET_ROOMS.length} espacios
                del centro.
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setActiveBuilding('ALL');
                    setRoomQuery('');
                    setSubjectQuery('');
                    setTeacherQuery('');
                    setFreeAtSlot(null);
                  }}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                >
                  Restablecer filtros
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Quiet Institutional Footer */}
      <footer className="no-print border-t border-slate-200/90 bg-white mt-8">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span>
            {SCHOOL_INFO.university} · {SCHOOL_INFO.name} (Centro{' '}
            {SCHOOL_INFO.centerCode})
          </span>
          <span>
            Sincronización en vivo con ehu.webuntis.com · Impresión{' '}
            {printStyleOptions.paperSize === 'letter'
              ? 'Carta'
              : printStyleOptions.paperSize}{' '}
            {printStyleOptions.orientation === 'landscape'
              ? 'horizontal'
              : 'vertical'}
          </span>
        </div>
      </footer>
      </div>

      {/* Print Center Modal (Multi-block, Custom Classroom Summary & Print Format) */}
      {timetable && (
        <PrintCenterModal
          isOpen={printModalOpen}
          onClose={() => setPrintModalOpen(false)}
          buildings={timetable.buildings}
          dateIso={timetable.date}
          initialTab={printModalTab}
          styleOptions={printStyleOptions}
          onStyleOptionsChange={setPrintStyleOptions}
          subjectQuery={subjectQuery}
          teacherQuery={teacherQuery}
          onExecutePrint={executePrintJob}
          onDownloadImage={(cfg) => {
            setPrintModalOpen(false);
            void executeDownloadImage(cfg);
          }}
        />
      )}

      {/* Dedicated Configured Print Sheet */}
      {timetable && (
        <PrintSheet
          config={printJob}
          buildings={timetable.buildings}
          dateIso={timetable.date}
          subjectQuery={subjectQuery}
          teacherQuery={teacherQuery}
          styleOptions={printStyleOptions}
        />
      )}

      {/* Floating Live Toast for Newly Detected Reservations */}
      <BookingAlertToast
        alerts={activeToastAlerts}
        onDismissAlert={(id) =>
          setActiveToastAlerts((prev) => prev.filter((a) => a.id !== id))
        }
        onDismissAll={() => setActiveToastAlerts([])}
        onJumpToRoom={handleJumpToAlertRoom}
        onToggleResolve={handleToggleResolveAlert}
        onOpenInbox={() => {
          setActiveToastAlerts([]);
          setInboxModalOpen(true);
        }}
      />

      {/* New Bookings Inbox & Sound Settings Modal */}
      <BookingInboxModal
        isOpen={inboxModalOpen}
        todayLabel={todayFullDateLabel}
        alerts={inboxAlerts}
        alertPrefs={alertPrefs}
        onUpdateAlertPrefs={handleUpdateAlertPrefs}
        onTestSound={handleTestBookingSound}
        onClose={() => setInboxModalOpen(false)}
        onJumpToRoom={handleJumpToAlertRoom}
        onToggleResolve={handleToggleResolveAlert}
        onDeleteEntry={handleDeleteInboxEntry}
        onDeleteResolved={handleDeleteResolvedAlerts}
        onResolveAll={handleResolveAllAlerts}
      />
    </>
  );
}
