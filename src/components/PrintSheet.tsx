import {
  SCHOOL_INFO,
  TIME_SLOTS,
  type BuildingSchedule,
  type PeriodDetail,
  type RoomDaySchedule,
} from '../shared/rooms';
import { formatWebUntisHeaderDate, normalizeSearchText } from '../utils/dateUtils';
import type { PrintJobConfig } from './PrintCenterModal';

interface PrintSheetProps {
  config: PrintJobConfig | null;
  buildings: BuildingSchedule[];
  dateIso: string;
  subjectQuery: string;
  teacherQuery: string;
}

interface UniqueRoomBlock {
  startLabel: string;
  endLabel: string;
  subject: string;
  teacher: string;
  group: string;
  lessonType: string;
}

function detailMatchesTeacher(detail: PeriodDetail, normalizedTeacher: string): boolean {
  if (!normalizedTeacher) return false;
  if (normalizeSearchText(detail.teacher).includes(normalizedTeacher)) return true;
  if (normalizeSearchText(detail.reservedBy).includes(normalizedTeacher)) return true;
  return (detail.teachers ?? []).some(
    (t) =>
      normalizeSearchText(t.fullName).includes(normalizedTeacher) ||
      normalizeSearchText(t.code).includes(normalizedTeacher)
  );
}

function detailMatchesSubject(detail: PeriodDetail, normalizedSubject: string): boolean {
  if (!normalizedSubject) return false;
  return (
    normalizeSearchText(detail.subject).includes(normalizedSubject) ||
    normalizeSearchText(detail.group).includes(normalizedSubject)
  );
}

function extractRoomDailyBlocks(room: RoomDaySchedule): UniqueRoomBlock[] {
  const seen = new Map<string, UniqueRoomBlock>();
  for (const slot of TIME_SLOTS) {
    const details = room.slotDetails[slot.index] ?? [];
    for (const d of details) {
      const key = `${d.blockStartLabel}|${d.blockEndLabel}|${d.subject}|${d.teacher}|${d.group}`;
      if (!seen.has(key)) {
        seen.set(key, {
          startLabel: d.blockStartLabel,
          endLabel: d.blockEndLabel,
          subject: d.subject,
          teacher: d.teacher || d.reservedBy || '—',
          group: d.group,
          lessonType: d.lessonType,
        });
      }
    }
  }
  return Array.from(seen.values()).sort((a, b) =>
    a.startLabel.localeCompare(b.startLabel)
  );
}

export function PrintSheet({
  config,
  buildings,
  dateIso,
  subjectQuery,
  teacherQuery,
}: PrintSheetProps) {
  if (!config) return null;

  const dateHeader = formatWebUntisHeaderDate(dateIso);
  const normalizedSubject = normalizeSearchText(subjectQuery);
  const normalizedTeacher = normalizeSearchText(teacherQuery);

  const renderSlotClass = (room: RoomDaySchedule, slotIdx: number): string => {
    const occupied = room.occupiedSlots[slotIdx];
    if (!occupied) return 'timetable-slot-free';
    const details = room.slotDetails[slotIdx] ?? [];
    const subjMatch =
      normalizedSubject.length > 0 &&
      details.some((d) => detailMatchesSubject(d, normalizedSubject));
    const teachMatch =
      normalizedTeacher.length > 0 &&
      details.some((d) => detailMatchesTeacher(d, normalizedTeacher));

    if (subjMatch) return 'timetable-slot-subject-match';
    if (teachMatch) return 'timetable-slot-teacher-match';
    return 'timetable-slot-occupied';
  };

  if (config.mode === 'buildings') {
    const targetBuildings = buildings.filter((b) =>
      config.buildingIds.includes(b.id)
    );

    return (
      <div className="print-sheet-root hidden">
        {targetBuildings.map((building, idx) => {
          const isLast = idx === targetBuildings.length - 1;
          return (
            <section
              key={building.id}
              data-building-id={building.id}
              className={`print-sheet-section ${
                config.pageBreak && !isLast ? 'print-page-break' : 'mb-6'
              }`}
            >
              <div className="mb-2 pb-1.5 border-b border-slate-400 flex items-baseline justify-between gap-4">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    {SCHOOL_INFO.university} · {SCHOOL_INFO.name} (Centro{' '}
                    {SCHOOL_INFO.centerCode}) — {building.name}
                  </h2>
                  <p className="text-[10px] text-slate-600">
                    {building.subtitle} · {building.rooms.length}{' '}
                    {building.isSpecial ? 'espacios' : 'aulas'} · Fuente:
                    ehu.webuntis.com
                  </p>
                </div>
                <div className="text-right font-mono tabular-nums text-xs font-semibold text-slate-900">
                  {dateHeader}
                </div>
              </div>

              <table className="timetable-table w-full border-collapse table-fixed">
                <thead>
                  <tr className="bg-slate-50">
                    <th
                      rowSpan={2}
                      className={`timetable-room-col text-left font-semibold text-slate-700 ${
                        building.isSpecial ? 'timetable-room-col-wide' : ''
                      }`}
                    >
                      {building.isSpecial ? 'Espacios' : 'Aulas'}
                    </th>
                    <th
                      colSpan={TIME_SLOTS.length}
                      className="text-center font-semibold text-slate-700 font-mono tabular-nums"
                    >
                      {dateHeader}
                    </th>
                  </tr>
                  <tr className="bg-slate-50">
                    {TIME_SLOTS.map((slot) => (
                      <th
                        key={slot.index}
                        className="text-center font-mono tabular-nums leading-[1.15]"
                      >
                        <span className="block">{slot.hourStr}</span>
                        <span className="block">{slot.minStr}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {building.rooms.map((room) => (
                    <tr key={room.code}>
                      <th
                        scope="row"
                        className={`timetable-room-col text-left font-mono tabular-nums font-medium text-slate-800 whitespace-nowrap ${
                          building.isSpecial ? 'timetable-room-col-wide' : ''
                        }`}
                      >
                        {room.code}
                      </th>
                      {TIME_SLOTS.map((slot) => (
                        <td
                          key={slot.index}
                          className={`h-[18px] ${renderSlotClass(room, slot.index)}`}
                        />
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="mt-1.5 flex items-center justify-between text-[9px] text-slate-600">
                <div className="flex items-center gap-4">
                  {normalizedSubject && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block w-3 h-2.5 border border-emerald-700 timetable-slot-subject-match" />
                      Asignatura: {subjectQuery}
                    </span>
                  )}
                  {normalizedTeacher && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block w-3 h-2.5 border border-blue-700 timetable-slot-teacher-match" />
                      Profesorado: {teacherQuery}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block w-3 h-2.5 border border-red-700 timetable-slot-occupied" />
                    Franja ocupada
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block w-3 h-2.5 bg-white border border-slate-400" />
                    Franja libre
                  </span>
                </div>
                <span className="font-mono tabular-nums">
                  Horario 08:00–21:00 · Centro 306
                </span>
              </div>
            </section>
          );
        })}
      </div>
    );
  }

  // Custom Summary Mode: Unified Grid + Optional Detailed Breakdown of Selected Rooms
  const codeSet = new Set(config.roomCodes);
  const selectedEntries: Array<{ buildingName: string; room: RoomDaySchedule }> = [];
  let hasSpecialRoom = false;

  for (const b of buildings) {
    for (const r of b.rooms) {
      if (codeSet.has(r.code)) {
        selectedEntries.push({ buildingName: b.shortName, room: r });
        if (b.isSpecial) hasSpecialRoom = true;
      }
    }
  }

  const totalOccupiedSlots = selectedEntries.reduce(
    (acc, item) => acc + item.room.occupiedSlotCount,
    0
  );
  const totalPossibleSlots = selectedEntries.length * TIME_SLOTS.length;
  const avgPct =
    totalPossibleSlots > 0
      ? Math.round((totalOccupiedSlots / totalPossibleSlots) * 100)
      : 0;

  return (
    <div className="print-sheet-root hidden">
      <section className="print-sheet-section">
        <div className="mb-2.5 pb-1.5 border-b border-slate-400 flex items-baseline justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              {SCHOOL_INFO.university} · {SCHOOL_INFO.name} (Centro{' '}
              {SCHOOL_INFO.centerCode}) — Sumario de Aulas Seleccionadas
            </h2>
            <p className="text-[10px] text-slate-600">
              {selectedEntries.length}{' '}
              {selectedEntries.length === 1 ? 'aula seleccionada' : 'aulas seleccionadas'}{' '}
              · {totalOccupiedSlots} franjas ocupadas ({avgPct}% ocupación media) ·
              Fuente: ehu.webuntis.com
            </p>
          </div>
          <div className="text-right font-mono tabular-nums text-xs font-semibold text-slate-900">
            {dateHeader}
          </div>
        </div>

        {/* Unified Custom Matrix */}
        <table className="timetable-table w-full border-collapse table-fixed">
          <thead>
            <tr className="bg-slate-50">
              <th
                rowSpan={2}
                className={`timetable-room-col text-left font-semibold text-slate-700 ${
                  hasSpecialRoom ? 'timetable-room-col-wide' : ''
                }`}
              >
                Aula / Bloque
              </th>
              <th
                colSpan={TIME_SLOTS.length}
                className="text-center font-semibold text-slate-700 font-mono tabular-nums"
              >
                {dateHeader}
              </th>
            </tr>
            <tr className="bg-slate-50">
              {TIME_SLOTS.map((slot) => (
                <th
                  key={slot.index}
                  className="text-center font-mono tabular-nums leading-[1.15]"
                >
                  <span className="block">{slot.hourStr}</span>
                  <span className="block">{slot.minStr}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {selectedEntries.map(({ buildingName, room }) => (
              <tr key={room.code}>
                <th
                  scope="row"
                  className={`timetable-room-col text-left font-mono tabular-nums font-medium text-slate-800 whitespace-nowrap ${
                    hasSpecialRoom ? 'timetable-room-col-wide' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate">{room.code}</span>
                    <span className="text-[7.5px] text-slate-500 font-normal shrink-0">
                      {buildingName}
                    </span>
                  </div>
                </th>
                {TIME_SLOTS.map((slot) => (
                  <td
                    key={slot.index}
                    className={`h-[18px] ${renderSlotClass(room, slot.index)}`}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-1.5 flex items-center justify-between text-[9px] text-slate-600">
          <div className="flex items-center gap-4">
            {normalizedSubject && (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-3 h-2.5 border border-emerald-700 timetable-slot-subject-match" />
                Asignatura: {subjectQuery}
              </span>
            )}
            {normalizedTeacher && (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-3 h-2.5 border border-blue-700 timetable-slot-teacher-match" />
                Profesorado: {teacherQuery}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-2.5 border border-red-700 timetable-slot-occupied" />
              Franja ocupada
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-2.5 bg-white border border-slate-400" />
              Franja libre
            </span>
          </div>
          <span className="font-mono tabular-nums">
            Sumario personalizado · Centro 306
          </span>
        </div>

        {/* Optional Detailed Schedule Table per Selected Room */}
        {config.includeDetails && (
          <div className="mt-5 pt-3 border-t border-slate-300">
            <h3 className="text-xs font-bold text-slate-900 mb-2">
              Desglose horario de aulas seleccionadas ({dateHeader})
            </h3>
            <table className="w-full border-collapse text-[9px]">
              <thead>
                <tr className="bg-slate-100 text-slate-700">
                  <th className="border border-slate-300 px-2 py-1 text-left w-[120px]">
                    Aula
                  </th>
                  <th className="border border-slate-300 px-2 py-1 text-left w-[78px]">
                    Horario
                  </th>
                  <th className="border border-slate-300 px-2 py-1 text-left">
                    Asignatura / Actividad
                  </th>
                  <th className="border border-slate-300 px-2 py-1 text-left w-[170px]">
                    Profesorado / Responsable
                  </th>
                  <th className="border border-slate-300 px-2 py-1 text-left w-[190px]">
                    Grupo / Titulación
                  </th>
                </tr>
              </thead>
              <tbody>
                {selectedEntries.flatMap(({ buildingName, room }) => {
                  const blocks = extractRoomDailyBlocks(room);
                  if (blocks.length === 0) {
                    return [
                      <tr key={`${room.code}-free`}>
                        <td className="border border-slate-300 px-2 py-1 font-mono font-medium text-slate-800">
                          {room.code}{' '}
                          <span className="text-slate-400">({buildingName})</span>
                        </td>
                        <td
                          colSpan={4}
                          className="border border-slate-300 px-2 py-1 text-slate-500 italic"
                        >
                          Sin ocupación registrada en esta fecha (libre toda la jornada)
                        </td>
                      </tr>,
                    ];
                  }
                  return blocks.map((blk, i) => (
                    <tr key={`${room.code}-${blk.startLabel}-${i}`}>
                      <td className="border border-slate-300 px-2 py-1 font-mono font-medium text-slate-800">
                        {i === 0 ? (
                          <>
                            {room.code}{' '}
                            <span className="text-slate-400">({buildingName})</span>
                          </>
                        ) : (
                          ''
                        )}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {blk.startLabel}–{blk.endLabel}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-slate-900 font-medium">
                        {blk.subject}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-slate-700">
                        {blk.teacher}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-slate-600">
                        {blk.group || blk.lessonType}
                      </td>
                    </tr>
                  ));
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
