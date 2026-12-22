import { jsPDF } from 'jspdf';
import {
  CURRENCY_META,
  DEFAULT_FX_RATES_PYG,
  NUTRITION_STANDARDS,
  convertFromPYG,
  formatEnergy,
  formatMoneyIntl,
  type AppPreferences,
  type Language,
} from '../domain/preferences';
import type { BatchOrder, Currency, FormulationConfig, FormulationResult, MultiBlendResult } from '../domain/types';
import { savePdfExport, saveTextExport, shareTextOrFile, type ExportOutcome } from './native-export';

function csvCell(value: string | number | null | undefined): string {
  const s = value == null ? '' : String(value);
  return `"${s.replace(/"/g, '""')}"`;
}

function getRates(currency: Currency, exchangeRate: number, fxRates?: Partial<Record<Currency, number>>): Partial<Record<Currency, number>> {
  return {
    ...DEFAULT_FX_RATES_PYG,
    ...(fxRates ?? {}),
    ...(currency === 'USD' && exchangeRate > 0 ? { USD: exchangeRate } : {}),
  };
}

function moneyUnitStr(
  amountPYG: number | null | undefined,
  currency: Currency,
  rates: Partial<Record<Currency, number>>,
  decimals?: number
): string {
  if (amountPYG == null || !Number.isFinite(amountPYG)) return '';
  const val = convertFromPYG(amountPYG, currency, rates);
  const d = decimals ?? CURRENCY_META[currency].defaultDecimals;
  return val.toFixed(d);
}

/**
 * Pure CSV builder — preserves exact parity with formulated cost INCLUDING fixed values,
 * strict MN/MS columns for vacunos (fixed 11-column TOTAL row alignment!), and ES/EN headers.
 */
export function buildFormulaCSV(
  result: FormulationResult,
  config: FormulationConfig,
  prefs?: Partial<AppPreferences>
): string {
  const lang: Language = prefs?.language === 'en' ? 'en' : 'es';
  const cur: Currency = prefs?.currency ?? config.currency;
  const rates = getRates(cur, config.exchangeRate, prefs?.fxRatesPYG);
  const isCattle = result.species === 'vacunos';
  const en = lang === 'en';

  const header = [
    en ? 'Ingredient' : 'Ingrediente',
    en ? 'Type' : 'Tipo',
    `% ${result.basis}`,
    en ? '% DM' : '% MS',
    en ? '% AF' : '% MN',
    en ? 'DM %' : 'MS %',
    ...(isCattle ? [en ? 'kg DM/day' : 'kg MS/día', en ? 'kg AF/day' : 'kg MN/día'] : []),
    `${en ? 'Price' : 'Precio'} ${cur}/kg (${result.basis})`,
    `${en ? 'Cost share' : 'Aporte'} ${cur}/kg`,
    en ? '% of cost' : '% del costo',
  ];

  const lines = [header.map(csvCell).join(',')];

  for (const r of result.rows) {
    const cells = [
      r.name,
      r.isFixed ? (en ? 'Fixed / Additive' : 'Fijo / Aditivo') : (en ? 'Variable' : 'Variable'),
      r.pct.toFixed(3),
      r.pctMS.toFixed(3),
      r.pctMN.toFixed(3),
      r.dmPct.toFixed(1),
      ...(isCattle ? [r.kgMSday ?? '', r.kgMNday ?? ''] : []),
      moneyUnitStr(r.pricePerKgBasisPYG, cur, rates),
      moneyUnitStr(r.costPerKgBasisPYG, cur, rates, Math.max(CURRENCY_META[cur].defaultDecimals, 2)),
      r.costSharePct.toFixed(2),
    ];
    lines.push(cells.map(csvCell).join(','));
  }

  const totalCost = moneyUnitStr(result.costPerKgBasisPYG, cur, rates, Math.max(CURRENCY_META[cur].defaultDecimals, 2));
  lines.push('');
  const totalCells = [
    'TOTAL',
    result.basis,
    '100.000',
    '',
    '',
    '',
    ...(isCattle ? [result.cmsKgDay ?? '', ''] : []),
    '',
    totalCost,
    '100.00',
  ];
  lines.push(totalCells.map(csvCell).join(','));
  return '\uFEFF' + lines.join('\r\n');
}

export function buildFormulaJSON(
  result: FormulationResult,
  config: FormulationConfig,
  prefs?: Partial<AppPreferences>
): string {
  return JSON.stringify(
    {
      app: 'AgroFeed Studio',
      version: '3.0.0',
      exportedAt: new Date().toISOString(),
      facility: prefs?.facilityName ?? 'AgroFeed Studio',
      language: prefs?.language ?? 'es',
      standard: prefs?.standard ?? 'rostagno_2024',
      energyUnit: prefs?.energyUnit ?? 'kcal',
      currency: prefs?.currency ?? config.currency,
      exchangeRatesPYG: getRates(prefs?.currency ?? config.currency, config.exchangeRate, prefs?.fxRatesPYG),
      species: result.species,
      basis: result.basis,
      config: {
        category: config.category,
        phase: config.phase,
        sex: config.sex,
        performance: config.performance,
        system: config.system,
        weight: config.weight,
        gmd: config.gmd,
        fixedValues: config.fixedValues,
      },
      result,
    },
    null,
    2
  );
}

/** Draw executive dark-obsidian + brushed-brass PDF header & footers */
function drawPdfHeader(
  doc: jsPDF,
  title: string,
  subtitle: string,
  facility: string
): void {
  doc.setFillColor(11, 17, 21); // Obsidian
  doc.rect(0, 0, 210, 28, 'F');
  doc.setFillColor(201, 164, 92); // Brushed Brass rule
  doc.rect(0, 28, 210, 1.2, 'F');

  doc.setTextColor(244, 246, 248);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(title, 14, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(178, 192, 198);
  doc.text(subtitle, 14, 20.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(201, 164, 92);
  doc.text(facility.slice(0, 32), 196, 13, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(148, 163, 170);
  doc.setFontSize(7.5);
  doc.text(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC', 196, 20.5, { align: 'right' });
}

function drawPdfFooters(doc: jsPDF, footerText: string): void {
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(218, 224, 228);
    doc.line(14, 285, 196, 285);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(110, 122, 128);
    doc.text(footerText, 14, 290);
    doc.text(`${p} / ${totalPages}`, 196, 290, { align: 'right' });
  }
}

export function buildFormulaPdfDoc(
  result: FormulationResult,
  config: FormulationConfig,
  title: string,
  prefs?: Partial<AppPreferences>
): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const lang: Language = prefs?.language === 'en' ? 'en' : 'es';
  const en = lang === 'en';
  const cur: Currency = prefs?.currency ?? config.currency;
  const rates = getRates(cur, config.exchangeRate, prefs?.fxRatesPYG);
  const std = NUTRITION_STANDARDS.find((s) => s.id === prefs?.standard) ?? NUTRITION_STANDARDS[0];
  const facility = prefs?.facilityName || 'AgroFeed Studio';
  const energyUnit = prefs?.energyUnit ?? 'kcal';

  drawPdfHeader(
    doc,
    en ? 'Formula Specification Sheet' : 'Ficha Técnica de Formulación',
    `${title}  |  ${en ? 'Basis' : 'Base'}: ${result.basis}  |  ${std.shortLabel}  |  ${cur}`,
    facility
  );

  // KPI summary strip
  const kpis = [
    {
      label: `${en ? 'Cost' : 'Costo'} / kg (${result.basis})`,
      value: formatMoneyIntl(result.costPerKgBasisPYG, cur, rates, undefined, lang),
    },
    {
      label: `${en ? 'Cost' : 'Costo'} / t (${result.basis})`,
      value: formatMoneyIntl(result.costPerTonBasisPYG, cur, rates, CURRENCY_META[cur].defaultDecimals > 1 ? 2 : 0, lang),
    },
    {
      label: result.species === 'vacunos' ? (en ? 'As-fed cost/kg' : 'Costo MN/kg') : (en ? 'Targets met' : 'Metas OK'),
      value:
        result.species === 'vacunos'
          ? formatMoneyIntl(result.costPerKgMNPYG, cur, rates, undefined, lang)
          : `${result.semaphore.ok} / ${result.nutrients.length}`,
    },
    {
      label: en ? 'Solver status' : 'Estado LP',
      value:
        result.feasibilityLevel === 'factible'
          ? en ? 'FEASIBLE' : 'FACTIBLE'
          : result.feasibilityLevel === 'relajado'
          ? en ? 'RELAXED' : 'RELAJADO'
          : en ? 'INFEASIBLE' : 'INVIABLE',
    },
  ];

  const cardW = 43.5;
  kpis.forEach((k, idx) => {
    const x = 14 + idx * (cardW + 2.66);
    doc.setFillColor(244, 246, 247);
    doc.setDrawColor(218, 224, 228);
    doc.roundedRect(x, 34, cardW, 17, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(96, 110, 118);
    doc.text(k.label, x + 3.5, 40);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.2);
    doc.setTextColor(15, 23, 28);
    doc.text(k.value, x + 3.5, 47.5);
  });

  // Optional rumen / energy metadata line
  let y = 59;
  const metaParts: string[] = [];
  if (result.enEstimate) {
    metaParts.push(`${en ? 'Est. NE' : 'EN est.'}: ${formatEnergy(result.enEstimate.enKcalKg, energyUnit)}`);
  }
  if (result.debActual != null) {
    metaParts.push(`dEB: ${result.debActual} mEq/kg`);
  }
  if (result.rumen) {
    metaParts.push(`DMI/CMS: ${result.rumen.cmsKgDay} kg/d`);
    metaParts.push(`NDF/FDN: ${result.rumen.fdnPct}%`);
    metaParts.push(`peNDF: ${result.rumen.peFdnPct}%`);
    metaParts.push(`RDP/PDR: ${result.rumen.pdrPctPb}%`);
  }
  if (metaParts.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(64, 78, 86);
    doc.text(metaParts.join('   |   '), 14, y);
    y += 7;
  }

  // Section 1: Ingredients Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 28);
  doc.text(en ? '1. Ingredient Inclusion Matrix' : '1. Matriz de Inclusión de Ingredientes', 14, y);
  y += 4;

  doc.setFillColor(22, 32, 38);
  doc.rect(14, y, 182, 7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(240, 244, 246);
  doc.text(en ? 'Ingredient' : 'Ingrediente', 16.5, y + 4.8);
  doc.text(`% ${result.basis}`, 110, y + 4.8, { align: 'right' });
  doc.text(en ? '% AF' : '% MN', 129, y + 4.8, { align: 'right' });
  doc.text(`${cur}/kg`, 155, y + 4.8, { align: 'right' });
  doc.text(en ? 'Cost/kg' : 'Aporte', 177, y + 4.8, { align: 'right' });
  doc.text('% $', 193.5, y + 4.8, { align: 'right' });
  y += 7;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  result.rows.forEach((r, idx) => {
    if (y > 268) {
      doc.addPage();
      y = 18;
    }
    if (idx % 2 === 1) {
      doc.setFillColor(247, 248, 249);
      doc.rect(14, y, 182, 6, 'F');
    }
    doc.setTextColor(20, 30, 36);
    const label = r.isFixed ? `${r.name} (${en ? 'fixed' : 'fijo'})` : r.name;
    doc.text(label.slice(0, 46), 16.5, y + 4.2);
    doc.text(r.pct.toFixed(2), 110, y + 4.2, { align: 'right' });
    doc.text(r.pctMN.toFixed(2), 129, y + 4.2, { align: 'right' });
    doc.text(r.pricePerKgBasisPYG != null ? formatMoneyIntl(r.pricePerKgBasisPYG, cur, rates, undefined, lang) : '—', 155, y + 4.2, { align: 'right' });
    doc.text(r.costPerKgBasisPYG != null ? formatMoneyIntl(r.costPerKgBasisPYG, cur, rates, undefined, lang) : '—', 177, y + 4.2, { align: 'right' });
    doc.text(`${r.costSharePct.toFixed(1)}%`, 193.5, y + 4.2, { align: 'right' });
    y += 6;
  });

  // Total Row
  doc.setFillColor(235, 240, 238);
  doc.rect(14, y, 182, 6.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 28);
  doc.text('TOTAL', 16.5, y + 4.4);
  doc.text('100.00', 110, y + 4.4, { align: 'right' });
  doc.text('100.00', 129, y + 4.4, { align: 'right' });
  doc.text(formatMoneyIntl(result.costPerKgBasisPYG, cur, rates, undefined, lang), 177, y + 4.4, { align: 'right' });
  doc.text('100.0%', 193.5, y + 4.4, { align: 'right' });
  y += 12;

  // Section 2: Nutrient Balance
  if (y > 230) {
    doc.addPage();
    y = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 28);
  doc.text(en ? '2. Nutrient Compliance Analysis' : '2. Análisis de Cumplimiento Nutricional', 14, y);
  y += 4;

  doc.setFillColor(22, 32, 38);
  doc.rect(14, y, 182, 7, 'F');
  doc.setFontSize(7.8);
  doc.setTextColor(240, 244, 246);
  doc.text(en ? 'Nutrient' : 'Nutriente', 16.5, y + 4.8);
  doc.text(en ? 'Min' : 'Mín.', 108, y + 4.8, { align: 'right' });
  doc.text(en ? 'Max' : 'Máx.', 130, y + 4.8, { align: 'right' });
  doc.text(en ? 'Actual' : 'Aporte', 160, y + 4.8, { align: 'right' });
  doc.text(en ? 'Status' : 'Estado', 193.5, y + 4.8, { align: 'right' });
  y += 7;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.9);
  result.nutrients.forEach((n, idx) => {
    if (y > 274) {
      doc.addPage();
      y = 18;
    }
    if (idx % 2 === 1) {
      doc.setFillColor(247, 248, 249);
      doc.rect(14, y, 182, 5.6, 'F');
    }
    doc.setTextColor(20, 30, 36);
    doc.text(`${n.label} (${n.unit})`.slice(0, 44), 16.5, y + 3.9);
    doc.text(n.targetMin != null ? String(n.targetMin) : '—', 108, y + 3.9, { align: 'right' });
    doc.text(n.targetMax != null ? String(n.targetMax) : '—', 130, y + 3.9, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.text(n.actual != null ? String(n.actual) : '—', 160, y + 3.9, { align: 'right' });

    if (n.status === 'ok') doc.setTextColor(16, 120, 82);
    else if (n.status === 'warn') doc.setTextColor(168, 114, 18);
    else if (n.status === 'bad') doc.setTextColor(180, 46, 40);
    else doc.setTextColor(110, 122, 128);
    doc.text(n.status.toUpperCase(), 193.5, y + 3.9, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    y += 5.6;
  });

  drawPdfFooters(
    doc,
    en
      ? `AgroFeed Studio  |  Verified matrices: Rostagno 2024 & BR-CORTE 2023  |  Display profile: ${std.shortLabel}`
      : `AgroFeed Studio  |  Matrices verificadas: Rostagno 2024 y BR-CORTE 2023  |  Marco: ${std.shortLabel}`
  );
  return doc;
}

/** Legacy synchronous wrapper retained for tests/direct calls */
export function exportFormulaPDF(result: FormulationResult, config: FormulationConfig, title: string): void {
  const doc = buildFormulaPdfDoc(result, config, title);
  doc.save(`AgroFeed_${result.species}_${config.phase}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export async function exportFormulaPDFAsync(
  result: FormulationResult,
  config: FormulationConfig,
  title: string,
  prefs?: Partial<AppPreferences>
): Promise<ExportOutcome> {
  const doc = buildFormulaPdfDoc(result, config, title, prefs);
  const filename = `AgroFeed_${result.species}_${config.phase}_${new Date().toISOString().slice(0, 10)}.pdf`;
  return savePdfExport(doc, filename, title);
}

export async function exportFormulaCSVAsync(
  result: FormulationResult,
  config: FormulationConfig,
  prefs?: Partial<AppPreferences>
): Promise<ExportOutcome> {
  const csv = buildFormulaCSV(result, config, prefs);
  const filename = `AgroFeed_${result.species}_${config.phase}_${new Date().toISOString().slice(0, 10)}.csv`;
  return saveTextExport(filename, csv, 'text/csv;charset=utf-8', filename);
}

export async function exportFormulaJSONAsync(
  result: FormulationResult,
  config: FormulationConfig,
  prefs?: Partial<AppPreferences>
): Promise<ExportOutcome> {
  const json = buildFormulaJSON(result, config, prefs);
  const filename = `AgroFeed_${result.species}_${config.phase}_${new Date().toISOString().slice(0, 10)}.json`;
  return saveTextExport(filename, json, 'application/json;charset=utf-8', filename);
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  void saveTextExport(filename, content, mimeType);
}

export interface BatchExportMeta {
  lotNumber?: string;
  operator?: string;
  notes?: string;
}

export function buildWhatsAppBatchSummary(
  order: BatchOrder,
  title: string,
  currency: Currency,
  exchangeRate: number,
  meta?: BatchExportMeta,
  prefs?: Partial<AppPreferences>
): string {
  const en = prefs?.language === 'en';
  const rates = getRates(currency, exchangeRate, prefs?.fxRatesPYG);
  const lines = [
    `*AgroFeed Studio — ${en ? 'Mixing Batch Order' : 'Orden de Batida'}*`,
    `${title} · ${order.batchSizeKg.toLocaleString(en ? 'en-US' : 'es-PY')} kg ${en ? 'AF' : 'MN'}`,
    ...(meta?.lotNumber ? [`${en ? 'Lot' : 'Lote'}: ${meta.lotNumber}`] : []),
    ...(meta?.operator ? [`${en ? 'Plant / Operator' : 'Planta / Operario'}: ${meta.operator}`] : []),
    `${en ? 'Cost' : 'Costo'}: ${formatMoneyIntl(order.totalCostPYG, currency, rates, 0, prefs?.language)} (${formatMoneyIntl(order.costPerKgPYG, currency, rates, undefined, prefs?.language)}/kg)`,
    '',
    ...order.steps.map((s) => `${s.order}. ${s.name}: *${s.targetKg.toFixed(2)} kg* (${s.minKg.toFixed(1)}–${s.maxKg.toFixed(1)})`),
    ...(meta?.notes ? ['', `${en ? 'Notes' : 'Obs.'}: ${meta.notes}`] : []),
  ];
  return lines.join('\n');
}

export function buildBatchOrderCSV(
  order: BatchOrder,
  currency: Currency,
  exchangeRate: number,
  meta?: BatchExportMeta,
  prefs?: Partial<AppPreferences>
): string {
  const en = prefs?.language === 'en';
  const rates = getRates(currency, exchangeRate, prefs?.fxRatesPYG);
  const lines: string[] = [];
  if (meta?.lotNumber || meta?.operator || meta?.notes) {
    lines.push(
      [en ? 'Lot' : 'Lote', meta.lotNumber ?? '', en ? 'Operator' : 'Operario', meta.operator ?? '', en ? 'Notes' : 'Observaciones', meta.notes ?? '']
        .map(csvCell)
        .join(',')
    );
  }
  const header = [
    en ? 'Step' : 'Orden',
    en ? 'Stage' : 'Etapa',
    en ? 'Ingredient' : 'Ingrediente',
    en ? '% AF' : '% MN',
    en ? 'Target kg' : 'Objetivo kg',
    en ? 'Min kg' : 'Mínimo kg',
    en ? 'Max kg' : 'Máximo kg',
    en ? 'Cumulative kg' : 'Acumulado kg',
    `${en ? 'Cost' : 'Costo'} ${currency}`,
  ];
  lines.push(header.map(csvCell).join(','));
  for (const s of order.steps) {
    lines.push(
      [
        s.order,
        s.stageLabel,
        s.name,
        s.pct.toFixed(2),
        s.targetKg.toFixed(2),
        s.minKg.toFixed(2),
        s.maxKg.toFixed(2),
        s.cumulativeKg.toFixed(2),
        moneyUnitStr(s.costPYG, currency, rates, CURRENCY_META[currency].defaultDecimals > 1 ? 2 : 0),
      ]
        .map(csvCell)
        .join(',')
    );
  }
  lines.push('');
  lines.push(
    [
      'TOTAL',
      `${order.batchSizeKg} kg`,
      `Tol ±${order.tolerancePct}%`,
      '100.00',
      order.batchSizeKg.toFixed(2),
      '',
      '',
      '',
      moneyUnitStr(order.totalCostPYG, currency, rates, CURRENCY_META[currency].defaultDecimals > 1 ? 2 : 0),
    ]
      .map(csvCell)
      .join(',')
  );
  return '\uFEFF' + lines.join('\r\n');
}

function buildBatchOrderDoc(
  order: BatchOrder,
  title: string,
  currency: Currency,
  exchangeRate: number,
  meta?: BatchExportMeta,
  prefs?: Partial<AppPreferences>
): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const en = prefs?.language === 'en';
  const rates = getRates(currency, exchangeRate, prefs?.fxRatesPYG);
  const facility = prefs?.facilityName || 'AgroFeed Studio';

  drawPdfHeader(
    doc,
    en ? 'Plant Mixing Batch Order' : 'Orden de Mezcla (Batida)',
    `${title}  |  ${order.batchSizeKg} kg ${en ? 'AF' : 'MN'}  |  Tol. ±${order.tolerancePct}%`,
    facility
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 28);
  doc.text(
    `${en ? 'Total batch cost' : 'Costo total batida'}: ${formatMoneyIntl(order.totalCostPYG, currency, rates, 0, prefs?.language)}   |   ${formatMoneyIntl(order.costPerKgPYG, currency, rates, undefined, prefs?.language)}/kg`,
    14,
    37
  );

  let y = 44;
  if (meta?.lotNumber || meta?.operator) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(78, 92, 99);
    const metaLine = [
      meta.lotNumber ? `${en ? 'Lot' : 'Lote'}: ${meta.lotNumber}` : '',
      meta.operator ? `${en ? 'Plant / Operator' : 'Planta / Operario'}: ${meta.operator}` : '',
    ]
      .filter(Boolean)
      .join('   |   ');
    doc.text(metaLine, 14, y);
    y += 7;
  }

  doc.setFillColor(22, 32, 38);
  doc.rect(14, y, 182, 7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(240, 244, 246);
  doc.text('#', 16.5, y + 4.8);
  doc.text(en ? 'Ingredient' : 'Ingrediente', 24, y + 4.8);
  doc.text(en ? 'Stage' : 'Etapa', 94, y + 4.8);
  doc.text(en ? 'Target kg' : 'Obj. kg', 143, y + 4.8, { align: 'right' });
  doc.text(en ? 'Window kg' : 'Ventana kg', 171, y + 4.8, { align: 'right' });
  doc.text(en ? 'Cum.' : 'Acum.', 193.5, y + 4.8, { align: 'right' });
  y += 7;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  order.steps.forEach((s, idx) => {
    if (y > 266) {
      doc.addPage();
      y = 18;
    }
    if (idx % 2 === 1) {
      doc.setFillColor(247, 248, 249);
      doc.rect(14, y, 182, 6, 'F');
    }
    doc.setTextColor(20, 30, 36);
    doc.text(String(s.order), 16.5, y + 4.2);
    doc.text(s.name.slice(0, 36), 24, y + 4.2);
    doc.text(s.stageLabel.slice(0, 22), 94, y + 4.2);
    doc.setFont('helvetica', 'bold');
    doc.text(s.targetKg.toFixed(2), 143, y + 4.2, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.text(`${s.minKg.toFixed(1)}–${s.maxKg.toFixed(1)}`, 171, y + 4.2, { align: 'right' });
    doc.text(s.cumulativeKg.toFixed(1), 193.5, y + 4.2, { align: 'right' });
    y += 6;
  });

  if (meta?.notes) {
    y += 6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(20, 30, 36);
    doc.text(`${en ? 'Notes' : 'Observaciones'}: ${meta.notes.slice(0, 110)}`, 14, y);
  }

  y += 7;
  doc.setFontSize(7.8);
  doc.setTextColor(86, 99, 106);
  for (const note of order.mixingNotes) {
    if (y > 278) break;
    doc.text(`• ${note.slice(0, 112)}`, 14, y);
    y += 4.5;
  }

  drawPdfFooters(doc, `AgroFeed Studio  |  ${facility}`);
  return doc;
}

export async function exportBatchOrderPDFAsync(
  order: BatchOrder,
  title: string,
  currency: Currency,
  exchangeRate: number,
  meta?: BatchExportMeta,
  prefs?: Partial<AppPreferences>
): Promise<ExportOutcome> {
  const doc = buildBatchOrderDoc(order, title, currency, exchangeRate, meta, prefs);
  const lotSuffix = meta?.lotNumber ? `_${meta.lotNumber.replace(/[^a-zA-Z0-9_-]/g, '')}` : '';
  const filename = `AgroFeed_Batch_${order.batchSizeKg}kg${lotSuffix}_${new Date().toISOString().slice(0, 10)}.pdf`;
  return savePdfExport(doc, filename, title);
}

export async function exportBatchOrderCSVAsync(
  order: BatchOrder,
  currency: Currency,
  exchangeRate: number,
  meta?: BatchExportMeta,
  prefs?: Partial<AppPreferences>
): Promise<ExportOutcome> {
  const csv = buildBatchOrderCSV(order, currency, exchangeRate, meta, prefs);
  const filename = `AgroFeed_Batch_${order.batchSizeKg}kg_${new Date().toISOString().slice(0, 10)}.csv`;
  return saveTextExport(filename, csv, 'text/csv;charset=utf-8', filename);
}

export async function shareBatchOrder(
  order: BatchOrder,
  title: string,
  currency: Currency,
  exchangeRate: number,
  meta?: BatchExportMeta,
  prefs?: Partial<AppPreferences>
): Promise<'shared' | 'copied'> {
  const summary = buildWhatsAppBatchSummary(order, title, currency, exchangeRate, meta, prefs);
  const doc = buildBatchOrderDoc(order, title, currency, exchangeRate, meta, prefs);
  return shareTextOrFile({
    title: `${prefs?.language === 'en' ? 'Batch Order' : 'Orden de batida'} — ${title}`,
    text: summary,
    filename: `AgroFeed_Batch_${order.batchSizeKg}kg.pdf`,
    pdfDoc: doc,
  });
}

export function buildMultiBlendCSV(
  blend: MultiBlendResult,
  currency: Currency,
  exchangeRate: number,
  prefs?: Partial<AppPreferences>
): string {
  const en = prefs?.language === 'en';
  const rates = getRates(currency, exchangeRate, prefs?.fxRatesPYG);
  const header = [
    en ? 'Raw material' : 'Materia prima',
    en ? 'Total kg' : 'kg totales',
    en ? 'Tons' : 'Toneladas',
    en ? '% of plan' : '% del consolidado',
    `${en ? 'Cost' : 'Costo'} ${currency}`,
  ];
  const lines = [header.map(csvCell).join(',')];
  for (const row of blend.ingredients) {
    lines.push(
      [
        row.name,
        row.kg.toFixed(1),
        row.tons.toFixed(3),
        row.sharePct.toFixed(2),
        moneyUnitStr(row.costPYG, currency, rates, CURRENCY_META[currency].defaultDecimals > 1 ? 2 : 0),
      ]
        .map(csvCell)
        .join(',')
    );
  }
  lines.push('');
  lines.push(
    [
      'TOTAL',
      (blend.totalTons * 1000).toFixed(1),
      blend.totalTons.toFixed(2),
      '100.00',
      moneyUnitStr(blend.totalCostPYG, currency, rates, CURRENCY_META[currency].defaultDecimals > 1 ? 2 : 0),
    ]
      .map(csvCell)
      .join(',')
  );
  return '\uFEFF' + lines.join('\r\n');
}

export async function exportMultiBlendPDFAsync(
  blend: MultiBlendResult,
  currency: Currency,
  exchangeRate: number,
  prefs?: Partial<AppPreferences>
): Promise<ExportOutcome> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const en = prefs?.language === 'en';
  const rates = getRates(currency, exchangeRate, prefs?.fxRatesPYG);
  const facility = prefs?.facilityName || 'AgroFeed Studio';

  drawPdfHeader(
    doc,
    en ? 'Consolidated Purchasing Plan' : 'Lista Consolidada de Compras',
    `${en ? 'Total volume' : 'Volumen total'}: ${blend.totalTons} t  |  ${currency}`,
    facility
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 28);
  doc.text(
    `${en ? 'Total cost' : 'Costo total'}: ${formatMoneyIntl(blend.totalCostPYG, currency, rates, 0, prefs?.language)}   |   ${en ? 'Average' : 'Promedio'}: ${formatMoneyIntl(blend.avgCostPerTonPYG, currency, rates, 0, prefs?.language)}/t`,
    14,
    38
  );

  let y = 46;
  doc.setFillColor(22, 32, 38);
  doc.rect(14, y, 182, 7, 'F');
  doc.setFontSize(7.8);
  doc.setTextColor(240, 244, 246);
  doc.text(en ? 'Raw material' : 'Materia prima', 16.5, y + 4.8);
  doc.text('kg', 120, y + 4.8, { align: 'right' });
  doc.text('t', 142, y + 4.8, { align: 'right' });
  doc.text('%', 160, y + 4.8, { align: 'right' });
  doc.text(`${en ? 'Cost' : 'Costo'} (${currency})`, 193.5, y + 4.8, { align: 'right' });
  y += 7;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  blend.ingredients.forEach((row, idx) => {
    if (y > 274) {
      doc.addPage();
      y = 18;
    }
    if (idx % 2 === 1) {
      doc.setFillColor(247, 248, 249);
      doc.rect(14, y, 182, 5.8, 'F');
    }
    doc.setTextColor(20, 30, 36);
    doc.text(row.name.slice(0, 48), 16.5, y + 4.1);
    doc.text(row.kg.toLocaleString(en ? 'en-US' : 'es-PY'), 120, y + 4.1, { align: 'right' });
    doc.text(row.tons.toFixed(3), 142, y + 4.1, { align: 'right' });
    doc.text(`${row.sharePct.toFixed(1)}%`, 160, y + 4.1, { align: 'right' });
    doc.text(formatMoneyIntl(row.costPYG, currency, rates, 0, prefs?.language), 193.5, y + 4.1, { align: 'right' });
    y += 5.8;
  });

  drawPdfFooters(doc, `AgroFeed Studio  |  ${facility}`);
  return savePdfExport(doc, `AgroFeed_Purchasing_${blend.totalTons}t_${new Date().toISOString().slice(0, 10)}.pdf`);
}
