import { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Eye,
  FileSpreadsheet,
  ImageDown,
  Layers,
  Printer,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import {
  type BuildingId,
  type BuildingSchedule,
} from '../shared/rooms';
import { formatWebUntisHeaderDate, normalizeSearchText } from '../utils/dateUtils';
import {
  DEFAULT_PRINT_STYLE_OPTIONS,
  GRID_BORDER_COLORS,
  MARGIN_PRESETS,
  PRINT_FONT_OPTIONS,
  getFontOption,
  type PrintGridBorder,
  type PrintMarginPreset,
  type PrintPaperSize,
  type PrintStyleOptions,
} from '../utils/printOptions';
import { PrintDocumentContent } from './PrintSheet';

export type PrintJobConfig =
  | {
      mode: 'buildings';
      buildingIds: BuildingId[];
      pageBreak: boolean;
    }
  | {
      mode: 'custom-summary';
      roomCodes: string[];
    };

export type PrintModalTab = 'buildings' | 'summary' | 'style';

interface PrintCenterModalProps {
  isOpen: boolean;
  onClose: () => void;
  buildings: BuildingSchedule[];
  dateIso: string;
  initialTab?: PrintModalTab;
  styleOptions: PrintStyleOptions;
  onStyleOptionsChange: (next: PrintStyleOptions) => void;
  subjectQuery?: string;
  teacherQuery?: string;
  onExecutePrint: (config: PrintJobConfig) => void;
  onDownloadImage: (config: PrintJobConfig) => void;
}

const FONT_SIZE_PRESETS = [
  { label: 'Pequeña', value: 8 },
  { label: 'Normal', value: 9.5 },
  { label: 'Grande', value: 11.5 },
  { label: 'Muy grande', value: 13.5 },
] as const;

const CELL_HEIGHT_PRESETS = [
  { label: 'Compacto', value: 16 },
  { label: 'Estándar', value: 22 },
  { label: 'Amplio', value: 30 },
  { label: 'Extra', value: 40 },
] as const;

const SCALE_PRESETS = [75, 90, 100, 115] as const;

type PreviewZoom = '65' | '80' | '100' | '120';

const PREVIEW_ZOOM_OPTIONS: ReadonlyArray<{
  id: PreviewZoom;
  label: string;
  className: string;
}> = [
  { id: '65', label: '65%', className: 'print-preview-zoom-65' },
  { id: '80', label: '80%', className: 'print-preview-zoom-80' },
  { id: '100', label: '100%', className: 'print-preview-zoom-100' },
  { id: '120', label: '120%', className: 'print-preview-zoom-120' },
];

export function PrintCenterModal({
  isOpen,
  onClose,
  buildings,
  dateIso,
  initialTab = 'buildings',
  styleOptions,
  onStyleOptionsChange,
  subjectQuery = '',
  teacherQuery = '',
  onExecutePrint,
  onDownloadImage,
}: PrintCenterModalProps) {
  const [activeTab, setActiveTab] = useState<PrintModalTab>(initialTab);
  const [lastContentTab, setLastContentTab] = useState<'buildings' | 'summary'>(
    initialTab === 'summary' ? 'summary' : 'buildings'
  );
  const [selectedBuildings, setSelectedBuildings] = useState<BuildingId[]>(() =>
    buildings.map((b) => b.id)
  );
  const [pageBreak, setPageBreak] = useState(true);
  const [previewZoom, setPreviewZoom] = useState<PreviewZoom>('65');
  const [previewBuildingFilter, setPreviewBuildingFilter] = useState<
    BuildingId | 'ALL_SELECTED'
  >('ALL_SELECTED');

  const [selectedRooms, setSelectedRooms] = useState<Set<string>>(
    () => new Set<string>()
  );
  const [roomSearch, setRoomSearch] = useState('');

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      if (initialTab === 'buildings' || initialTab === 'summary') {
        setLastContentTab(initialTab);
      }
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const allRoomCodes = useMemo(
    () => buildings.flatMap((b) => b.rooms.map((r) => r.code)),
    [buildings]
  );

  const normalizedRoomSearch = useMemo(
    () => normalizeSearchText(roomSearch),
    [roomSearch]
  );

  const filteredModalBuildings = useMemo(() => {
    if (!normalizedRoomSearch) return buildings;
    return buildings
      .map((b) => ({
        ...b,
        rooms: b.rooms.filter(
          (r) =>
            normalizeSearchText(r.code).includes(normalizedRoomSearch) ||
            normalizeSearchText(r.longName).includes(normalizedRoomSearch) ||
            normalizeSearchText(b.name).includes(normalizedRoomSearch)
        ),
      }))
      .filter((b) => b.rooms.length > 0);
  }, [buildings, normalizedRoomSearch]);

  const orderedSelectedBuildingIds = useMemo(
    () =>
      buildings
        .map((b) => b.id)
        .filter((id) => selectedBuildings.includes(id)),
    [buildings, selectedBuildings]
  );

  const orderedSelectedRoomCodes = useMemo(
    () => allRoomCodes.filter((c) => selectedRooms.has(c)),
    [allRoomCodes, selectedRooms]
  );

  useEffect(() => {
    if (
      previewBuildingFilter !== 'ALL_SELECTED' &&
      !orderedSelectedBuildingIds.includes(previewBuildingFilter)
    ) {
      setPreviewBuildingFilter('ALL_SELECTED');
    }
  }, [orderedSelectedBuildingIds, previewBuildingFilter]);

  const previewConfig = useMemo<PrintJobConfig | null>(() => {
    if (lastContentTab === 'buildings') {
      const buildingIds =
        previewBuildingFilter !== 'ALL_SELECTED' &&
        orderedSelectedBuildingIds.includes(previewBuildingFilter)
          ? [previewBuildingFilter]
          : orderedSelectedBuildingIds;
      if (buildingIds.length === 0) return null;
      return {
        mode: 'buildings',
        buildingIds,
        pageBreak,
      };
    }

    if (orderedSelectedRoomCodes.length === 0) return null;
    return {
      mode: 'custom-summary',
      roomCodes: orderedSelectedRoomCodes,
    };
  }, [
    lastContentTab,
    orderedSelectedBuildingIds,
    orderedSelectedRoomCodes,
    pageBreak,
    previewBuildingFilter,
  ]);

  if (!isOpen) return null;

  const activeFontOption = getFontOption(styleOptions.fontId);
  const dateHeader = formatWebUntisHeaderDate(dateIso);

  const switchTab = (tab: PrintModalTab) => {
    setActiveTab(tab);
    if (tab === 'buildings' || tab === 'summary') {
      setLastContentTab(tab);
    }
  };

  const toggleBuilding = (id: BuildingId) => {
    setSelectedBuildings((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleRoom = (code: string) => {
    setSelectedRooms((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const toggleWholeBuildingRooms = (building: BuildingSchedule) => {
    const codes = building.rooms.map((r) => r.code);
    const allSelected = codes.every((c) => selectedRooms.has(c));
    setSelectedRooms((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const c of codes) next.delete(c);
      } else {
        for (const c of codes) next.add(c);
      }
      return next;
    });
  };

  const selectOccupiedRoomsOnly = () => {
    const next = new Set<string>();
    for (const b of buildings) {
      for (const r of b.rooms) {
        if (r.occupiedSlotCount > 0) next.add(r.code);
      }
    }
    setSelectedRooms(next);
  };

  const handlePrintBuildings = () => {
    if (selectedBuildings.length === 0) return;
    onExecutePrint({
      mode: 'buildings',
      buildingIds: orderedSelectedBuildingIds,
      pageBreak,
    });
  };

  const handlePrintSummary = () => {
    if (selectedRooms.size === 0) return;
    onExecutePrint({
      mode: 'custom-summary',
      roomCodes: orderedSelectedRoomCodes,
    });
  };

  const handleDownloadBuildings = () => {
    if (selectedBuildings.length === 0) return;
    onDownloadImage({
      mode: 'buildings',
      buildingIds: orderedSelectedBuildingIds,
      pageBreak,
    });
  };

  const handleDownloadSummary = () => {
    if (selectedRooms.size === 0) return;
    onDownloadImage({
      mode: 'custom-summary',
      roomCodes: orderedSelectedRoomCodes,
    });
  };

  const effectivePrintTarget =
    activeTab === 'style' ? lastContentTab : activeTab;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="print-center-title"
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-h-[92vh] flex flex-col overflow-hidden transition-[max-width] duration-200 ${
          activeTab === 'style' ? 'max-w-6xl' : 'max-w-3xl'
        }`}
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div>
            <h2
              id="print-center-title"
              className="text-base font-bold text-slate-900 tracking-tight"
            >
              Centro de impresión y descarga · {dateHeader}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Elige bloques o aulas concretas y personaliza tipografía, tamaño de
              letra y altura de los cuadros antes de imprimir o descargar en PNG.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar centro de impresión"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3 Mode Tabs */}
        <div className="px-6 pt-3.5 pb-3 border-b border-slate-100 bg-slate-50/70">
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-200/70 rounded-xl">
            <button
              type="button"
              onClick={() => switchTab('buildings')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'buildings'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>Varios bloques</span>
            </button>
            <button
              type="button"
              onClick={() => switchTab('summary')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'summary'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              <span>Sumario ({selectedRooms.size})</span>
            </button>
            <button
              type="button"
              onClick={() => switchTab('style')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'style'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>Formato y tamaño</span>
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {activeTab === 'buildings' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600">
                  Marca los edificios o apartados que deseas incluir en el mismo
                  documento de impresión:
                </p>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedBuildings(buildings.map((b) => b.id))
                    }
                    className="font-medium text-slate-700 hover:text-slate-950 underline-offset-2 hover:underline cursor-pointer"
                  >
                    Seleccionar todos
                  </button>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedBuildings([])}
                    className="font-medium text-slate-500 hover:text-slate-800 underline-offset-2 hover:underline cursor-pointer"
                  >
                    Ninguno
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {buildings.map((b) => {
                  const checked = selectedBuildings.includes(b.id);
                  const pct =
                    b.totalSlots > 0
                      ? Math.round((b.occupiedSlots / b.totalSlots) * 100)
                      : 0;
                  return (
                    <div
                      key={b.id}
                      className={`w-full px-4 py-3 rounded-xl border flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 transition-colors ${
                        checked
                          ? 'bg-zinc-100/80 border-zinc-400 text-slate-900'
                          : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleBuilding(b.id)}
                        className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                      >
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-zinc-900 shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900">
                            {b.name}
                          </div>
                          <div className="text-xs text-slate-500 truncate">
                            {b.subtitle} · {b.rooms.length}{' '}
                            {b.isSpecial ? 'espacios' : 'aulas'}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-3 shrink-0 ml-auto">
                        <div className="w-20 h-1.5 bg-slate-200 rounded-full overflow-hidden hidden sm:block">
                          <div
                            className="h-full bg-zinc-800 rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="text-xs font-mono tabular-nums text-slate-600 w-10 text-right">
                          {pct}%
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onDownloadImage({
                              mode: 'buildings',
                              buildingIds: [b.id],
                              pageBreak: false,
                            })
                          }
                          title={`Descargar ${b.name} como imagen PNG`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 hover:border-slate-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <ImageDown className="w-3.5 h-3.5 text-slate-600" />
                          <span>Imagen</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <label className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100 cursor-pointer">
                <div>
                  <span className="text-xs font-medium text-slate-800 block">
                    Un bloque por página{' '}
                    {styleOptions.paperSize === 'letter'
                      ? 'Carta'
                      : styleOptions.paperSize}{' '}
                    {styleOptions.orientation === 'portrait'
                      ? 'vertical'
                      : 'horizontal'}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Desactívalo si prefieres agrupar bloques pequeños en la misma
                    hoja.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={pageBreak}
                  onChange={(e) => setPageBreak(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-zinc-900 accent-zinc-900 focus:ring-zinc-800 cursor-pointer"
                />
              </label>
            </div>
          )}

          {activeTab === 'summary' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600">
                  Marca las aulas que deseas reunir en un único cuadrante de
                  impresión (08:00–20:30):
                </p>
                {selectedRooms.size > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setLastContentTab('summary');
                      setActiveTab('style');
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 hover:text-zinc-950 underline-offset-2 hover:underline cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Ver vista previa del cuadrante</span>
                  </button>
                )}
              </div>

              {/* Summary Controls Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={roomSearch}
                    onChange={(e) => setRoomSearch(e.target.value)}
                    placeholder="Filtrar aulas para seleccionar (ej. P0B, P3C, MAGNA...)"
                    className="w-full pl-8 pr-8 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-800 focus:border-transparent"
                  />
                  {roomSearch && (
                    <button
                      type="button"
                      onClick={() => setRoomSearch('')}
                      aria-label="Borrar filtro de aulas"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedRooms(new Set(allRoomCodes))}
                    className="px-2.5 py-1.5 font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Todas ({allRoomCodes.length})
                  </button>
                  <button
                    type="button"
                    onClick={selectOccupiedRoomsOnly}
                    className="px-2.5 py-1.5 font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Solo ocupadas
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedRooms(new Set())}
                    className="px-2.5 py-1.5 font-medium text-slate-500 hover:text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Limpiar
                  </button>
                </div>
              </div>

              {/* Grouped Classroom Checklist */}
              <div className="space-y-4">
                {filteredModalBuildings.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-6">
                    No se encontraron aulas con ese criterio de búsqueda.
                  </p>
                ) : (
                  filteredModalBuildings.map((b) => {
                    const codes = b.rooms.map((r) => r.code);
                    const selectedInBuilding = codes.filter((c) =>
                      selectedRooms.has(c)
                    ).length;
                    const allInBuildingSelected =
                      codes.length > 0 && selectedInBuilding === codes.length;

                    return (
                      <div
                        key={b.id}
                        className="border border-slate-200 rounded-xl overflow-hidden"
                      >
                        <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                          <div className="text-xs font-semibold text-slate-800 tabular-nums">
                            {b.name}{' '}
                            <span className="font-mono font-normal text-slate-500">
                              ({selectedInBuilding}/{codes.length})
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => toggleWholeBuildingRooms(b)}
                            className="text-[11px] font-medium text-zinc-700 hover:text-zinc-950 cursor-pointer whitespace-nowrap"
                          >
                            {allInBuildingSelected
                              ? 'Quitar bloque'
                              : 'Marcar bloque'}
                          </button>
                        </div>

                        <div className="p-2.5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
                          {b.rooms.map((room) => {
                            const checked = selectedRooms.has(room.code);
                            return (
                              <button
                                key={room.code}
                                type="button"
                                onClick={() => toggleRoom(room.code)}
                                title={`${room.code} · ${room.occupiedSlotCount} franjas ocupadas`}
                                className={`px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
                                  checked
                                    ? 'bg-zinc-100 border-zinc-500 text-slate-900'
                                    : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-600'
                                }`}
                              >
                                <span className="inline-flex items-center gap-1.5 min-w-0">
                                  {checked ? (
                                    <CheckSquare className="w-3.5 h-3.5 text-zinc-900 shrink-0" />
                                  ) : (
                                    <Square className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                                  )}
                                  <span className="font-mono text-[11px] truncate">
                                    {room.code}
                                  </span>
                                </span>
                                {room.occupiedSlotCount > 0 && (
                                  <span className="font-mono tabular-nums text-[10px] text-zinc-700 shrink-0">
                                    {room.occupiedSlotCount}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {activeTab === 'style' && (
            <div className="grid grid-cols-1 lg:grid-cols-[350px_1fr] gap-5 items-start">
              {/* Left Column: Complete Real Print Configuration */}
              <div className="space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Configuración de página y formato
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onStyleOptionsChange(DEFAULT_PRINT_STYLE_OPTIONS)
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Restablecer</span>
                  </button>
                </div>

                {/* Page Setup: Orientation, Paper Size, Margins */}
                <div className="bg-slate-50/80 border border-slate-200/80 rounded-xl p-3 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-800">
                    Papel, orientación y márgenes
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onStyleOptionsChange({
                          ...styleOptions,
                          orientation: 'landscape',
                        })
                      }
                      className={`px-2.5 py-1.5 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer ${
                        styleOptions.orientation === 'landscape'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Horizontal (Apaisado)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onStyleOptionsChange({
                          ...styleOptions,
                          orientation: 'portrait',
                        })
                      }
                      className={`px-2.5 py-1.5 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer ${
                        styleOptions.orientation === 'portrait'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Vertical (Retrato)
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="print-paper-size"
                        className="block text-[11px] text-slate-600 mb-1"
                      >
                        Tamaño de papel
                      </label>
                      <select
                        id="print-paper-size"
                        value={styleOptions.paperSize}
                        onChange={(e) =>
                          onStyleOptionsChange({
                            ...styleOptions,
                            paperSize: e.target.value as PrintPaperSize,
                          })
                        }
                        className="w-full text-[11px] font-medium text-slate-800 bg-white border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-zinc-800 cursor-pointer"
                      >
                        <option value="A4">A4</option>
                        <option value="A3">A3 (Gran formato)</option>
                        <option value="letter">Carta (Letter)</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="print-margin-preset"
                        className="block text-[11px] text-slate-600 mb-1"
                      >
                        Márgenes
                      </label>
                      <select
                        id="print-margin-preset"
                        value={styleOptions.marginPreset}
                        onChange={(e) =>
                          onStyleOptionsChange({
                            ...styleOptions,
                            marginPreset: e.target.value as PrintMarginPreset,
                          })
                        }
                        className="w-full text-[11px] font-medium text-slate-800 bg-white border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-zinc-800 cursor-pointer"
                      >
                        {(
                          Object.entries(MARGIN_PRESETS) as Array<
                            [PrintMarginPreset, { label: string }]
                          >
                        ).map(([key, val]) => (
                          <option key={key} value={key}>
                            {val.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Scale Percentage */}
                <div className="bg-slate-50/80 border border-slate-200/80 rounded-xl p-3 space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <label
                      htmlFor="print-scale-slider"
                      className="text-xs font-semibold text-slate-800"
                    >
                      Escala de impresión
                    </label>
                    <span className="font-mono tabular-nums text-xs font-semibold text-zinc-900">
                      {styleOptions.scalePct}%
                    </span>
                  </div>
                  <input
                    id="print-scale-slider"
                    type="range"
                    min={60}
                    max={130}
                    step={5}
                    value={styleOptions.scalePct}
                    onChange={(e) =>
                      onStyleOptionsChange({
                        ...styleOptions,
                        scalePct: Number(e.target.value),
                      })
                    }
                    className="w-full accent-zinc-900 cursor-pointer"
                  />
                  <div className="grid grid-cols-4 gap-1">
                    {SCALE_PRESETS.map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() =>
                          onStyleOptionsChange({
                            ...styleOptions,
                            scalePct: pct,
                          })
                        }
                        className={`px-1 py-1 text-[11px] font-mono font-medium rounded-md transition-colors cursor-pointer ${
                          styleOptions.scalePct === pct
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>

                {/* Font Family Selector */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-800 block">
                    Formato de letra
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5">
                    {PRINT_FONT_OPTIONS.map((font) => {
                      const active = styleOptions.fontId === font.id;
                      return (
                        <button
                          key={font.id}
                          type="button"
                          onClick={() =>
                            onStyleOptionsChange({
                              ...styleOptions,
                              fontId: font.id,
                            })
                          }
                          className={`px-3 py-1.5 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                            active
                              ? 'bg-zinc-100 border-zinc-500 ring-1 ring-zinc-300'
                              : 'bg-white border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div
                              className={`text-xs font-semibold text-slate-900 ${font.previewClass}`}
                            >
                              {font.label}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {font.description}
                            </div>
                          </div>
                          <span
                            className={`text-xs text-slate-600 tabular-nums shrink-0 ${font.previewClass}`}
                          >
                            Aa 306
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Font Size */}
                <div className="bg-slate-50/80 border border-slate-200/80 rounded-xl p-3 space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <label
                      htmlFor="print-font-size-slider"
                      className="text-xs font-semibold text-slate-800"
                    >
                      Tamaño de la letra
                    </label>
                    <span className="font-mono tabular-nums text-xs font-semibold text-zinc-900">
                      {styleOptions.fontSizePt} pt
                    </span>
                  </div>

                  <input
                    id="print-font-size-slider"
                    type="range"
                    min={7}
                    max={15}
                    step={0.5}
                    value={styleOptions.fontSizePt}
                    onChange={(e) =>
                      onStyleOptionsChange({
                        ...styleOptions,
                        fontSizePt: Number(e.target.value),
                      })
                    }
                    className="w-full accent-zinc-900 cursor-pointer"
                  />

                  <div className="grid grid-cols-4 gap-1">
                    {FONT_SIZE_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          onStyleOptionsChange({
                            ...styleOptions,
                            fontSizePt: preset.value,
                          })
                        }
                        className={`px-1 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          styleOptions.fontSizePt === preset.value
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Cell / Square Size */}
                <div className="bg-slate-50/80 border border-slate-200/80 rounded-xl p-3 space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <label
                      htmlFor="print-cell-height-slider"
                      className="text-xs font-semibold text-slate-800"
                    >
                      Tamaño de los cuadros
                    </label>
                    <span className="font-mono tabular-nums text-xs font-semibold text-zinc-900">
                      {styleOptions.cellHeightPx} px
                    </span>
                  </div>

                  <input
                    id="print-cell-height-slider"
                    type="range"
                    min={12}
                    max={48}
                    step={2}
                    value={styleOptions.cellHeightPx}
                    onChange={(e) =>
                      onStyleOptionsChange({
                        ...styleOptions,
                        cellHeightPx: Number(e.target.value),
                      })
                    }
                    className="w-full accent-zinc-900 cursor-pointer"
                  />

                  <div className="grid grid-cols-4 gap-1">
                    {CELL_HEIGHT_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          onStyleOptionsChange({
                            ...styleOptions,
                            cellHeightPx: preset.value,
                          })
                        }
                        className={`px-1 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          styleOptions.cellHeightPx === preset.value
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Room Column Width Control */}
                <div className="bg-slate-50/80 border border-slate-200/80 rounded-xl p-3 space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <label
                      htmlFor="print-room-col-slider"
                      className="text-xs font-semibold text-slate-800"
                    >
                      Ancho columna de aulas
                    </label>
                    <span className="font-mono tabular-nums text-xs font-semibold text-slate-700">
                      {styleOptions.roomColWidthPx} px
                    </span>
                  </div>
                  <input
                    id="print-room-col-slider"
                    type="range"
                    min={85}
                    max={230}
                    step={5}
                    value={styleOptions.roomColWidthPx}
                    onChange={(e) =>
                      onStyleOptionsChange({
                        ...styleOptions,
                        roomColWidthPx: Number(e.target.value),
                      })
                    }
                    className="w-full accent-zinc-900 cursor-pointer"
                  />
                </div>

                {/* Color Mode, Borders & Visible Elements */}
                <div className="bg-slate-50/80 border border-slate-200/80 rounded-xl p-3 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-800">
                    Color, bordes y elementos
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onStyleOptionsChange({
                          ...styleOptions,
                          colorMode: 'color',
                        })
                      }
                      className={`px-2.5 py-1.5 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer ${
                        styleOptions.colorMode === 'color'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      A color
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onStyleOptionsChange({
                          ...styleOptions,
                          colorMode: 'grayscale',
                        })
                      }
                      className={`px-2.5 py-1.5 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer ${
                        styleOptions.colorMode === 'grayscale'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Blanco y negro
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1">
                    {(
                      Object.entries(GRID_BORDER_COLORS) as Array<
                        [PrintGridBorder, { label: string }]
                      >
                    ).map(([key, val]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() =>
                          onStyleOptionsChange({
                            ...styleOptions,
                            gridBorder: key,
                          })
                        }
                        className={`px-2 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                          styleOptions.gridBorder === key
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        Borde {val.label.toLowerCase()}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1.5 pt-1 border-t border-slate-200/70">
                    <label className="flex items-center justify-between gap-2 text-[11px] text-slate-700 cursor-pointer">
                      <span>Mostrar cabecera y fecha</span>
                      <input
                        type="checkbox"
                        checked={styleOptions.showHeader}
                        onChange={(e) =>
                          onStyleOptionsChange({
                            ...styleOptions,
                            showHeader: e.target.checked,
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-zinc-900 accent-zinc-900 focus:ring-zinc-800 cursor-pointer"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 text-[11px] text-slate-700 cursor-pointer">
                      <span>Mostrar leyenda inferior</span>
                      <input
                        type="checkbox"
                        checked={styleOptions.showLegend}
                        onChange={(e) =>
                          onStyleOptionsChange({
                            ...styleOptions,
                            showLegend: e.target.checked,
                          })
                        }
                        className="h-3.5 w-3.5 rounded border-slate-300 text-zinc-900 accent-zinc-900 focus:ring-zinc-800 cursor-pointer"
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* Right Column: Live Faithful A4 Preview of the Selected Print Zone */}
              <div className="min-w-0 flex flex-col space-y-2.5">
                {/* Preview Toolbar: Zone Switcher + Optional Block Filter + Zoom */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <Eye className="w-3.5 h-3.5 text-zinc-800" />
                      <span>Vista previa real</span>
                    </span>

                    <div className="inline-flex items-center p-0.5 bg-slate-200/80 rounded-lg text-[11px] font-medium">
                      <button
                        type="button"
                        onClick={() => setLastContentTab('buildings')}
                        className={`px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          lastContentTab === 'buildings'
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Bloques ({orderedSelectedBuildingIds.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setLastContentTab('summary')}
                        className={`px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          lastContentTab === 'summary'
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Sumario ({orderedSelectedRoomCodes.length})
                      </button>
                    </div>

                    {lastContentTab === 'buildings' &&
                      orderedSelectedBuildingIds.length > 1 && (
                        <select
                          aria-label="Filtrar bloque en vista previa"
                          value={previewBuildingFilter}
                          onChange={(e) =>
                            setPreviewBuildingFilter(
                              e.target.value as BuildingId | 'ALL_SELECTED'
                            )
                          }
                          className="text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-zinc-800 cursor-pointer"
                        >
                          <option value="ALL_SELECTED">
                            Todos los seleccionados (
                            {orderedSelectedBuildingIds.length})
                          </option>
                          {buildings
                            .filter((b) =>
                              orderedSelectedBuildingIds.includes(b.id)
                            )
                            .map((b) => (
                              <option key={b.id} value={b.id}>
                                Solo {b.name}
                              </option>
                            ))}
                        </select>
                      )}
                  </div>

                  {/* Zoom Controls */}
                  <div
                    role="group"
                    aria-label="Zoom de la vista previa"
                    className="inline-flex items-center gap-0.5 bg-white border border-slate-200 rounded-lg p-0.5"
                  >
                    {PREVIEW_ZOOM_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPreviewZoom(opt.id)}
                        className={`px-2 py-0.5 text-[11px] font-mono tabular-nums rounded-md transition-colors cursor-pointer ${
                          previewZoom === opt.id
                            ? 'bg-slate-900 text-white font-semibold'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Paper Preview Desk */}
                <div className="bg-slate-200/75 border border-slate-300/80 rounded-xl p-4 overflow-auto max-h-[58vh] lg:max-h-[62vh]">
                  {previewConfig ? (
                    <div
                      className={`print-preview-stage inline-block min-w-full ${
                        PREVIEW_ZOOM_OPTIONS.find((z) => z.id === previewZoom)
                          ?.className ?? 'print-preview-zoom-65'
                      }`}
                    >
                      <PrintDocumentContent
                        config={previewConfig}
                        buildings={buildings}
                        dateIso={dateIso}
                        subjectQuery={subjectQuery}
                        teacherQuery={teacherQuery}
                        styleOptions={styleOptions}
                        isPreview
                      />
                    </div>
                  ) : (
                    <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
                      <p className="text-sm font-semibold text-slate-900">
                        {lastContentTab === 'buildings'
                          ? 'No hay bloques seleccionados para previsualizar'
                          : 'No hay aulas seleccionadas para el sumario'}
                      </p>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto">
                        {lastContentTab === 'buildings'
                          ? 'Marca al menos un edificio o apartado para ver exactamente cómo quedará al imprimir.'
                          : 'Selecciona las aulas que deseas incluir en el sumario para ver la hoja de impresión en directo.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => switchTab(lastContentTab)}
                        className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                      >
                        {lastContentTab === 'buildings'
                          ? 'Elegir bloques'
                          : 'Elegir aulas'}
                      </button>
                    </div>
                  )}
                </div>

                <p className="text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2 px-0.5">
                  <span>
                    Papel, escala, tipografía y cuadros se aplican al imprimir y
                    al exportar a PDF/PNG.
                  </span>
                  <span className="font-mono tabular-nums text-slate-600">
                    {styleOptions.paperSize === 'letter'
                      ? 'Carta'
                      : styleOptions.paperSize}{' '}
                    {styleOptions.orientation === 'landscape'
                      ? 'horiz.'
                      : 'vert.'}{' '}
                    · {styleOptions.scalePct}% · {activeFontOption.label}
                  </span>
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
            {effectivePrintTarget === 'buildings' ? (
              <span className="font-medium text-slate-800">
                {activeTab === 'style' && previewConfig?.mode === 'buildings'
                  ? `${previewConfig.buildingIds.length} ${
                      previewConfig.buildingIds.length === 1
                        ? 'bloque en vista previa'
                        : 'bloques en vista previa'
                    }`
                  : `${selectedBuildings.length} ${
                      selectedBuildings.length === 1
                        ? 'bloque seleccionado'
                        : 'bloques seleccionados'
                    }`}
              </span>
            ) : (
              <span className="font-medium text-slate-800">
                {selectedRooms.size}{' '}
                {selectedRooms.size === 1
                  ? 'aula seleccionada'
                  : 'aulas seleccionadas'}
              </span>
            )}
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={() => switchTab('style')}
              className="text-slate-600 hover:text-slate-900 underline-offset-2 hover:underline cursor-pointer"
            >
              {styleOptions.paperSize === 'letter'
                ? 'Carta'
                : styleOptions.paperSize}{' '}
              {styleOptions.orientation === 'landscape' ? 'horiz.' : 'vert.'} ·{' '}
              {styleOptions.scalePct}% · {activeFontOption.label} ·{' '}
              {styleOptions.fontSizePt}pt · {styleOptions.cellHeightPx}px
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            {activeTab === 'style' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (previewConfig) onDownloadImage(previewConfig);
                  }}
                  disabled={!previewConfig}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ImageDown className="w-3.5 h-3.5 text-slate-600" />
                  <span>Descargar PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (previewConfig) onExecutePrint(previewConfig);
                  }}
                  disabled={!previewConfig}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>
                    {!previewConfig
                      ? 'Selecciona zona para imprimir'
                      : previewConfig.mode === 'custom-summary'
                        ? `Imprimir sumario (${previewConfig.roomCodes.length})`
                        : previewConfig.buildingIds.length === 1
                          ? `Imprimir ${
                              buildings.find(
                                (b) => b.id === previewConfig.buildingIds[0]
                              )?.name ?? '1 bloque'
                            }`
                          : `Imprimir ${previewConfig.buildingIds.length} bloques`}
                  </span>
                </button>
              </>
            ) : effectivePrintTarget === 'buildings' ? (
              <>
                <button
                  type="button"
                  onClick={handleDownloadBuildings}
                  disabled={selectedBuildings.length === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ImageDown className="w-3.5 h-3.5 text-slate-600" />
                  <span>Descargar PNG</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintBuildings}
                  disabled={selectedBuildings.length === 0}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>
                    Imprimir{' '}
                    {selectedBuildings.length === 1
                      ? '1 bloque'
                      : `${selectedBuildings.length} bloques`}
                  </span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleDownloadSummary}
                  disabled={selectedRooms.size === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ImageDown className="w-3.5 h-3.5 text-slate-600" />
                  <span>Descargar PNG</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintSummary}
                  disabled={selectedRooms.size === 0}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimir sumario ({selectedRooms.size})</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
