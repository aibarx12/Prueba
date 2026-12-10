import {
  SCHOOL_INFO,
  TIME_SLOTS,
  type BuildingSchedule,
  type PeriodDetail,
  type RoomDaySchedule,
} from '../shared/rooms';
import { formatWebUntisHeaderDate, normalizeSearchText } from '../utils/dateUtils';
import {
  DEFAULT_PRINT_STYLE_OPTIONS,
  type PrintStyleOptions,
} from '../utils/printOptions';
import {
  CLASS_TONE_CSS_CLASS,
  computeRoomSlotVisuals,
  type SlotVisualMeta,
} from '../utils/slotTones';
import type { PrintJobConfig } from './PrintCenterModal';

interface PrintSheetProps {
  config: PrintJobConfig | null;
  buildings: BuildingSchedule[];
  dateIso: string;
  subjectQuery: string;
  teacherQuery: string;
  styleOptions?: PrintStyleOptions;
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

interface PrintDocumentContentProps extends PrintSheetProps {
  isPreview?: boolean;
}

export function PrintDocumentContent({
  config,
  buildings,
  dateIso,
  subjectQuery,
  teacherQuery,
  styleOptions = DEFAULT_PRINT_STYLE_OPTIONS,
  isPreview = false,
}: PrintDocumentContentProps) {
  if (!config) return null;

  const dateHeader = formatWebUntisHeaderDate(dateIso);
  const normalizedSubject = normalizeSearchText(subjectQuery);
  const normalizedTeacher = normalizeSearchText(teacherQuery);
  const paperLabel = `${styleOptions.paperSize === 'letter' ? 'Carta' : styleOptions.paperSize} ${
    styleOptions.orientation === 'landscape' ? 'horizontal' : 'vertical'
  } · ${styleOptions.scalePct}%`;

  const renderSlotClass = (
    room: RoomDaySchedule,
    slotIdx: number,
    visual: SlotVisualMeta
  ): string => {
    if (!visual.occupied) return 'timetable-slot-free';
    const details = room.slotDetails[slotIdx] ?? [];
    const subjMatch =
      normalizedSubject.length > 0 &&
      details.some((d) => detailMatchesSubject(d, normalizedSubject));
    const teachMatch =
      normalizedTeacher.length > 0 &&
      details.some((d) => detailMatchesTeacher(d, normalizedTeacher));

    const boundaryClass = visual.hasLeftClassBoundary
      ? 'timetable-class-boundary'
      : '';

    if (subjMatch) return `timetable-slot-subject-match ${boundaryClass}`.trim();
    if (teachMatch) return `timetable-slot-teacher-match ${boundaryClass}`.trim();
    return `${CLASS_TONE_CSS_CLASS[visual.toneIndex]} ${boundaryClass}`.trim();
  };

  if (config.mode === 'buildings') {
    const targetBuildings = buildings.filter((b) =>
      config.buildingIds.includes(b.id)
    );

    if (targetBuildings.length === 0) return null;

    const renderBuildingSection = (
      building: BuildingSchedule,
      idx: number
    ) => {
      const isLast = idx === targetBuildings.length - 1;
      return (
        <section
          key={building.id}
          data-building-id={building.id}
          className={`print-sheet-section ${
            !isPreview && config.pageBreak && !isLast
              ? 'print-page-break'
              : !isLast
                ? 'mb-7'
                : ''
          }`}
        >
          {styleOptions.showHeader && (
            <div className="mb-2 pb-1.5 border-b border-slate-400 flex items-baseline justify-between gap-4">
              <div>
                <h2 className="print-sheet-title font-bold text-slate-900">
                  {SCHOOL_INFO.university} · {SCHOOL_INFO.name} (Centro{' '}
                  {SCHOOL_INFO.centerCode}) — {building.name}
                </h2>
                <p className="print-sheet-subtitle text-slate-600">
                  {building.subtitle} · {building.rooms.length}{' '}
                  {building.isSpecial ? 'espacios' : 'aulas'} · Fuente:
                  ehu.webuntis.com
                </p>
              </div>
              <div className="print-sheet-title text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                {dateHeader}
              </div>
            </div>
          )}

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
                  className="text-center font-semibold text-slate-700 tabular-nums"
                >
                  {dateHeader}
                </th>
              </tr>
              <tr className="bg-slate-50">
                {TIME_SLOTS.map((slot) => (
                  <th
                    key={slot.index}
                    className="text-center tabular-nums leading-[1.15]"
                  >
                    <span className="block">{slot.hourStr}</span>
                    <span className="block">{slot.minStr}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {building.rooms.map((room) => {
                const slotVisuals = computeRoomSlotVisuals(room);
                return (
                  <tr key={room.code}>
                    <th
                      scope="row"
                      className={`timetable-room-col text-left tabular-nums font-medium text-slate-800 whitespace-nowrap ${
                        building.isSpecial ? 'timetable-room-col-wide' : ''
                      }`}
                    >
                      {room.code}
                    </th>
                    {TIME_SLOTS.map((slot) => (
                      <td
                        key={slot.index}
                        className={`print-slot-cell ${renderSlotClass(
                          room,
                          slot.index,
                          slotVisuals[slot.index]
                        )}`}
                      />
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>

          {styleOptions.showLegend && (
            <div className="print-sheet-subtitle mt-2 flex items-center justify-between text-slate-600">
              <div className="flex items-center gap-4">
                {normalizedSubject && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block w-3.5 h-3 border border-emerald-700 timetable-slot-subject-match" />
                    Asignatura: {subjectQuery}
                  </span>
                )}
                {normalizedTeacher && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block w-3.5 h-3 border border-blue-700 timetable-slot-teacher-match" />
                    Profesorado: {teacherQuery}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-flex items-center border border-slate-400 overflow-hidden">
                    <span className="inline-block w-2.5 h-3 timetable-slot-tone-0" />
                    <span className="inline-block w-2.5 h-3 border-l border-white timetable-slot-tone-1" />
                    <span className="inline-block w-2.5 h-3 border-l border-white timetable-slot-tone-2" />
                  </span>
                  Clases ocupadas (cambio de color = nueva clase)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-3.5 h-3 bg-white border border-slate-400" />
                  Franja libre
                </span>
              </div>
              <span className="tabular-nums">
                Horario 08:00–21:00 · Centro 306
              </span>
            </div>
          )}
        </section>
      );
    };

    if (isPreview) {
      if (config.pageBreak) {
        return (
          <div className="space-y-6">
            {targetBuildings.map((building, idx) => (
              <div key={building.id} className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 px-1 tabular-nums">
                  <span>
                    Página {idx + 1} de {targetBuildings.length} ·{' '}
                    {building.name}
                  </span>
                  <span>{paperLabel}</span>
                </div>
                <div className="print-preview-paper">
                  <div className="print-preview-paper-scaled">
                    {renderBuildingSection(building, idx)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        );
      }

      return (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 px-1 tabular-nums">
            <span>
              Vista continua · {targetBuildings.length}{' '}
              {targetBuildings.length === 1 ? 'bloque' : 'bloques'} sin salto de
              página
            </span>
            <span>{paperLabel}</span>
          </div>
          <div className="print-preview-paper">
            <div className="print-preview-paper-scaled">
              {targetBuildings.map((building, idx) =>
                renderBuildingSection(building, idx)
              )}
            </div>
          </div>
        </div>
      );
    }

    return (
      <>
        {targetBuildings.map((building, idx) =>
          renderBuildingSection(building, idx)
        )}
      </>
    );
  }

  // Custom Summary Mode: Unified Timetable Quadrant of Selected Rooms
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

  if (selectedEntries.length === 0) return null;

  const totalOccupiedSlots = selectedEntries.reduce(
    (acc, item) => acc + item.room.occupiedSlotCount,
    0
  );
  const totalPossibleSlots = selectedEntries.length * TIME_SLOTS.length;
  const avgPct =
    totalPossibleSlots > 0
      ? Math.round((totalOccupiedSlots / totalPossibleSlots) * 100)
      : 0;

  const summarySection = (
    <section className="print-sheet-section">
      {styleOptions.showHeader && (
        <div className="mb-2.5 pb-1.5 border-b border-slate-400 flex items-baseline justify-between gap-4">
          <div>
            <h2 className="print-sheet-title font-bold text-slate-900">
              {SCHOOL_INFO.university} · {SCHOOL_INFO.name} (Centro{' '}
              {SCHOOL_INFO.centerCode}) — Sumario de Aulas Seleccionadas
            </h2>
            <p className="print-sheet-subtitle text-slate-600">
              {selectedEntries.length}{' '}
              {selectedEntries.length === 1
                ? 'aula seleccionada'
                : 'aulas seleccionadas'}{' '}
              · {totalOccupiedSlots} franjas ocupadas ({avgPct}% ocupación media) ·
              Fuente: ehu.webuntis.com
            </p>
          </div>
          <div className="print-sheet-title text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
            {dateHeader}
          </div>
        </div>
      )}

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
              className="text-center font-semibold text-slate-700 tabular-nums"
            >
              {dateHeader}
            </th>
          </tr>
          <tr className="bg-slate-50">
            {TIME_SLOTS.map((slot) => (
              <th
                key={slot.index}
                className="text-center tabular-nums leading-[1.15]"
              >
                <span className="block">{slot.hourStr}</span>
                <span className="block">{slot.minStr}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {selectedEntries.map(({ buildingName, room }) => {
            const slotVisuals = computeRoomSlotVisuals(room);
            return (
              <tr key={room.code}>
                <th
                  scope="row"
                  className={`timetable-room-col text-left tabular-nums font-medium text-slate-800 whitespace-nowrap ${
                    hasSpecialRoom ? 'timetable-room-col-wide' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="truncate">{room.code}</span>
                    <span className="text-[0.8em] text-slate-500 font-normal shrink-0">
                      {buildingName}
                    </span>
                  </div>
                </th>
                {TIME_SLOTS.map((slot) => (
                  <td
                    key={slot.index}
                    className={`print-slot-cell ${renderSlotClass(
                      room,
                      slot.index,
                      slotVisuals[slot.index]
                    )}`}
                  />
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>

      {styleOptions.showLegend && (
        <div className="print-sheet-subtitle mt-2 flex items-center justify-between text-slate-600">
          <div className="flex items-center gap-4">
            {normalizedSubject && (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-3.5 h-3 border border-emerald-700 timetable-slot-subject-match" />
                Asignatura: {subjectQuery}
              </span>
            )}
            {normalizedTeacher && (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-3.5 h-3 border border-blue-700 timetable-slot-teacher-match" />
                Profesorado: {teacherQuery}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-flex items-center border border-slate-400 overflow-hidden">
                <span className="inline-block w-2.5 h-3 timetable-slot-tone-0" />
                <span className="inline-block w-2.5 h-3 border-l border-white timetable-slot-tone-1" />
                <span className="inline-block w-2.5 h-3 border-l border-white timetable-slot-tone-2" />
              </span>
              Clases ocupadas (cambio de color = nueva clase)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3.5 h-3 bg-white border border-slate-400" />
              Franja libre
            </span>
          </div>
          <span className="tabular-nums">Cuadrante personalizado · Centro 306</span>
        </div>
      )}
    </section>
  );

  if (isPreview) {
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 px-1 tabular-nums">
          <span>
            Cuadrante de aulas seleccionadas · {selectedEntries.length}{' '}
            {selectedEntries.length === 1 ? 'aula' : 'aulas'}
          </span>
          <span>{paperLabel}</span>
        </div>
        <div className="print-preview-paper">
          <div className="print-preview-paper-scaled">{summarySection}</div>
        </div>
      </div>
    );
  }

  return summarySection;
}

export function PrintSheet(props: PrintSheetProps) {
  if (!props.config) return null;
  return (
    <div className="print-sheet-root hidden">
      <PrintDocumentContent {...props} isPreview={false} />
    </div>
  );
}
