import { jsPDF } from 'jspdf';
import { formatMoney } from '../data';
import type { FormulationConfig, FormulationResult } from '../domain/types';

function csvCell(value: string | number | null | undefined): string {
  const s = value == null ? '' : String(value);
  return `"${s.replace(/"/g, '""')}"`;
}

/**
 * Pure CSV builder — preserves exact parity with formulated cost INCLUDING fixed values
 * and strict MN/MS columns for vacunos.
 */
export function buildFormulaCSV(result: FormulationResult, config: FormulationConfig): string {
  const ex = config.exchangeRate;
  const cur = config.currency;
  const header = [
    'Ingrediente',
    'Tipo',
    `% ${result.basis}`,
    '% MS',
    '% MN',
    'MS %',
    result.species === 'vacunos' ? 'kg MS/día' : '',
    result.species === 'vacunos' ? 'kg MN/día' : '',
    `Precio ${cur}/kg (${result.basis})`,
    `Aporte ${cur}/kg`,
    '% del costo',
  ].filter(Boolean);

  const lines = [header.map(csvCell).join(',')];

  for (const r of result.rows) {
    const priceUnit = r.pricePerKgBasisPYG != null ? (cur === 'USD' ? (r.pricePerKgBasisPYG / ex).toFixed(4) : Math.round(r.pricePerKgBasisPYG)) : '';
    const costUnit = r.costPerKgBasisPYG != null ? (cur === 'USD' ? (r.costPerKgBasisPYG / ex).toFixed(4) : r.costPerKgBasisPYG.toFixed(2)) : '';
    const cells = [
      r.name,
      r.isFixed ? 'Fijo / Aditivo' : 'Variable',
      r.pct.toFixed(3),
      r.pctMS.toFixed(3),
      r.pctMN.toFixed(3),
      r.dmPct.toFixed(1),
      ...(result.species === 'vacunos' ? [r.kgMSday ?? '', r.kgMNday ?? ''] : []),
      priceUnit,
      costUnit,
      r.costSharePct.toFixed(2),
    ];
    lines.push(cells.map(csvCell).join(','));
  }

  const totalCost = cur === 'USD' ? +(result.costPerKgBasisPYG / ex).toFixed(4) : +result.costPerKgBasisPYG.toFixed(2);
  lines.push('');
  lines.push(['TOTAL', result.basis, '100.000', '', '', '', '', totalCost, '100.00'].map(csvCell).join(','));
  return '\uFEFF' + lines.join('\r\n');
}

export function buildFormulaJSON(result: FormulationResult, config: FormulationConfig): string {
  return JSON.stringify(
    {
      app: 'AgroFeed Studio',
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      species: result.species,
      basis: result.basis,
      currency: config.currency,
      exchangeRatePYG: config.exchangeRate,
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

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function exportFormulaPDF(result: FormulationResult, config: FormulationConfig, title: string): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const cur = config.currency;
  const ex = config.exchangeRate;

  doc.setFillColor(17, 33, 27);
  doc.rect(0, 0, 210, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.text('AgroFeed Studio — Reporte de Formulación', 14, 12);
  doc.setFontSize(9);
  doc.text(`${title} · Base ${result.basis} · ${new Date().toLocaleDateString('es-PY')}`, 14, 18);

  doc.setTextColor(17, 33, 27);
  doc.setFontSize(11);
  doc.text(`Costo (${result.basis}): ${formatMoney(result.costPerKgBasisPYG, cur, ex)}/kg  |  ${formatMoney(result.costPerTonBasisPYG, cur, ex)}/t`, 14, 34);
  if (result.species === 'vacunos') {
    doc.setFontSize(9);
    doc.text(`Costo MN (como ofrecido): ${formatMoney(result.costPerKgMNPYG, cur, ex)}/kg  |  CMS: ${result.cmsKgDay ?? '—'} kg MS/día`, 14, 40);
  }

  let y = result.species === 'vacunos' ? 49 : 44;
  doc.setFontSize(9);
  doc.setTextColor(82, 97, 91);
  doc.text('Ingrediente', 14, y);
  doc.text(`% ${result.basis}`, 108, y, { align: 'right' });
  doc.text('% MN', 128, y, { align: 'right' });
  doc.text(`${cur}/kg`, 162, y, { align: 'right' });
  doc.text(`Aporte`, 194, y, { align: 'right' });
  y += 2;
  doc.setDrawColor(221, 224, 216);
  doc.line(14, y, 196, y);
  y += 5;

  doc.setTextColor(17, 33, 27);
  for (const r of result.rows) {
    if (y > 272) {
      doc.addPage();
      y = 20;
    }
    doc.text((r.isFixed ? `${r.name} (fijo)` : r.name).slice(0, 44), 14, y);
    doc.text(r.pct.toFixed(2), 108, y, { align: 'right' });
    doc.text(r.pctMN.toFixed(2), 128, y, { align: 'right' });
    doc.text(r.pricePerKgBasisPYG != null ? formatMoney(r.pricePerKgBasisPYG, cur, ex) : '—', 162, y, { align: 'right' });
    doc.text(r.costPerKgBasisPYG != null ? formatMoney(r.costPerKgBasisPYG, cur, ex) : '—', 194, y, { align: 'right' });
    y += 5.5;
  }

  y += 4;
  if (y > 250) {
    doc.addPage();
    y = 20;
  }
  doc.setFontSize(11);
  doc.text('Balance Nutricional', 14, y);
  y += 6;
  doc.setFontSize(8.5);
  for (const n of result.nutrients) {
    if (y > 280) {
      doc.addPage();
      y = 20;
    }
    doc.text(`${n.label} (${n.unit})`, 14, y);
    doc.text(`Objetivo: ${n.targetMin ?? '—'}`, 108, y);
    doc.text(`Aporte: ${n.actual ?? '—'}`, 146, y);
    doc.text(n.status.toUpperCase(), 194, y, { align: 'right' });
    y += 5;
  }

  doc.save(`AgroFeed_${result.species}_${config.phase}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export interface BatchExportMeta {
  lotNumber?: string;
  operator?: string;
  notes?: string;
}

export function buildWhatsAppBatchSummary(
  order: import('../domain/types').BatchOrder,
  title: string,
  currency: 'PYG' | 'USD',
  exchangeRate: number,
  meta?: BatchExportMeta
): string {
  const lines = [
    `*AgroFeed Studio — Orden de Batida*`,
    `${title} · ${order.batchSizeKg.toLocaleString('es-PY')} kg MN`,
    ...(meta?.lotNumber ? [`Lote: ${meta.lotNumber}`] : []),
    ...(meta?.operator ? [`Planta / Operario: ${meta.operator}`] : []),
    `Costo: ${formatMoney(order.totalCostPYG, currency, exchangeRate, 0)} (${formatMoney(order.costPerKgPYG, currency, exchangeRate)}/kg)`,
    '',
    ...order.steps.map((s) => `${s.order}. ${s.name}: *${s.targetKg.toFixed(2)} kg* (${s.minKg.toFixed(1)}–${s.maxKg.toFixed(1)})`),
    ...(meta?.notes ? ['', `Obs.: ${meta.notes}`] : []),
  ];
  return lines.join('\n');
}

export function buildBatchOrderCSV(
  order: import('../domain/types').BatchOrder,
  currency: 'PYG' | 'USD',
  exchangeRate: number,
  meta?: BatchExportMeta
): string {
  const lines: string[] = [];
  if (meta?.lotNumber || meta?.operator || meta?.notes) {
    lines.push(['Lote', meta.lotNumber ?? '', 'Operario / Planta', meta.operator ?? '', 'Observaciones', meta.notes ?? ''].map(csvCell).join(','));
  }
  const header = [
    'Orden',
    'Etapa',
    'Ingrediente',
    '% MN',
    'Objetivo kg',
    'Mínimo kg',
    'Máximo kg',
    'Acumulado kg',
    `Costo ${currency}`,
  ];
  lines.push(header.map(csvCell).join(','));
  for (const s of order.steps) {
    const cost = currency === 'USD' ? (s.costPYG / Math.max(exchangeRate, 1)).toFixed(2) : Math.round(s.costPYG);
    lines.push(
      [s.order, s.stageLabel, s.name, s.pct.toFixed(2), s.targetKg.toFixed(2), s.minKg.toFixed(2), s.maxKg.toFixed(2), s.cumulativeKg.toFixed(2), cost]
        .map(csvCell)
        .join(',')
    );
  }
  const total = currency === 'USD' ? (order.totalCostPYG / Math.max(exchangeRate, 1)).toFixed(2) : Math.round(order.totalCostPYG);
  lines.push('');
  lines.push(['TOTAL', `${order.batchSizeKg} kg`, `Tol ±${order.tolerancePct}%`, '100.00', order.batchSizeKg.toFixed(2), '', '', '', total].map(csvCell).join(','));
  return '\uFEFF' + lines.join('\r\n');
}

function buildBatchOrderDoc(
  order: import('../domain/types').BatchOrder,
  title: string,
  currency: 'PYG' | 'USD',
  exchangeRate: number,
  meta?: BatchExportMeta
): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setFillColor(17, 33, 27);
  doc.rect(0, 0, 210, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.text('AgroFeed Studio — Orden de Mezcla (Batida)', 14, 12);
  doc.setFontSize(9);
  doc.text(`${title} · ${order.batchSizeKg} kg MN · Tol. ±${order.tolerancePct}% · ${new Date().toLocaleDateString('es-PY')}`, 14, 18);

  doc.setTextColor(17, 33, 27);
  doc.setFontSize(10);
  doc.text(`Costo total batida: ${formatMoney(order.totalCostPYG, currency, exchangeRate, 0)}  |  ${formatMoney(order.costPerKgPYG, currency, exchangeRate)}/kg MN`, 14, 33);

  let y = 42;
  if (meta?.lotNumber || meta?.operator) {
    doc.setFontSize(9);
    doc.setTextColor(82, 97, 91);
    const metaLine = [
      meta.lotNumber ? `Lote: ${meta.lotNumber}` : '',
      meta.operator ? `Planta / Operario: ${meta.operator}` : '',
    ].filter(Boolean).join('   |   ');
    doc.text(metaLine, 14, 39);
    y = 46;
  }

  doc.setFontSize(8.5);
  doc.setTextColor(82, 97, 91);
  doc.text('#', 14, y);
  doc.text('Ingrediente', 22, y);
  doc.text('Etapa', 92, y);
  doc.text('Obj. kg', 144, y, { align: 'right' });
  doc.text('Ventana kg', 173, y, { align: 'right' });
  doc.text('Acum.', 196, y, { align: 'right' });
  y += 2;
  doc.line(14, y, 196, y);
  y += 5;

  doc.setTextColor(17, 33, 27);
  for (const s of order.steps) {
    if (y > 268) {
      doc.addPage();
      y = 20;
    }
    doc.text(String(s.order), 14, y);
    doc.text(s.name.slice(0, 34), 22, y);
    doc.text(s.stageLabel.slice(0, 22), 92, y);
    doc.text(s.targetKg.toFixed(2), 144, y, { align: 'right' });
    doc.text(`${s.minKg.toFixed(1)}–${s.maxKg.toFixed(1)}`, 173, y, { align: 'right' });
    doc.text(s.cumulativeKg.toFixed(1), 196, y, { align: 'right' });
    y += 5.5;
  }

  if (meta?.notes) {
    y += 4;
    doc.setFontSize(8.5);
    doc.setTextColor(17, 33, 27);
    doc.text(`Observaciones: ${meta.notes.slice(0, 110)}`, 14, y);
    y += 3;
  }

  y += 5;
  doc.setFontSize(8);
  doc.setTextColor(82, 97, 91);
  for (const note of order.mixingNotes) {
    if (y > 282) break;
    doc.text(`• ${note.slice(0, 112)}`, 14, y);
    y += 4.5;
  }
  return doc;
}

export function exportBatchOrderPDF(
  order: import('../domain/types').BatchOrder,
  title: string,
  currency: 'PYG' | 'USD',
  exchangeRate: number,
  meta?: BatchExportMeta
): void {
  const doc = buildBatchOrderDoc(order, title, currency, exchangeRate, meta);
  const lotSuffix = meta?.lotNumber ? `_${meta.lotNumber.replace(/[^a-zA-Z0-9_-]/g, '')}` : '';
  doc.save(`AgroFeed_Batida_${order.batchSizeKg}kg${lotSuffix}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export async function shareBatchOrder(
  order: import('../domain/types').BatchOrder,
  title: string,
  currency: 'PYG' | 'USD',
  exchangeRate: number,
  meta?: BatchExportMeta
): Promise<'shared' | 'copied'> {
  const summary = buildWhatsAppBatchSummary(order, title, currency, exchangeRate, meta);
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const doc = buildBatchOrderDoc(order, title, currency, exchangeRate, meta);
      const blob = doc.output('blob');
      const file = new File([blob], `AgroFeed_Batida_${order.batchSizeKg}kg.pdf`, { type: 'application/pdf' });
      const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
      if (nav.canShare?.({ files: [file] })) {
        await navigator.share({ title: `Orden de batida — ${title}`, text: summary, files: [file] });
        return 'shared';
      }
      await navigator.share({ title: `Orden de batida — ${title}`, text: summary });
      return 'shared';
    } catch {
      // fall through to clipboard copy
    }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(summary);
  }
  return 'copied';
}

export function buildMultiBlendCSV(
  blend: import('../domain/types').MultiBlendResult,
  currency: 'PYG' | 'USD',
  exchangeRate: number
): string {
  const header = ['Materia prima', 'kg totales', 'Toneladas', '% del consolidado', `Costo ${currency}`];
  const lines = [header.map(csvCell).join(',')];
  for (const row of blend.ingredients) {
    const cost = currency === 'USD' ? (row.costPYG / Math.max(exchangeRate, 1)).toFixed(2) : Math.round(row.costPYG);
    lines.push([row.name, row.kg.toFixed(1), row.tons.toFixed(3), row.sharePct.toFixed(2), cost].map(csvCell).join(','));
  }
  const total = currency === 'USD' ? (blend.totalCostPYG / Math.max(exchangeRate, 1)).toFixed(2) : Math.round(blend.totalCostPYG);
  lines.push('');
  lines.push(['TOTAL', (blend.totalTons * 1000).toFixed(1), blend.totalTons.toFixed(2), '100.00', total].map(csvCell).join(','));
  return '\uFEFF' + lines.join('\r\n');
}

export function exportMultiBlendPDF(
  blend: import('../domain/types').MultiBlendResult,
  currency: 'PYG' | 'USD',
  exchangeRate: number
): void {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setFillColor(17, 33, 27);
  doc.rect(0, 0, 210, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.text('AgroFeed Studio — Lista Consolidada de Compras', 14, 12);
  doc.setFontSize(9);
  doc.text(`Total: ${blend.totalTons} t · ${new Date().toLocaleDateString('es-PY')}`, 14, 18);

  doc.setTextColor(17, 33, 27);
  doc.setFontSize(10);
  doc.text(
    `Costo total: ${formatMoney(blend.totalCostPYG, currency, exchangeRate, 0)}  |  Promedio: ${formatMoney(blend.avgCostPerTonPYG, currency, exchangeRate, 0)}/t`,
    14,
    33
  );

  let y = 43;
  doc.setFontSize(9);
  doc.setTextColor(82, 97, 91);
  doc.text('Materia prima', 14, y);
  doc.text('kg', 120, y, { align: 'right' });
  doc.text('t', 142, y, { align: 'right' });
  doc.text('% lote', 162, y, { align: 'right' });
  doc.text(`Costo (${currency})`, 196, y, { align: 'right' });
  y += 2;
  doc.line(14, y, 196, y);
  y += 5;

  doc.setTextColor(17, 33, 27);
  for (const row of blend.ingredients) {
    if (y > 278) {
      doc.addPage();
      y = 20;
    }
    doc.text(row.name.slice(0, 48), 14, y);
    doc.text(row.kg.toLocaleString('es-PY'), 120, y, { align: 'right' });
    doc.text(row.tons.toFixed(3), 142, y, { align: 'right' });
    doc.text(`${row.sharePct.toFixed(1)}%`, 162, y, { align: 'right' });
    doc.text(formatMoney(row.costPYG, currency, exchangeRate, 0), 196, y, { align: 'right' });
    y += 5.5;
  }
  doc.save(`AgroFeed_Compras_${blend.totalTons}t_${new Date().toISOString().slice(0, 10)}.pdf`);
}
