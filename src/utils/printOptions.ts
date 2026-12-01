export type PrintFontId = 'sans' | 'display' | 'mono' | 'serif' | 'arial';
export type PrintOrientation = 'landscape' | 'portrait';
export type PrintPaperSize = 'A4' | 'A3' | 'letter';
export type PrintMarginPreset = 'narrow' | 'normal' | 'wide';
export type PrintColorMode = 'color' | 'grayscale';
export type PrintGridBorder = 'light' | 'medium' | 'strong';

export interface PrintFontOption {
  id: PrintFontId;
  label: string;
  description: string;
  cssFamily: string;
  previewClass: string;
}

export const PRINT_FONT_OPTIONS: readonly PrintFontOption[] = [
  {
    id: 'sans',
    label: 'Public Sans',
    description: 'Limpia y técnica para tablas',
    cssFamily: '"Public Sans", ui-sans-serif, system-ui, sans-serif',
    previewClass: 'print-font-sans',
  },
  {
    id: 'display',
    label: 'Plus Jakarta Sans',
    description: 'Moderna y geométrica',
    cssFamily: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
    previewClass: 'print-font-display',
  },
  {
    id: 'mono',
    label: 'JetBrains Mono',
    description: 'Monoespaciada (códigos exactos)',
    cssFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
    previewClass: 'print-font-mono',
  },
  {
    id: 'arial',
    label: 'Arial / Helvética',
    description: 'Estándar clásico de oficina',
    cssFamily: 'Arial, Helvetica, sans-serif',
    previewClass: 'print-font-arial',
  },
  {
    id: 'serif',
    label: 'Georgia / Serif',
    description: 'Editorial clásica con remates',
    cssFamily: 'Georgia, "Times New Roman", Times, serif',
    previewClass: 'print-font-serif',
  },
] as const;

export const MARGIN_PRESETS: Record<
  PrintMarginPreset,
  { label: string; cssPrint: string; previewPaddingPx: string }
> = {
  narrow: { label: 'Estrecho (5 mm)', cssPrint: '5mm 6mm', previewPaddingPx: '14px 18px' },
  normal: { label: 'Normal (10 mm)', cssPrint: '9mm 11mm', previewPaddingPx: '24px 28px' },
  wide: { label: 'Amplio (16 mm)', cssPrint: '15mm 16mm', previewPaddingPx: '36px 40px' },
};

export const PAPER_PREVIEW_WIDTHS: Record<
  PrintPaperSize,
  Record<PrintOrientation, string>
> = {
  A4: { landscape: '1040px', portrait: '735px' },
  A3: { landscape: '1320px', portrait: '940px' },
  letter: { landscape: '1000px', portrait: '760px' },
};

export const GRID_BORDER_COLORS: Record<
  PrintGridBorder,
  { label: string; cssRule: string }
> = {
  light: { label: 'Fina', cssRule: '1px solid #cbd5e1' },
  medium: { label: 'Media', cssRule: '1px solid #64748b' },
  strong: { label: 'Marcada', cssRule: '1.5px solid #0f172a' },
};

export interface PrintStyleOptions {
  fontId: PrintFontId;
  fontSizePt: number;
  cellHeightPx: number;
  roomColWidthPx: number;
  orientation: PrintOrientation;
  paperSize: PrintPaperSize;
  marginPreset: PrintMarginPreset;
  scalePct: number;
  colorMode: PrintColorMode;
  gridBorder: PrintGridBorder;
  showHeader: boolean;
  showLegend: boolean;
}

export const DEFAULT_PRINT_STYLE_OPTIONS: PrintStyleOptions = {
  fontId: 'sans',
  fontSizePt: 9.5,
  cellHeightPx: 22,
  roomColWidthPx: 112,
  orientation: 'landscape',
  paperSize: 'A4',
  marginPreset: 'normal',
  scalePct: 100,
  colorMode: 'color',
  gridBorder: 'medium',
  showHeader: true,
  showLegend: true,
};

const STORAGE_KEY = 'ing306_print_style_v2';
const LEGACY_STORAGE_KEY = 'ing306_print_style_v1';
const DYNAMIC_PAGE_STYLE_ID = 'dynamic-print-page-rules';

export function getFontOption(fontId: PrintFontId): PrintFontOption {
  return (
    PRINT_FONT_OPTIONS.find((f) => f.id === fontId) ?? PRINT_FONT_OPTIONS[0]
  );
}

function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  return typeof value === 'number' && !Number.isNaN(value) && value >= min && value <= max
    ? value
    : fallback;
}

export function loadPrintStyleOptions(): PrintStyleOptions {
  if (typeof window === 'undefined') return DEFAULT_PRINT_STYLE_OPTIONS;
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return DEFAULT_PRINT_STYLE_OPTIONS;
    const parsed = JSON.parse(raw) as Partial<PrintStyleOptions>;

    const validFont = PRINT_FONT_OPTIONS.some((f) => f.id === parsed.fontId)
      ? (parsed.fontId as PrintFontId)
      : DEFAULT_PRINT_STYLE_OPTIONS.fontId;

    const orientation: PrintOrientation =
      parsed.orientation === 'portrait' || parsed.orientation === 'landscape'
        ? parsed.orientation
        : DEFAULT_PRINT_STYLE_OPTIONS.orientation;

    const paperSize: PrintPaperSize =
      parsed.paperSize === 'A4' ||
      parsed.paperSize === 'A3' ||
      parsed.paperSize === 'letter'
        ? parsed.paperSize
        : DEFAULT_PRINT_STYLE_OPTIONS.paperSize;

    const marginPreset: PrintMarginPreset =
      parsed.marginPreset === 'narrow' ||
      parsed.marginPreset === 'normal' ||
      parsed.marginPreset === 'wide'
        ? parsed.marginPreset
        : DEFAULT_PRINT_STYLE_OPTIONS.marginPreset;

    const colorMode: PrintColorMode =
      parsed.colorMode === 'grayscale' || parsed.colorMode === 'color'
        ? parsed.colorMode
        : DEFAULT_PRINT_STYLE_OPTIONS.colorMode;

    const gridBorder: PrintGridBorder =
      parsed.gridBorder === 'light' ||
      parsed.gridBorder === 'medium' ||
      parsed.gridBorder === 'strong'
        ? parsed.gridBorder
        : DEFAULT_PRINT_STYLE_OPTIONS.gridBorder;

    return {
      fontId: validFont,
      fontSizePt: clampNumber(
        parsed.fontSizePt,
        7,
        15,
        DEFAULT_PRINT_STYLE_OPTIONS.fontSizePt
      ),
      cellHeightPx: clampNumber(
        parsed.cellHeightPx,
        12,
        48,
        DEFAULT_PRINT_STYLE_OPTIONS.cellHeightPx
      ),
      roomColWidthPx: clampNumber(
        parsed.roomColWidthPx,
        85,
        230,
        DEFAULT_PRINT_STYLE_OPTIONS.roomColWidthPx
      ),
      orientation,
      paperSize,
      marginPreset,
      scalePct: clampNumber(
        parsed.scalePct,
        60,
        130,
        DEFAULT_PRINT_STYLE_OPTIONS.scalePct
      ),
      colorMode,
      gridBorder,
      showHeader:
        typeof parsed.showHeader === 'boolean'
          ? parsed.showHeader
          : DEFAULT_PRINT_STYLE_OPTIONS.showHeader,
      showLegend:
        typeof parsed.showLegend === 'boolean'
          ? parsed.showLegend
          : DEFAULT_PRINT_STYLE_OPTIONS.showLegend,
    };
  } catch {
    return DEFAULT_PRINT_STYLE_OPTIONS;
  }
}

export function savePrintStyleOptions(options: PrintStyleOptions): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(options));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function applyPrintCssVariables(options: PrintStyleOptions): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const fontOpt = getFontOption(options.fontId);
  const timeSizePt = Math.max(6.5, Number((options.fontSizePt - 1).toFixed(1)));
  const titleSizePt = Number((options.fontSizePt + 3).toFixed(1));
  const subtitleSizePt = Math.max(7.5, Number((options.fontSizePt - 0.5).toFixed(1)));
  const detailSizePt = Math.max(7.5, Number((options.fontSizePt - 0.5).toFixed(1)));
  const wideColWidthPx = Math.min(280, Math.max(155, options.roomColWidthPx + 48));
  const scaleFactor = Number((options.scalePct / 100).toFixed(2));

  const marginCfg = MARGIN_PRESETS[options.marginPreset];
  const borderCfg = GRID_BORDER_COLORS[options.gridBorder];
  const paperWidth = PAPER_PREVIEW_WIDTHS[options.paperSize][options.orientation];

  root.style.setProperty('--print-font-family', fontOpt.cssFamily);
  root.style.setProperty('--print-font-size', `${options.fontSizePt}pt`);
  root.style.setProperty('--print-time-size', `${timeSizePt}pt`);
  root.style.setProperty('--print-title-size', `${titleSizePt}pt`);
  root.style.setProperty('--print-subtitle-size', `${subtitleSizePt}pt`);
  root.style.setProperty('--print-detail-size', `${detailSizePt}pt`);
  root.style.setProperty('--print-cell-height', `${options.cellHeightPx}px`);
  root.style.setProperty('--print-room-col-width', `${options.roomColWidthPx}px`);
  root.style.setProperty('--print-room-col-wide-width', `${wideColWidthPx}px`);
  root.style.setProperty('--print-scale', String(scaleFactor));
  root.style.setProperty('--print-cell-border', borderCfg.cssRule);
  root.style.setProperty('--print-paper-width', paperWidth);
  root.style.setProperty('--print-preview-padding', marginCfg.previewPaddingPx);

  root.setAttribute('data-print-color-mode', options.colorMode);
  root.setAttribute('data-print-orientation', options.orientation);
  root.setAttribute('data-print-paper', options.paperSize);

  // Inject literal @page rule because browsers do not resolve CSS variables inside @page
  let styleEl = document.getElementById(
    DYNAMIC_PAGE_STYLE_ID
  ) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = DYNAMIC_PAGE_STYLE_ID;
    document.head.appendChild(styleEl);
  }
  const pageSizeCss =
    options.paperSize === 'letter'
      ? `letter ${options.orientation}`
      : `${options.paperSize} ${options.orientation}`;

  styleEl.textContent = `@media print { @page { size: ${pageSizeCss}; margin: ${marginCfg.cssPrint}; } }`;
}
