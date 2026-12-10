import {
  SCHOOL_INFO,
  TIME_SLOTS,
  type BuildingSchedule,
  type PeriodDetail,
  type RoomDaySchedule,
} from '../shared/rooms';
import { formatWebUntisHeaderDate, normalizeSearchText } from './dateUtils';
import {
  GRID_BORDER_COLORS,
  getFontOption,
  type PrintStyleOptions,
} from './printOptions';
import {
  CLASS_TONE_GRAYSCALE_HEX,
  CLASS_TONE_HEX,
  computeRoomSlotVisuals,
  type SlotVisualMeta,
} from './slotTones';
import type { PrintJobConfig } from '../components/PrintCenterModal';

function detailMatchesTeacher(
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

function detailMatchesSubject(
  detail: PeriodDetail,
  normalizedSubject: string
): boolean {
  if (!normalizedSubject) return false;
  return (
    normalizeSearchText(detail.subject).includes(normalizedSubject) ||
    normalizeSearchText(detail.group).includes(normalizedSubject)
  );
}

function truncateToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function getSlotColor(
  room: RoomDaySchedule,
  slotIdx: number,
  visual: SlotVisualMeta,
  normalizedSubject: string,
  normalizedTeacher: string,
  grayscale: boolean
): string {
  if (!visual.occupied) return '#ffffff';
  const details = room.slotDetails[slotIdx] ?? [];
  const subjMatch =
    normalizedSubject.length > 0 &&
    details.some((d) => detailMatchesSubject(d, normalizedSubject));
  const teachMatch =
    normalizedTeacher.length > 0 &&
    details.some((d) => detailMatchesTeacher(d, normalizedTeacher));

  if (subjMatch) return grayscale ? '#0f172a' : '#059669';
  if (teachMatch) return grayscale ? '#475569' : '#2563eb';
  return grayscale
    ? CLASS_TONE_GRAYSCALE_HEX[visual.toneIndex]
    : CLASS_TONE_HEX[visual.toneIndex];
}

interface RenderSectionData {
  title: string;
  subtitle: string;
  footerRight: string;
  firstColHeader: string;
  isSpecial: boolean;
  rows: Array<{ label: string; tag?: string; room: RoomDaySchedule }>;
}

export async function exportPrintJobAsImage(params: {
  config: PrintJobConfig;
  buildings: BuildingSchedule[];
  dateIso: string;
  subjectQuery: string;
  teacherQuery: string;
  styleOptions: PrintStyleOptions;
}): Promise<void> {
  const { config, buildings, dateIso, subjectQuery, teacherQuery, styleOptions } =
    params;

  if (document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed even if font readiness rejects
    }
  }

  const dateHeader = formatWebUntisHeaderDate(dateIso);
  const normalizedSubject = normalizeSearchText(subjectQuery);
  const normalizedTeacher = normalizeSearchText(teacherQuery);
  const fontFamily = getFontOption(styleOptions.fontId).cssFamily;
  const grayscale = styleOptions.colorMode === 'grayscale';

  const sections: RenderSectionData[] = [];
  let filenameSlug = 'horarios';

  if (config.mode === 'buildings') {
    const targetBuildings = buildings.filter((b) =>
      config.buildingIds.includes(b.id)
    );
    if (targetBuildings.length === 0) return;

    filenameSlug =
      targetBuildings.length === 1
        ? `edificio-${targetBuildings[0].id.toLowerCase()}`
        : 'bloques-ing306';

    for (const b of targetBuildings) {
      sections.push({
        title: `${SCHOOL_INFO.university} · ${SCHOOL_INFO.name} (Centro ${SCHOOL_INFO.centerCode}) — ${b.name}`,
        subtitle: `${b.subtitle} · ${b.rooms.length} ${
          b.isSpecial ? 'espacios' : 'aulas'
        } · Fuente: ehu.webuntis.com`,
        footerRight: `Horario 08:00–21:00 · Centro ${SCHOOL_INFO.centerCode}`,
        firstColHeader: b.isSpecial ? 'Espacios' : 'Aulas',
        isSpecial: Boolean(b.isSpecial) || b.rooms.some((r) => r.code.length > 14),
        rows: b.rooms.map((room) => ({
          label: room.code,
          room,
        })),
      });
    }
  } else {
    const codeSet = new Set(config.roomCodes);
    const seen = new Set<string>();
    const rows: Array<{ label: string; tag?: string; room: RoomDaySchedule }> = [];
    let hasSpecial = false;

    for (const b of buildings) {
      for (const r of b.rooms) {
        if (codeSet.has(r.code) && !seen.has(r.code)) {
          seen.add(r.code);
          rows.push({ label: r.code, tag: b.shortName, room: r });
          if (b.isSpecial) hasSpecial = true;
        }
      }
    }

    if (rows.length === 0) return;
    filenameSlug = 'sumario-aulas';
    const totalOccupied = rows.reduce(
      (acc, item) => acc + item.room.occupiedSlotCount,
      0
    );
    const totalPossible = rows.length * TIME_SLOTS.length;
    const avgPct =
      totalPossible > 0 ? Math.round((totalOccupied / totalPossible) * 100) : 0;

    sections.push({
      title: `${SCHOOL_INFO.university} · ${SCHOOL_INFO.name} (Centro ${SCHOOL_INFO.centerCode}) — Sumario de Aulas Seleccionadas`,
      subtitle: `${rows.length} ${
        rows.length === 1 ? 'aula seleccionada' : 'aulas seleccionadas'
      } · ${totalOccupied} franjas ocupadas (${avgPct}% ocupación media) · Fuente: ehu.webuntis.com`,
      footerRight: `Sumario personalizado · Centro ${SCHOOL_INFO.centerCode}`,
      firstColHeader: 'Aula / Bloque',
      isSpecial: hasSpecial,
      rows,
    });
  }

  const isPortrait = styleOptions.orientation === 'portrait';
  const pageWidth = isPortrait ? 920 : 1360;
  const padX = isPortrait ? 28 : 36;
  const padY = isPortrait ? 26 : 32;
  const contentWidth = pageWidth - padX * 2;

  const fontScale = styleOptions.fontSizePt / 9.5;
  const titleFontSize = Math.round(
    (isPortrait ? 14 : 16) * Math.min(1.25, Math.max(0.85, fontScale))
  );
  const subtitleFontSize = Math.round(
    (isPortrait ? 10 : 11.5) * Math.min(1.2, Math.max(0.85, fontScale))
  );
  const roomFontSize = Math.round(
    (isPortrait ? 10 : 11.5) * Math.min(1.3, Math.max(0.8, fontScale))
  );
  const timeFontSize = Math.round(
    (isPortrait ? 9 : 10.5) * Math.min(1.2, Math.max(0.8, fontScale))
  );
  const rowHeight = Math.max(18, styleOptions.cellHeightPx);

  const topDateHeaderH = 24;
  const timeSlotsHeaderH = 28;
  const sectionHeaderH = styleOptions.showHeader ? 44 : 0;
  const legendRowH = styleOptions.showLegend ? 28 : 8;
  const sectionGap = 34;

  let totalHeight = padY * 2;
  sections.forEach((sec, idx) => {
    totalHeight +=
      sectionHeaderH +
      topDateHeaderH +
      timeSlotsHeaderH +
      sec.rows.length * rowHeight +
      legendRowH;
    if (idx < sections.length - 1) totalHeight += sectionGap;
  });

  const dpr = 2;
  const canvas = document.createElement('canvas');
  canvas.width = pageWidth * dpr;
  canvas.height = totalHeight * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, pageWidth, totalHeight);

  const borderColor =
    GRID_BORDER_COLORS[styleOptions.gridBorder].cssRule.split(' ').pop() ??
    '#64748b';
  const borderWidth = styleOptions.gridBorder === 'strong' ? 1.5 : 1;

  let cursorY = padY;

  for (let secIdx = 0; secIdx < sections.length; secIdx++) {
    const sec = sections[secIdx];
    const baseRoomColW = sec.isSpecial
      ? Math.max(155, styleOptions.roomColWidthPx + 48)
      : styleOptions.roomColWidthPx;
    const roomColW = Math.min(
      contentWidth * 0.34,
      Math.max(isPortrait ? 96 : 112, baseRoomColW * (isPortrait ? 0.9 : 1.05))
    );
    const slotW = (contentWidth - roomColW) / TIME_SLOTS.length;

    if (styleOptions.showHeader) {
      ctx.fillStyle = '#0f172a';
      ctx.font = `700 ${titleFontSize}px ${fontFamily}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(sec.title, padX, cursorY);

      ctx.font = `600 ${titleFontSize}px ${fontFamily}`;
      ctx.textAlign = 'right';
      ctx.fillText(dateHeader, padX + contentWidth, cursorY);

      ctx.fillStyle = '#475569';
      ctx.font = `400 ${subtitleFontSize}px ${fontFamily}`;
      ctx.textAlign = 'left';
      ctx.fillText(sec.subtitle, padX, cursorY + titleFontSize + 5);

      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, cursorY + 38);
      ctx.lineTo(padX + contentWidth, cursorY + 38);
      ctx.stroke();

      cursorY += sectionHeaderH;
    }

    const tableTopY = cursorY;

    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(padX, cursorY, roomColW, topDateHeaderH + timeSlotsHeaderH);
    ctx.fillRect(padX + roomColW, cursorY, contentWidth - roomColW, topDateHeaderH);
    ctx.fillRect(
      padX + roomColW,
      cursorY + topDateHeaderH,
      contentWidth - roomColW,
      timeSlotsHeaderH
    );

    ctx.fillStyle = '#334155';
    ctx.font = `600 ${roomFontSize}px ${fontFamily}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(
      sec.firstColHeader,
      padX + 7,
      cursorY + (topDateHeaderH + timeSlotsHeaderH) / 2
    );

    ctx.textAlign = 'center';
    ctx.font = `600 ${subtitleFontSize}px ${fontFamily}`;
    ctx.fillText(
      dateHeader,
      padX + roomColW + (contentWidth - roomColW) / 2,
      cursorY + topDateHeaderH / 2
    );

    ctx.fillStyle = '#334155';
    ctx.font = `600 ${timeFontSize}px ${fontFamily}`;
    const yTime = cursorY + topDateHeaderH;
    for (const slot of TIME_SLOTS) {
      const cx = padX + roomColW + slot.index * slotW + slotW / 2;
      ctx.fillText(slot.hourStr, cx, yTime + timeSlotsHeaderH * 0.33);
      ctx.fillText(slot.minStr, cx, yTime + timeSlotsHeaderH * 0.72);
    }

    ctx.strokeStyle = borderColor;
    ctx.lineWidth = borderWidth;
    ctx.strokeRect(padX, tableTopY, contentWidth, topDateHeaderH + timeSlotsHeaderH);
    ctx.beginPath();
    ctx.moveTo(padX + roomColW, tableTopY);
    ctx.lineTo(padX + roomColW, tableTopY + topDateHeaderH + timeSlotsHeaderH);
    ctx.moveTo(padX + roomColW, yTime);
    ctx.lineTo(padX + contentWidth, yTime);
    for (let i = 1; i < TIME_SLOTS.length; i++) {
      const x = padX + roomColW + i * slotW;
      ctx.moveTo(x, yTime);
      ctx.lineTo(x, yTime + timeSlotsHeaderH);
    }
    ctx.stroke();

    cursorY += topDateHeaderH + timeSlotsHeaderH;

    for (const item of sec.rows) {
      const slotVisuals = computeRoomSlotVisuals(item.room);

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(padX, cursorY, roomColW, rowHeight);

      for (const slot of TIME_SLOTS) {
        const x = padX + roomColW + slot.index * slotW;
        ctx.fillStyle = getSlotColor(
          item.room,
          slot.index,
          slotVisuals[slot.index],
          normalizedSubject,
          normalizedTeacher,
          grayscale
        );
        ctx.fillRect(x, cursorY, slotW, rowHeight);
      }

      ctx.textBaseline = 'middle';
      let tagWidth = 0;
      if (item.tag) {
        ctx.font = `400 ${Math.max(8, roomFontSize - 2)}px ${fontFamily}`;
        ctx.fillStyle = '#64748b';
        ctx.textAlign = 'right';
        tagWidth = ctx.measureText(item.tag).width + 6;
        ctx.fillText(item.tag, padX + roomColW - 6, cursorY + rowHeight / 2);
      }

      ctx.font = `500 ${roomFontSize}px ${fontFamily}`;
      ctx.fillStyle = '#1e293b';
      ctx.textAlign = 'left';
      const maxLabelW = roomColW - 12 - tagWidth;
      ctx.fillText(
        truncateToWidth(ctx, item.label, maxLabelW),
        padX + 6,
        cursorY + rowHeight / 2
      );

      ctx.strokeStyle = borderColor;
      ctx.lineWidth = borderWidth;
      ctx.strokeRect(padX, cursorY, contentWidth, rowHeight);
      ctx.beginPath();
      ctx.moveTo(padX + roomColW, cursorY);
      ctx.lineTo(padX + roomColW, cursorY + rowHeight);
      for (let i = 1; i < TIME_SLOTS.length; i++) {
        const x = padX + roomColW + i * slotW;
        ctx.moveTo(x, cursorY);
        ctx.lineTo(x, cursorY + rowHeight);
      }
      ctx.stroke();

      // 2px crisp white separator between consecutive back-to-back classes
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 1; i < TIME_SLOTS.length; i++) {
        if (slotVisuals[i].hasLeftClassBoundary) {
          const x = padX + roomColW + i * slotW;
          ctx.moveTo(x, cursorY + 0.5);
          ctx.lineTo(x, cursorY + rowHeight - 0.5);
        }
      }
      ctx.stroke();

      cursorY += rowHeight;
    }

    if (styleOptions.showLegend) {
      const legendY = cursorY + 16;
      let lx = padX;
      ctx.font = `400 ${subtitleFontSize}px ${fontFamily}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';

      const drawLegendChip = (fill: string, stroke: string, label: string) => {
        ctx.fillStyle = fill;
        ctx.fillRect(lx, legendY - 5, 13, 10);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1;
        ctx.strokeRect(lx, legendY - 5, 13, 10);
        lx += 18;
        ctx.fillStyle = '#475569';
        ctx.fillText(label, lx, legendY);
        lx += ctx.measureText(label).width + 16;
      };

      if (normalizedSubject) {
        drawLegendChip(
          grayscale ? '#0f172a' : '#059669',
          '#047857',
          `Asignatura: ${subjectQuery.trim()}`
        );
      }
      if (normalizedTeacher) {
        drawLegendChip(
          grayscale ? '#475569' : '#2563eb',
          '#1d4ed8',
          `Profesorado: ${teacherQuery.trim()}`
        );
      }

      const toneColors = grayscale
        ? [
            CLASS_TONE_GRAYSCALE_HEX[0],
            CLASS_TONE_GRAYSCALE_HEX[1],
            CLASS_TONE_GRAYSCALE_HEX[2],
          ]
        : [CLASS_TONE_HEX[0], CLASS_TONE_HEX[1], CLASS_TONE_HEX[2]];

      toneColors.forEach((fill, idx) => {
        ctx.fillStyle = fill;
        ctx.fillRect(lx + idx * 10, legendY - 5, 9, 10);
      });
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1;
      ctx.strokeRect(lx, legendY - 5, 29, 10);
      lx += 34;

      ctx.fillStyle = '#475569';
      const occLabel = 'Clases ocupadas (cambio de color = nueva clase)';
      ctx.fillText(occLabel, lx, legendY);
      lx += ctx.measureText(occLabel).width + 16;

      drawLegendChip('#ffffff', '#94a3b8', 'Franja libre');

      ctx.fillStyle = '#475569';
      ctx.textAlign = 'right';
      ctx.fillText(sec.footerRight, padX + contentWidth, legendY);
      ctx.textAlign = 'left';
    }

    cursorY += legendRowH + (secIdx < sections.length - 1 ? sectionGap : 0);
  }

  await new Promise<void>((resolve) => {
    const triggerDownload = (href: string, revokeAfter: boolean) => {
      const link = document.createElement('a');
      link.href = href;
      link.download = `ing306-${filenameSlug}-${dateIso}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      if (revokeAfter) {
        window.setTimeout(() => URL.revokeObjectURL(href), 1500);
      }
      resolve();
    };

    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => {
        if (blob) {
          const url = URL.createObjectURL(blob);
          triggerDownload(url, true);
          return;
        }
        try {
          triggerDownload(canvas.toDataURL('image/png'), false);
        } catch {
          resolve();
        }
      }, 'image/png');
    } else {
      try {
        triggerDownload(canvas.toDataURL('image/png'), false);
      } catch {
        resolve();
      }
    }
  });
}
