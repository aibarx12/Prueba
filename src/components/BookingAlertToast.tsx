import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BellRing,
  Check,
  CheckCheck,
  Clock,
  Inbox,
  MapPin,
  Play,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  SOUND_PRESET_OPTIONS,
  formatEntryDateTime,
  formatIsoShortDate,
  type BookingAlertPrefs,
  type BookingSoundPreset,
  type DetectedBookingAlert,
} from '../utils/bookingAlerts';

interface BookingAlertToastProps {
  alerts: DetectedBookingAlert[];
  onDismissAlert: (id: string) => void;
  onDismissAll: () => void;
  onJumpToRoom: (alert: DetectedBookingAlert) => void;
  onToggleResolve: (id: string) => void;
  onOpenInbox: () => void;
}

export function BookingAlertToast({
  alerts,
  onDismissAlert,
  onDismissAll,
  onJumpToRoom,
  onToggleResolve,
  onOpenInbox,
}: BookingAlertToastProps) {
  const visible = alerts.slice(0, 4);
  const hiddenCount = Math.max(0, alerts.length - visible.length);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Avisos de nuevas reservas en el buzón"
      className="no-print fixed bottom-4 right-4 z-50 w-[min(410px,calc(100vw-2rem))] pointer-events-none"
    >
      <AnimatePresence>
        {alerts.length > 0 && (
          <motion.section
            key="today-booking-toast"
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-auto bg-white border border-purple-200/90 rounded-2xl shadow-[0_14px_36px_rgba(15,23,42,0.16)] overflow-hidden"
          >
            {/* Header */}
            <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <BellRing className="w-4 h-4 text-purple-300 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-xs font-bold tracking-tight truncate">
                    {alerts.length === 1
                      ? 'Nueva reserva en el buzón'
                      : `${alerts.length} nuevas reservas en el buzón`}
                  </h3>
                  <p className="text-[11px] text-slate-300 font-mono tabular-nums">
                    Entrada {formatEntryDateTime(alerts[0].detectedAt)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onDismissAll}
                aria-label="Cerrar aviso"
                title="Cerrar aviso"
                className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Alert Items */}
            <ul className="divide-y divide-slate-100 max-h-[300px] overflow-y-auto">
              {visible.map((alert) => {
                const who = alert.teacher || alert.reservedBy;
                return (
                  <li
                    key={alert.id}
                    className="px-4 py-3 hover:bg-purple-50/40 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {alert.roomCode}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono font-semibold text-purple-700 tabular-nums">
                            {alert.startLabel}–{alert.endLabel}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-slate-800 leading-snug">
                          {alert.subject}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500">
                          <span>{alert.buildingName}</span>
                          {alert.group && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{alert.group}</span>
                            </>
                          )}
                          {who && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate max-w-[200px]">{who}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onJumpToRoom(alert)}
                          className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-purple-700 hover:bg-purple-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Ver aula
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleResolve(alert.id)}
                          title="Marcar como resuelta"
                          aria-label={`Marcar reserva en ${alert.roomCode} como resuelta`}
                          className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        {alerts.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onDismissAlert(alert.id)}
                            aria-label={`Descartar aviso de ${alert.roomCode}`}
                            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* Footer */}
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={onOpenInbox}
                className="inline-flex items-center gap-1.5 font-medium text-purple-700 hover:text-purple-900 cursor-pointer whitespace-nowrap"
              >
                <Inbox className="w-3.5 h-3.5" />
                <span>
                  {hiddenCount > 0
                    ? `Abrir buzón (+${hiddenCount} más)`
                    : 'Abrir buzón'}
                </span>
              </button>
              <button
                type="button"
                onClick={onDismissAll}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Ocultar
              </button>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}

type InboxFilter = 'all' | 'pending' | 'resolved';

interface BookingInboxModalProps {
  isOpen: boolean;
  todayLabel: string;
  alerts: DetectedBookingAlert[];
  alertPrefs: BookingAlertPrefs;
  onUpdateAlertPrefs: (patch: Partial<BookingAlertPrefs>) => void;
  onTestSound: (preset?: BookingSoundPreset, volume?: number) => void;
  onClose: () => void;
  onJumpToRoom: (alert: DetectedBookingAlert) => void;
  onToggleResolve: (id: string) => void;
  onDeleteEntry: (id: string) => void;
  onDeleteResolved: () => void;
  onResolveAll: () => void;
}

export function BookingInboxModal({
  isOpen,
  todayLabel,
  alerts,
  alertPrefs,
  onUpdateAlertPrefs,
  onTestSound,
  onClose,
  onJumpToRoom,
  onToggleResolve,
  onDeleteEntry,
  onDeleteResolved,
  onResolveAll,
}: BookingInboxModalProps) {
  const [filter, setFilter] = useState<InboxFilter>('all');

  const counts = useMemo(() => {
    let pending = 0;
    let resolved = 0;
    for (const a of alerts) {
      if (a.resolved) resolved++;
      else pending++;
    }
    return { all: alerts.length, pending, resolved };
  }, [alerts]);

  const filteredAlerts = useMemo(() => {
    if (filter === 'pending') return alerts.filter((a) => !a.resolved);
    if (filter === 'resolved') return alerts.filter((a) => a.resolved);
    return alerts;
  }, [alerts, filter]);

  if (!isOpen) return null;

  const volumePct = Math.round(alertPrefs.soundVolume * 100);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Buzón de nuevas reservas"
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-[0_20px_60px_rgba(15,23,42,0.22)] overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0 mt-0.5">
              <Inbox className="w-4 h-4 text-purple-300" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 tracking-tight">
                Buzón de nuevas reservas
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {todayLabel} ·{' '}
                {alertPrefs.enabled
                  ? 'Vigilando hoy cada 2 min'
                  : 'Avisos automáticos pausados'}{' '}
                · {counts.pending}{' '}
                {counts.pending === 1 ? 'pendiente' : 'pendientes'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar buzón"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sound Configuration Strip */}
        <div className="px-5 py-3.5 bg-slate-50/90 border-b border-slate-200/90 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              {alertPrefs.soundEnabled ? (
                <Volume2 className="w-4 h-4 text-purple-700 shrink-0" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-400 shrink-0" />
              )}
              <span>Sonido al recibir una nueva reserva</span>
            </div>

            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={alertPrefs.soundEnabled}
                  onChange={() =>
                    onUpdateAlertPrefs({
                      soundEnabled: !alertPrefs.soundEnabled,
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-purple-700 accent-purple-700 focus:ring-purple-700 cursor-pointer"
                />
                <span>{alertPrefs.soundEnabled ? 'Activado' : 'Silenciado'}</span>
              </label>

              <button
                type="button"
                onClick={() =>
                  onTestSound(alertPrefs.soundPreset, alertPrefs.soundVolume)
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-purple-700 hover:bg-purple-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>Probar sonido</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
            <div className="sm:col-span-7 flex flex-wrap items-center gap-1.5">
              {SOUND_PRESET_OPTIONS.map((opt) => {
                const active = alertPrefs.soundPreset === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={!alertPrefs.soundEnabled}
                    onClick={() => {
                      onUpdateAlertPrefs({ soundPreset: opt.id });
                      onTestSound(opt.id, alertPrefs.soundVolume);
                    }}
                    title={opt.description}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="sm:col-span-5 flex items-center gap-2.5">
              <label
                htmlFor="inbox-sound-volume"
                className="text-xs text-slate-600 whitespace-nowrap shrink-0"
              >
                Volumen
              </label>
              <input
                id="inbox-sound-volume"
                type="range"
                min={20}
                max={100}
                step={5}
                disabled={!alertPrefs.soundEnabled}
                value={volumePct}
                onChange={(e) =>
                  onUpdateAlertPrefs({
                    soundVolume: Number(e.target.value) / 100,
                  })
                }
                className="flex-1 accent-purple-700 cursor-pointer disabled:opacity-45"
              />
              <span className="text-xs font-mono tabular-nums text-slate-700 w-9 text-right shrink-0">
                {volumePct}%
              </span>
            </div>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="px-5 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Filtrar entradas del buzón"
            className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg"
          >
            {(
              [
                { id: 'all', label: 'Todas', count: counts.all },
                { id: 'pending', label: 'Pendientes', count: counts.pending },
                { id: 'resolved', label: 'Resueltas', count: counts.resolved },
              ] as const
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              );
            })}
          </div>

          {counts.resolved > 0 && (
            <button
              type="button"
              onClick={onDeleteResolved}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200/80 rounded-lg transition-colors whitespace-nowrap cursor-pointer tabular-nums"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Eliminar resueltas ({counts.resolved})</span>
            </button>
          )}
        </div>

        {/* Inbox Entries */}
        <div className="flex-1 overflow-y-auto">
          {filteredAlerts.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-2.5">
              <Inbox className="w-7 h-7 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-800">
                {alerts.length === 0
                  ? 'El buzón está vacío'
                  : filter === 'pending'
                  ? 'No hay reservas pendientes por revisar'
                  : 'No hay entradas resueltas'}
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                {alerts.length === 0
                  ? 'Solo se registran las nuevas aulas que se reserven en directo durante el día de hoy (no se avisa de reservas ya existentes de días anteriores). Cuando entre una nueva reserva, sonará el tono elegido y aparecerá aquí con su fecha y hora.'
                  : filter === 'pending'
                  ? 'Todas las reservas recibidas hoy están marcadas como resueltas. Puedes eliminarlas con «Eliminar resueltas».'
                  : 'Marca cualquier entrada como resuelta para poder archivarla o eliminarla del buzón.'}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {filteredAlerts.map((alert) => {
                const who = alert.teacher || alert.reservedBy;
                return (
                  <li
                    key={alert.id}
                    className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 transition-colors ${
                      alert.resolved
                        ? 'bg-slate-50/60'
                        : 'bg-white hover:bg-purple-50/30'
                    }`}
                  >
                    <div className="min-w-0 space-y-1.5">
                      {/* Entry arrival date & time + resolution status */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums">
                        <span className="font-mono text-slate-500">
                          Entrada: {formatEntryDateTime(alert.detectedAt)}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={`font-semibold ${
                            alert.resolved
                              ? 'text-emerald-700'
                              : 'text-purple-700'
                          }`}
                        >
                          {alert.resolved ? 'Resuelta' : 'Pendiente'}
                        </span>
                        {alert.resolved && alert.resolvedAt && (
                          <>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-mono text-slate-400">
                              {formatEntryDateTime(alert.resolvedAt)}
                            </span>
                          </>
                        )}
                      </div>

                      {/* Classroom + reservation date & slot */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span
                          className={`inline-flex items-center gap-1 font-mono font-bold tabular-nums ${
                            alert.resolved ? 'text-slate-500' : 'text-slate-900'
                          }`}
                        >
                          <MapPin
                            className={`w-3.5 h-3.5 shrink-0 ${
                              alert.resolved
                                ? 'text-slate-400'
                                : 'text-purple-700'
                            }`}
                          />
                          {alert.roomCode}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 font-mono font-semibold tabular-nums ${
                            alert.resolved
                              ? 'text-slate-500'
                              : 'text-purple-700'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          {formatIsoShortDate(alert.date)} · {alert.startLabel}–
                          {alert.endLabel}
                        </span>
                      </div>

                      {/* Subject / activity */}
                      <p
                        className={`text-sm font-medium leading-snug ${
                          alert.resolved
                            ? 'text-slate-500 line-through decoration-slate-300'
                            : 'text-slate-900'
                        }`}
                      >
                        {alert.subject}
                      </p>

                      {/* Quiet metadata line */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                        <span>{alert.buildingName}</span>
                        {alert.group && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{alert.group}</span>
                          </>
                        )}
                        {who && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{who}</span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Row Actions */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 shrink-0 sm:pt-1">
                      <button
                        type="button"
                        onClick={() => onToggleResolve(alert.id)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                          alert.resolved
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{alert.resolved ? 'Resuelta' : 'Resolver'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onJumpToRoom(alert);
                          onClose();
                        }}
                        className="px-2.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Ver aula
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteEntry(alert.id)}
                        title="Eliminar esta entrada del buzón"
                        aria-label={`Eliminar entrada de ${alert.roomCode}`}
                        className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {counts.pending > 0 && (
              <button
                type="button"
                onClick={onResolveAll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>Marcar todas resueltas</span>
              </button>
            )}
            {counts.resolved > 0 && (
              <button
                type="button"
                onClick={onDeleteResolved}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Eliminar resueltas ({counts.resolved})</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
