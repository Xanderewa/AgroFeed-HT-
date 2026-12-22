import test from 'node:test';
import assert from 'node:assert/strict';
import { BASE_INGREDIENTS, PRESET_RECIPES, REFERENCE_PRICES_PYG } from '../data';
import { buildConfigFromPreset, getDefaultPreset } from './presets';
import { formulateRation, readNutrient } from './lp-engine';
import { calculateEconomics, calculateMultiBlend } from './analytics';
import { buildFormulaCSV } from '../io/exporters';
import { interpolateBilinear, resolveRequirements } from './requirements';
import type { SavedScenario } from '../domain/types';

test('data integrity: corrected mineral P available never exceeds P total', () => {
  for (const ing of BASE_INGREDIENTS) {
    const pDisp = ing.minerals?.p_disponible;
    const pTot = ing.minerals?.p_total;
    if (typeof pDisp === 'number' && typeof pTot === 'number') {
      assert.ok(pDisp <= pTot, `${ing.id}: p_disponible (${pDisp}) > p_total (${pTot})`);
    }
  }
});

test('data integrity: dairy products have positive swine NE and feathers 84 differs from 80', () => {
  const suero = BASE_INGREDIENTS.find((i) => i.id === 'suero_leche_polvo');
  const leche = BASE_INGREDIENTS.find((i) => i.id === 'leche_desnatada_polvo');
  const p80 = BASE_INGREDIENTS.find((i) => i.id === 'harina_plumas_80');
  const p84 = BASE_INGREDIENTS.find((i) => i.id === 'harina_plumas_84');
  assert.ok((suero?.energy?.en_cerdos ?? 0) > 0);
  assert.ok((leche?.energy?.en_cerdos ?? 0) > 0);
  assert.notEqual(p80?.composition?.pb, p84?.composition?.pb);
});

test('data integrity: alfalfa_verde and brachiaria forages have filled PB/Ca/P/PDR', () => {
  const alfalfa = BASE_INGREDIENTS.find((i) => i.id === 'alfalfa_verde');
  const briz = BASE_INGREDIENTS.find((i) => i.id === 'brizantha_0_30');
  assert.ok(typeof alfalfa?.composition?.pb === 'number' && alfalfa.composition.pb > 10);
  assert.ok(typeof briz?.minerals?.ca_total === 'number' && briz.minerals.ca_total > 0);
  assert.ok(typeof briz?.minerals?.p_total === 'number' && briz.minerals.p_total > 0);
  assert.ok(typeof briz?.composition?.pdr_pb === 'number' && briz.composition.pdr_pb > 0);
});

test('broiler preset solves feasibly, sums to 100%, and includes fixed premix cost in CSV', () => {
  const cfg = buildConfigFromPreset(getDefaultPreset('aves'));
  const res = formulateRation(cfg, BASE_INGREDIENTS);
  assert.equal(res.feasible, true);
  assert.ok(res.costPerKgBasisPYG > 0);
  const sumPct = res.rows.reduce((s, r) => s + r.pct, 0);
  assert.ok(Math.abs(sumPct - 100) < 0.05, `Expected ~100%, got ${sumPct}`);

  const premixRow = res.rows.find((r) => r.isFixed);
  assert.ok(premixRow && (premixRow.costPerKgBasisPYG ?? 0) > 0, 'Fixed premix must carry real cost');

  const csv = buildFormulaCSV(res, cfg);
  assert.ok(csv.includes('Premix vitamínico-mineral aves'));
  assert.ok(csv.includes('18500'), 'CSV must preserve fixed premix price instead of zeroing it');
  assert.ok(csv.includes('74.00'), 'CSV must include 0.4% x 18500 = 74 Gs/kg fixed premix contribution');
});

test('phytase credit reduces formulated cost or maintains feasibility on broiler diet', () => {
  const baseCfg = buildConfigFromPreset(getDefaultPreset('aves'));
  const baseRes = formulateRation(baseCfg, BASE_INGREDIENTS);
  const phytCfg = {
    ...baseCfg,
    fixedValues: [
      ...baseCfg.fixedValues,
      { id: 'fv_phyt', name: 'Fitasa 500 FTU', type: 'fitasa' as const, pct: 0.01, price: 45000, fitasaFtu: 500 },
    ],
  };
  const phytRes = formulateRation(phytCfg, BASE_INGREDIENTS);
  assert.equal(phytRes.feasible, true);
  assert.ok(phytRes.costPerKgBasisPYG <= baseRes.costPerKgBasisPYG + 20);
});

test('swine and cattle presets solve cleanly with strict MN/MS separation', () => {
  const pigRes = formulateRation(buildConfigFromPreset(getDefaultPreset('cerdos')), BASE_INGREDIENTS);
  assert.equal(pigRes.feasible, true);
  assert.equal(pigRes.basis, 'MN');

  const cowCfg = buildConfigFromPreset(getDefaultPreset('vacunos'));
  const cowRes = formulateRation(cowCfg, BASE_INGREDIENTS);
  assert.equal(cowRes.feasible, true);
  assert.equal(cowRes.basis, 'MS');
  assert.ok(cowRes.rumen && cowRes.rumen.ureaPctMS <= 1.01, 'Urea must respect 1% DM cap');
  const sumMS = cowRes.rows.reduce((s, r) => s + r.pctMS, 0);
  const sumMN = cowRes.rows.reduce((s, r) => s + r.pctMN, 0);
  assert.ok(Math.abs(sumMS - 100) < 0.1, `Expected MS ~100%, got ${sumMS}`);
  assert.ok(Math.abs(sumMN - 100) < 0.1, `Expected MN ~100%, got ${sumMN}`);
});

test('all 14 preset recipes solve without crashing', () => {
  for (const preset of PRESET_RECIPES) {
    const cfg = buildConfigFromPreset(preset, REFERENCE_PRICES_PYG);
    const res = formulateRation(cfg, BASE_INGREDIENTS);
    assert.equal(typeof res.feasible, 'boolean', `Recipe ${preset.id}`);
    if (res.feasible) {
      assert.ok(res.costPerKgBasisPYG > 0, `Recipe ${preset.id} cost > 0`);
    }
  }
});

test('infeasible single-ingredient configuration fails gracefully', () => {
  const cfg = buildConfigFromPreset(getDefaultPreset('aves'));
  cfg.activeIngredientIds = ['maiz_grano_media'];
  const res = formulateRation(cfg, BASE_INGREDIENTS);
  assert.equal(res.feasible, false);
  assert.ok(res.warnings.length > 0);
});

test('readNutrient distinguishes true zero from missing', () => {
  const salt = BASE_INGREDIENTS.find((i) => i.id === 'sal_comun')!;
  assert.equal(readNutrient(salt, 'em_kcal_kg', 'aves'), 0);
});

test('BR-CORTE interpolation and economics handle edge cases safely', () => {
  const interp = interpolateBilinear(
    [
      [100, 1, 10],
      [100, 2, 20],
      [200, 1, 30],
      [200, 2, 40],
    ],
    150,
    1.5
  );
  assert.equal(interp[2], 25);

  const req = resolveRequirements({
    species: 'vacunos',
    category: 'terneros',
    phase: 'todos',
    weight: 200,
    gmd: 0.6,
  });
  assert.ok(req.raw && req.raw.rdp_g < 250, 'Smoothed terneros 200kg RDP outlier');

  const econZero = calculateEconomics({
    species: 'aves',
    mode: 'carne',
    costPerKgPYG: 0,
    dailyIntakeKg: 0,
    dailyGainKg: 0,
    salePricePerUnitPYG: 0,
    headCount: 1000,
    days: 42,
  });
  assert.equal(econZero.costPerUnitOutputPYG, null);
  assert.equal(econZero.feedConversion, null);
});

test('multi-blend aggregates across aves, cerdos, and vacunos', () => {
  const mk = (sp: 'aves' | 'cerdos' | 'vacunos', id: string): SavedScenario => {
    const cfg = buildConfigFromPreset(getDefaultPreset(sp));
    return {
      id,
      nombre: id,
      fecha: new Date().toISOString(),
      config: cfg,
      result: formulateRation(cfg, BASE_INGREDIENTS),
    };
  };
  const scA = mk('aves', 'a1');
  const scC = mk('cerdos', 'c1');
  const scV = mk('vacunos', 'v1');
  const mb = calculateMultiBlend(
    [
      { scenarioId: 'a1', nombre: 'a1', species: 'aves', tons: 2 },
      { scenarioId: 'c1', nombre: 'c1', species: 'cerdos', tons: 3 },
      { scenarioId: 'v1', nombre: 'v1', species: 'vacunos', tons: 5 },
    ],
    [scA, scC, scV]
  );
  assert.equal(mb.totalTons, 10);
  assert.ok(mb.totalCostPYG > 0);
  assert.ok(mb.ingredients.length > 0);
});

import { estimateNetEnergyFromTables, getEnTablesCount } from './energy-net';
import { getRecommendationLimit } from './recommendations';
import { buildBatchOrder } from './batch-order';
import { computeShadowPrices, runPriceSensitivity } from './sensitivity';
import { buildBackupPayload, restoreFromBackupPayload } from './storage';
import { buildBatchOrderCSV, buildMultiBlendCSV, buildWhatsAppBatchSummary } from '../io/exporters';
import { buildCostValueScatter, buildRadar3DMetrics, computeSensitivitySurface } from './lab3d';
import { compareSavingsAgainstManualCost, compareSavingsAgainstScenario } from './savings';
import { adjustLotMoistureAndPrice, evaluateStockCoverage } from './lot-adjust';
import { buildMineralSupplement, calculateTHI } from './field-tools';

test('en-tables: Rostagno 2024 tables resolve EN kcal/kg for aves and cerdos', () => {
  assert.equal(getEnTablesCount(), 47);
  const enAves = estimateNetEnergyFromTables('aves', 3000, 'broilers');
  assert.ok(enAves && enAves.enKcalKg > 2000 && enAves.enKcalKg < 2800);
  const enCerdos = estimateNetEnergyFromTables('cerdos', 3200, 'machos_castrados');
  assert.ok(enCerdos && enCerdos.enKcalKg > 2000);
  assert.equal(estimateNetEnergyFromTables('vacunos', 2.8), null);
});

test('recommendations: sorgo and maiz limits read from real table metadata', () => {
  const maiz = BASE_INGREDIENTS.find((i) => i.id === 'maiz_grano_media')!;
  const sorgo = BASE_INGREDIENTS.find((i) => i.id === 'sorgo_grano')!;
  assert.equal(getRecommendationLimit(maiz, 'aves', 'broilers', 'pre_inicial'), 70);
  assert.equal(getRecommendationLimit(sorgo, 'aves', 'broilers', 'inicial'), 65);
});

test('ideal protein and dEB constraints solve cleanly on broiler preset', () => {
  const cfg = buildConfigFromPreset(getDefaultPreset('aves'));
  cfg.idealProteinActive = true;
  cfg.debTarget = 220;
  const res = formulateRation(cfg, BASE_INGREDIENTS);
  assert.equal(res.feasible, true);
  assert.ok(res.enEstimate && res.enEstimate.enKcalKg > 2000);
  assert.ok(res.debActual != null && Number.isFinite(res.debActual));
});

test('shadow prices and sensitivity sweep produce monotonic break-even insights', () => {
  const cfg = buildConfigFromPreset(getDefaultPreset('aves'));
  const res = formulateRation(cfg, BASE_INGREDIENTS);
  const shadows = computeShadowPrices(cfg, res, BASE_INGREDIENTS);
  assert.ok(Array.isArray(shadows));
  for (const s of shadows) {
    assert.ok(s.breakEvenPricePYG <= s.currentPricePYG);
    assert.ok(s.shadowPricePYG >= 0);
  }

  const sweep = runPriceSensitivity('maiz_grano_media', cfg, BASE_INGREDIENTS);
  assert.ok(sweep && sweep.points.length === 11);
  const low = sweep!.points[0];
  const high = sweep!.points[sweep!.points.length - 1];
  assert.ok(low.costPerTonBasisPYG <= high.costPerTonBasisPYG + 5000);
});

test('batch order builds valid as-fed loading sequence with CSV export', () => {
  const cfg = buildConfigFromPreset(getDefaultPreset('vacunos'));
  const res = formulateRation(cfg, BASE_INGREDIENTS);
  assert.ok(res.rumen && typeof res.rumen.acidosisRisk === 'string');

  const order = buildBatchOrder(res.rows, 1000, 1.0);
  assert.equal(order.batchSizeKg, 1000);
  assert.ok(order.steps.length === res.rows.length);
  const lastCum = order.steps[order.steps.length - 1].cumulativeKg;
  assert.ok(Math.abs(lastCum - 1000) < 1.5, `Expected ~1000kg cumulative, got ${lastCum}`);
  assert.ok(order.steps[0].minKg <= order.steps[0].targetKg && order.steps[0].maxKg >= order.steps[0].targetKg);

  const csv = buildBatchOrderCSV(order, 'PYG', 7800);
  assert.ok(csv.includes('Objetivo kg') && csv.includes('1000.00'));
});

test('backup payload validation rejects corrupt JSON and multi-blend CSV exports cleanly', () => {
  const bad = restoreFromBackupPayload('{bad json');
  assert.equal(bad.ok, false);
  const wrongApp = restoreFromBackupPayload('{"app":"Other"}');
  assert.equal(wrongApp.ok, false);
  const validJson = buildBackupPayload();
  const okRes = restoreFromBackupPayload(validJson);
  assert.equal(okRes.ok, true);

  const mbCsv = buildMultiBlendCSV(
    { totalTons: 10, totalCostPYG: 25000000, avgCostPerTonPYG: 2500000, ingredients: [{ id: 'm', name: 'Maíz', category: 'energetico', kg: 5000, tons: 5, sharePct: 50, costPYG: 11000000 }] },
    'PYG',
    7800
  );
  assert.ok(mbCsv.includes('Maíz') && mbCsv.includes('25000000'));
});

test('strict Ca and Ca:P cap constrains broilers and growing quail without blocking laying hens', () => {
  const broilerCfg = buildConfigFromPreset(getDefaultPreset('aves'), REFERENCE_PRICES_PYG);
  const broilerRes = formulateRation(broilerCfg, BASE_INGREDIENTS);
  assert.equal(broilerRes.feasible, true);
  const caBroiler = broilerRes.nutrients.find((n) => n.id === 'ca_total_pct')?.actual ?? 0;
  const pDispBroiler = broilerRes.nutrients.find((n) => n.id === 'p_disp_pct')?.actual ?? 0;
  const limestone = broilerRes.rows.find((r) => r.id === 'carbonato_calcitico')?.pct ?? 0;
  assert.ok(caBroiler <= 1.35, `Expected broiler Ca <= 1.35%, got ${caBroiler}`);
  assert.ok(limestone <= 2.25, `Expected broiler limestone <= 2.25%, got ${limestone}`);
  if (pDispBroiler > 0) {
    assert.ok(caBroiler / pDispBroiler <= 2.5, `Expected broiler Ca/P_disp <= 2.5, got ${caBroiler / pDispBroiler}`);
  }

  const quailPreset = PRESET_RECIPES.find((p) => p.id === 'codorniz_jap_cria')!;
  const quailRes = formulateRation(buildConfigFromPreset(quailPreset, REFERENCE_PRICES_PYG), BASE_INGREDIENTS);
  assert.equal(quailRes.feasible, true);
  const caQuail = quailRes.nutrients.find((n) => n.id === 'ca_total_pct')?.actual ?? 0;
  const limestoneQuail = quailRes.rows.find((r) => r.id === 'carbonato_calcitico')?.pct ?? 0;
  assert.ok(caQuail <= 1.3, `Expected growing quail Ca <= 1.3%, got ${caQuail}`);
  assert.ok(limestoneQuail <= 2.25, `Expected growing quail limestone <= 2.25%, got ${limestoneQuail}`);

  const layerPreset = PRESET_RECIPES.find((p) => p.id === 'ponedora_pico')!;
  const layerCfg = buildConfigFromPreset(layerPreset, REFERENCE_PRICES_PYG);
  const layerRes = formulateRation(layerCfg, BASE_INGREDIENTS);
  assert.equal(layerRes.feasible, true);
  const caLayer = layerRes.nutrients.find((n) => n.id === 'ca_total_pct')?.actual ?? 0;
  assert.ok(caLayer >= 3.2, `Expected laying hen Ca >= 3.2%, got ${caLayer}`);
});

test('lab3d analytics produce valid sensitivity surface, radar metrics, and cost-value scatter', () => {
  const cfg = buildConfigFromPreset(getDefaultPreset('aves'), REFERENCE_PRICES_PYG);
  const res = formulateRation(cfg, BASE_INGREDIENTS);
  assert.equal(res.feasible, true);

  const nonFixed = res.rows.filter((r) => !r.isFixed);
  const surface = computeSensitivitySurface(cfg, BASE_INGREDIENTS, nonFixed[0].id, nonFixed[1].id);
  assert.ok(surface && surface.costsPYGPerTon.length === 6);
  assert.ok(surface!.minCost <= surface!.baseCost && surface!.baseCost <= surface!.maxCost);
  for (const row of surface!.costsPYGPerTon) {
    assert.equal(row.length, 6);
    for (const v of row) assert.ok(Number.isFinite(v) && v > 0);
  }

  const radar = buildRadar3DMetrics(res);
  assert.ok(radar.length >= 3);
  for (const m of radar) {
    assert.ok(m.ratio >= 0.25 && m.ratio <= 1.55);
  }

  const scatter = buildCostValueScatter(BASE_INGREDIENTS, REFERENCE_PRICES_PYG, 'aves', cfg.activeIngredientIds);
  assert.ok(scatter.length >= 3);
  for (const pt of scatter) {
    assert.ok(pt.costPerMcalPYG > 0 && pt.costPerKgPBPYG > 0);
  }
});

test('savings comparator computes manual and scenario deltas accurately', () => {
  const cfgA = buildConfigFromPreset(getDefaultPreset('aves'), REFERENCE_PRICES_PYG);
  const resA = formulateRation(cfgA, BASE_INGREDIENTS);
  const scOpt: SavedScenario = { id: 'opt', nombre: 'Opt', fecha: '2026-01-01', config: cfgA, result: resA };

  const manual = compareSavingsAgainstManualCost('Comercial', resA.costPerKgBasisPYG + 500, scOpt, 10);
  assert.equal(Math.round(manual.deltaPerKgPYG), 500);
  assert.equal(Math.round(manual.monthlySavingsPYG), 5_000_000);
  assert.equal(Math.round(manual.annualSavingsPYG), 60_000_000);

  const scExp: SavedScenario = {
    ...scOpt,
    id: 'exp',
    nombre: 'Cara',
    result: { ...resA, costPerKgBasisPYG: resA.costPerKgBasisPYG + 200 },
  };
  const cmp = compareSavingsAgainstScenario(scExp, scOpt, 5);
  assert.equal(Math.round(cmp.deltaPerTonPYG), 200_000);
});

test('lot moisture correction and silo stock coverage compute realistic plant limits', () => {
  const adj = adjustLotMoistureAndPrice(2200, 88, 16);
  assert.equal(adj.actualDmPct, 84);
  assert.ok(adj.equivalentPriceAtRefMoisture > 2200, 'Wetter grain costs more per unit DM');

  const cfg = buildConfigFromPreset(getDefaultPreset('aves'), REFERENCE_PRICES_PYG);
  const res = formulateRation(cfg, BASE_INGREDIENTS);
  const firstVar = res.rows.find((r) => !r.isFixed)!;
  const cov = evaluateStockCoverage(res.rows, { [firstVar.id]: 2.0 }, 1000);
  assert.equal(cov.hasStockData, true);
  assert.equal(cov.limitingIngredient?.id, firstVar.id);
  assert.ok(cov.maxBatches != null && cov.maxBatches > 0);
});

test('THI heat stress and Paraguay mineral supplement validate urea safety and weights', () => {
  assert.equal(calculateTHI(20, 50).level, 'confort');
  assert.ok(calculateTHI(34, 75).level === 'severo' || calculateTHI(34, 75).level === 'critico');

  const safeSupp = buildMineralSupplement({
    animalWeightKg: 350,
    dailyIntakeG: 300,
    saltPct: 30,
    ureaPct: 10,
    concentratePct: 40,
    mineralPackPct: 20,
    saltPricePYG: 1500,
    ureaPricePYG: 6500,
    concentratePricePYG: 2600,
    mineralPackPricePYG: 9500,
    concentratePbPct: 18,
    batchKg: 1000,
  });
  assert.equal(safeSupp.balanced, true);
  assert.equal(safeSupp.ureaSafety, 'seguro');
  assert.ok(safeSupp.costPerHeadDayPYG > 0);

  const toxicSupp = buildMineralSupplement({
    animalWeightKg: 200,
    dailyIntakeG: 600,
    saltPct: 10,
    ureaPct: 25,
    concentratePct: 55,
    mineralPackPct: 10,
    saltPricePYG: 1500,
    ureaPricePYG: 6500,
    concentratePricePYG: 2600,
    mineralPackPricePYG: 9500,
    concentratePbPct: 18,
    batchKg: 1000,
  });
  assert.equal(toxicSupp.ureaSafety, 'alto');
  assert.ok(toxicSupp.warning && toxicSupp.warning.includes('tóxico'));
});

test('batch order metadata exports cleanly to CSV and WhatsApp summary', () => {
  const cfg = buildConfigFromPreset(getDefaultPreset('aves'), REFERENCE_PRICES_PYG);
  const res = formulateRation(cfg, BASE_INGREDIENTS);
  const order = buildBatchOrder(res.rows, 1000, 1.0);
  const csv = buildBatchOrderCSV(order, 'PYG', 7800, { lotNumber: 'L-042', operator: 'Planta Sur' });
  assert.ok(csv.includes('L-042') && csv.includes('Planta Sur'));
  const wa = buildWhatsAppBatchSummary(order, 'Broiler Inicial', 'PYG', 7800, { lotNumber: 'L-042' });
  assert.ok(wa.includes('AgroFeed Studio') && wa.includes('L-042'));
});

import {
  DEFAULT_FX_RATES_PYG,
  convertEnergyFromKcal,
  formatEnergy,
  formatMoneyIntl,
  formatTempFromC,
  formatWeightFromKg,
} from '../domain/preferences';
import { buildFormulaPdfDoc } from '../io/exporters';
import { computeParetoFrontier } from './solver/pareto';

test('vacunos CSV keeps exact 11-column alignment across header, rows, and TOTAL', () => {
  const cfg = buildConfigFromPreset(getDefaultPreset('vacunos'), REFERENCE_PRICES_PYG);
  const res = formulateRation(cfg, BASE_INGREDIENTS);
  assert.equal(res.feasible, true);
  const csv = buildFormulaCSV(res, cfg, { language: 'en', currency: 'USD', fxRatesPYG: DEFAULT_FX_RATES_PYG });
  const lines = csv.replace(/^\uFEFF/, '').split('\r\n').filter((l) => l.length > 0);
  const countCols = (line: string) => line.split('","').length;
  const headerCols = countCols(lines[0]);
  const totalCols = countCols(lines[lines.length - 1]);
  assert.equal(headerCols, 11, `Expected 11 vacunos CSV columns, got ${headerCols}`);
  assert.equal(totalCols, 11, `Expected 11 TOTAL columns, got ${totalCols}`);
  assert.ok(lines[0].includes('Ingredient') && lines[0].includes('USD/kg'));
});

test('international preferences convert energy, weight, temperature, and 5 currencies accurately', () => {
  assert.equal(Math.round(convertEnergyFromKcal(3000, 'kcal')), 3000);
  assert.equal(convertEnergyFromKcal(3000, 'Mcal'), 3);
  assert.ok(Math.abs(convertEnergyFromKcal(3000, 'MJ') - 12.552) < 0.001);
  assert.equal(formatEnergy(3000, 'MJ'), '12.55 MJ/kg');
  assert.ok(formatWeightFromKg(100, 'imperial', 1).endsWith(' lb'));
  assert.equal(formatTempFromC(0, 'imperial'), '32.0 °F');
  assert.ok(formatMoneyIntl(8450, 'EUR', DEFAULT_FX_RATES_PYG, 2, 'en').includes('€ 1.00'));
  assert.ok(formatMoneyIntl(1380, 'BRL', DEFAULT_FX_RATES_PYG, 2, 'es').includes('R$'));

  const cfgPyg = buildConfigFromPreset(getDefaultPreset('aves'), REFERENCE_PRICES_PYG);
  const cfgUsd = { ...cfgPyg, currency: 'USD' as const, exchangeRate: 7800 };
  const resPyg = formulateRation(cfgPyg, BASE_INGREDIENTS);
  const resUsd = formulateRation(cfgUsd, BASE_INGREDIENTS);
  assert.ok(
    Math.abs(resPyg.costPerKgBasisPYG - resUsd.costPerKgBasisPYG) < 0.01,
    'Canonical PYG diet cost must remain invariant when switching display currency'
  );
});

test('buildFormulaPdfDoc outputs valid PDF binary in both ES and EN', () => {
  const cfg = buildConfigFromPreset(getDefaultPreset('aves'), REFERENCE_PRICES_PYG);
  const res = formulateRation(cfg, BASE_INGREDIENTS);
  const pdfEs = buildFormulaPdfDoc(res, cfg, 'Broiler Inicial', {
    language: 'es',
    currency: 'PYG',
    energyUnit: 'kcal',
    facilityName: 'Planta Central',
  });
  const pdfEn = buildFormulaPdfDoc(res, cfg, 'Broiler Starter', {
    language: 'en',
    currency: 'USD',
    energyUnit: 'MJ',
    standard: 'cvb_eu',
    facilityName: 'Global Nutrition Lab',
  });
  assert.ok(pdfEs.output('datauristring').startsWith('data:application/pdf'));
  assert.ok(pdfEn.output('datauristring').startsWith('data:application/pdf'));
  assert.ok(pdfEs.output('arraybuffer').byteLength > 2000);
  assert.ok(pdfEn.output('arraybuffer').byteLength > 2000);
});

test('v4 optimization engines (min_cost, max_quality, max_roi, robust, goal_eco) solve cleanly across species', () => {
  const baseCfg = buildConfigFromPreset(getDefaultPreset('aves'), REFERENCE_PRICES_PYG);
  const minRes = formulateRation(baseCfg, BASE_INGREDIENTS);
  assert.equal(minRes.feasible, true);
  assert.equal(minRes.optimizationMeta?.mode, 'min_cost');

  const cap = Math.round(minRes.costPerKgBasisPYG * 1.12);
  const qualRes = formulateRation(
    {
      ...baseCfg,
      solverStrategy: { mode: 'max_quality', budgetCapPYGPerKg: cap },
    },
    BASE_INGREDIENTS
  );
  assert.equal(qualRes.feasible, true);
  assert.equal(qualRes.optimizationMeta?.mode, 'max_quality');
  assert.ok(
    (qualRes.optimizationMeta?.qualityIndexPct ?? 0) >=
      (minRes.optimizationMeta?.qualityIndexPct ?? 0) - 0.1,
    'Max quality should achieve at least baseline quality index'
  );
  assert.ok(qualRes.costPerKgBasisPYG <= cap + 5, 'Max quality must honor budget cap');

  const roiRes = formulateRation(
    { ...baseCfg, solverStrategy: { mode: 'max_roi' } },
    BASE_INGREDIENTS
  );
  assert.equal(roiRes.feasible, true);
  assert.equal(roiRes.optimizationMeta?.mode, 'max_roi');
  assert.ok((roiRes.optimizationMeta?.valuePerCostRatio ?? 0) > 0);

  const robustRes = formulateRation(
    { ...baseCfg, solverStrategy: { mode: 'robust', confidenceLevel: 0.9 } },
    BASE_INGREDIENTS
  );
  assert.equal(robustRes.feasible, true);
  assert.equal(robustRes.optimizationMeta?.mode, 'robust');
  assert.equal(robustRes.optimizationMeta?.confidencePct, 90);
  assert.ok(
    robustRes.costPerKgBasisPYG >= minRes.costPerKgBasisPYG - 5,
    'Robust P90 formulation should not undercut nominal min-cost unless relaxed'
  );

  const ecoRes = formulateRation(
    { ...baseCfg, solverStrategy: { mode: 'goal_eco' } },
    BASE_INGREDIENTS
  );
  assert.equal(ecoRes.feasible, true);
  assert.equal(ecoRes.optimizationMeta?.mode, 'goal_eco');
  assert.ok((ecoRes.optimizationMeta?.ecoLoadScore ?? 0) > 0);

  const pigEco = formulateRation(
    {
      ...buildConfigFromPreset(getDefaultPreset('cerdos'), REFERENCE_PRICES_PYG),
      solverStrategy: { mode: 'max_roi' },
    },
    BASE_INGREDIENTS
  );
  assert.equal(pigEco.feasible, true);

  const cowQuality = formulateRation(
    {
      ...buildConfigFromPreset(getDefaultPreset('vacunos'), REFERENCE_PRICES_PYG),
      solverStrategy: { mode: 'max_quality' },
    },
    BASE_INGREDIENTS
  );
  assert.equal(cowQuality.feasible, true);
});

import { solveMultiBlendSiloLP } from './solver/multi-blend-lp';
import { buildBromatologyTemplateCSV, parseBromatologyTable } from './bromatology-import';

test('EN energyBasis solves directly in Net Energy and Pareto frontier yields valid knee point', () => {
  const pigBase = buildConfigFromPreset(getDefaultPreset('cerdos'), REFERENCE_PRICES_PYG);
  const pigEnRes = formulateRation(
    { ...pigBase, energyBasis: 'EN' },
    BASE_INGREDIENTS
  );
  assert.equal(pigEnRes.feasible, true);
  assert.equal(pigEnRes.optimizationMeta?.energyBasisUsed, 'EN');
  const enNutrient = pigEnRes.nutrients.find((n) => n.id === 'em_kcal_kg');
  assert.ok(enNutrient && (enNutrient.actual ?? 0) > 1800 && (enNutrient.actual ?? 0) < 2800);

  const broilerCfg = buildConfigFromPreset(getDefaultPreset('aves'), REFERENCE_PRICES_PYG);
  const frontier = computeParetoFrontier(broilerCfg, BASE_INGREDIENTS);
  assert.equal(frontier.length, 8);
  const feasiblePts = frontier.filter((p) => p.feasible);
  assert.ok(feasiblePts.length >= 4, `Expected >=4 feasible Pareto points, got ${feasiblePts.length}`);
  const kneePts = feasiblePts.filter((p) => p.isKnee);
  assert.equal(kneePts.length, 1, 'Pareto frontier should mark exactly one ROI knee point');
});

test('multi-diet joint silo LP constrains shared raw material usage and detects shortages', () => {
  const cfgA = buildConfigFromPreset(getDefaultPreset('aves'), REFERENCE_PRICES_PYG);
  const cfgC = buildConfigFromPreset(getDefaultPreset('cerdos'), REFERENCE_PRICES_PYG);
  const scA: SavedScenario = {
    id: 'sc_a',
    nombre: 'Broiler',
    fecha: '2026-01-01',
    config: cfgA,
    result: formulateRation(cfgA, BASE_INGREDIENTS),
  };
  const scC: SavedScenario = {
    id: 'sc_c',
    nombre: 'Cerdo',
    fecha: '2026-01-01',
    config: cfgC,
    result: formulateRation(cfgC, BASE_INGREDIENTS),
  };

  // Unconstrained run matches independent sum cost
  const freeLp = solveMultiBlendSiloLP(
    [
      { scenarioId: 'sc_a', tons: 5 },
      { scenarioId: 'sc_c', tons: 5 },
    ],
    [scA, scC],
    BASE_INGREDIENTS,
    {}
  );
  assert.equal(freeLp.feasible, true);
  assert.equal(freeLp.siloConstrained, false);
  assert.equal(freeLp.diets.length, 2);
  assert.ok(Math.abs(freeLp.deltaCostPYG) < 5000);

  // Constrain corn silo to 1 ton across 10 tons of monogastric diets -> forces purchase shortage calculation
  const tightLp = solveMultiBlendSiloLP(
    [
      { scenarioId: 'sc_a', tons: 5 },
      { scenarioId: 'sc_c', tons: 5 },
    ],
    [scA, scC],
    BASE_INGREDIENTS,
    { maiz_grano_media: 1 }
  );
  assert.equal(tightLp.feasible, true);
  assert.equal(tightLp.siloConstrained, true);
  const cornUsage = tightLp.siloUsage.find((u) => u.id === 'maiz_grano_media');
  assert.ok(cornUsage && cornUsage.stockTons === 1);
});

test('bromatology parser handles CSV/TSV headers, locale numbers, P_disp invariant, and existing matches', () => {
  const csvEs = buildBromatologyTemplateCSV('es');
  const parsedEs = parseBromatologyTable(csvEs, BASE_INGREDIENTS);
  assert.equal(parsedEs.errors.length, 0);
  assert.equal(parsedEs.rows.length, 2);
  assert.equal(parsedEs.rows[0].status, 'update');
  assert.equal(parsedEs.rows[0].matchedExistingId, 'maiz_grano_media');
  assert.equal(parsedEs.rows[0].pricePYG, 2150);
  assert.equal(parsedEs.rows[0].stockTons, 42);
  assert.equal(parsedEs.rows[1].status, 'create');
  assert.equal(parsedEs.rows[1].ingredient.isCustom, true);

  // Enforce P_disp <= P_total guard when lab row reports impossible value
  const tsvBadP = 'name\tms\tpb\tp_total\tp_disp\nHarina Experimental\t90\t40\t0.50\t0.75';
  const parsedTsv = parseBromatologyTable(tsvBadP, BASE_INGREDIENTS);
  assert.equal(parsedTsv.delimiter, '\t');
  assert.equal(parsedTsv.rows.length, 1);
  assert.equal(parsedTsv.rows[0].ingredient.minerals.p_disponible, 0.5);
  assert.ok(parsedTsv.rows[0].warnings.some((w) => w.includes('P_disp')));
});



