import type { AntiNutritionalAlert, FormulaRow, Ingredient, RumenSummary, Species } from '../domain/types';

function pickPhaseValue(bucket: Record<string, number | undefined> | undefined, phase: string): number | null {
  if (!bucket || typeof bucket !== 'object') return null;
  if (typeof bucket.max === 'number' && Number.isFinite(bucket.max) && bucket.max > 0) {
    return bucket.max;
  }
  const p = phase.toLowerCase();
  if (/pre|ini|cria|cría|0-7|1-7|0-8|1-21/.test(p) && typeof bucket.inicial === 'number') {
    return bucket.inicial;
  }
  if (/crec|recr|grow|21-35|27-51/.test(p) && typeof bucket.crecimiento === 'number') {
    return bucket.crecimiento;
  }
  if (/term|fin|eng|35-42|51-100/.test(p)) {
    if (typeof bucket.terminacion === 'number') return bucket.terminacion;
    if (typeof bucket.final === 'number') return bucket.final;
  }
  if (/gest/.test(p) && typeof bucket.gestacion === 'number') return bucket.gestacion;
  if (/lact/.test(p) && typeof bucket.lactacion === 'number') return bucket.lactacion;
  if (typeof bucket.practical === 'number') return bucket.practical;
  const nums = Object.values(bucket).filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0);
  return nums.length > 0 ? Math.max(...nums) : null;
}

/**
 * Extract the real published inclusion limit (%) from `ing.recommendation`
 * inside `ingredients.raw.json` for the active species/category/phase.
 */
export function getRecommendationLimit(
  ing: Ingredient,
  species: Species,
  category: string,
  phase: string
): number | null {
  const rec = ing.recommendation as Record<string, Record<string, number | undefined>> | undefined;
  if (!rec || typeof rec !== 'object') return null;

  if (species === 'vacunos') {
    return pickPhaseValue(rec.rumiantes, phase);
  }
  if (species === 'cerdos') {
    return pickPhaseValue(rec.cerdos, phase);
  }
  // Aves
  const c = category.toLowerCase();
  if (c.includes('codorn')) {
    return pickPhaseValue(rec.aves_codorniz, phase) ?? pickPhaseValue(rec.aves_ponedora, phase);
  }
  if (c.includes('poned') || c.includes('repro') || c.includes('repos')) {
    return pickPhaseValue(rec.aves_ponedora, phase) ?? pickPhaseValue(rec.aves_broiler, phase);
  }
  return pickPhaseValue(rec.aves_broiler, phase) ?? pickPhaseValue(rec.aves_ponedora, phase);
}

/**
 * Evaluate practical anti-nutritional & pelleting alerts for Paraguay diets.
 */
export function evaluateAntiNutritionalAlerts(
  rows: FormulaRow[],
  species: Species,
  rumen?: RumenSummary,
  debActual?: number | null
): AntiNutritionalAlert[] {
  const alerts: AntiNutritionalAlert[] = [];

  // Sorghum tannins
  const sorgoPct = rows
    .filter((r) => /sorgo/i.test(r.name) || r.id.includes('sorgo'))
    .reduce((s, r) => s + r.pct, 0);
  if (sorgoPct > 30 && species !== 'vacunos') {
    alerts.push({
      id: 'sorgo_taninos',
      severity: 'warn',
      title: 'Sorgo elevado (>30%)',
      detail: `Incluye ${sorgoPct.toFixed(1)}% de sorgo. Verificá que sea variedad bajo tanino para evitar pérdida de digestibilidad proteica.`,
    });
  }

  // Cottonseed / gossypol
  const algodonPct = rows
    .filter((r) => /algod[oó]n/i.test(r.name) || r.id.includes('algodon'))
    .reduce((s, r) => s + r.pct, 0);
  if (algodonPct > (species === 'vacunos' ? 20 : 8)) {
    alerts.push({
      id: 'algodon_gosipol',
      severity: 'warn',
      title: 'Riesgo de gosipol (algodón)',
      detail: `La fracción de algodón alcanza ${algodonPct.toFixed(1)}%. Monitorear gosipol libre, especialmente en monogástricos, terneros y reproductores.`,
    });
  }

  // Fat / oil pelleting quality
  const fatPct = rows
    .filter((r) => r.category === 'grasa')
    .reduce((s, r) => s + r.pct, 0);
  if (fatPct > 6 && species !== 'vacunos') {
    alerts.push({
      id: 'grasa_pellet',
      severity: 'warn',
      title: 'Grasa añadida alta (>6%)',
      detail: `${fatPct.toFixed(1)}% de aceite/grasa puede reducir la durabilidad del pellet; conviene dosificar parte por post-engrasado.`,
    });
  }

  // Blood / feather meal digestibility ceiling
  const animHardPct = rows
    .filter((r) => r.id.includes('harina_plumas') || r.id.includes('harina_sangre'))
    .reduce((s, r) => s + r.pct, 0);
  if (animHardPct > 3.5 && species !== 'vacunos') {
    alerts.push({
      id: 'subprod_anim',
      severity: 'info',
      title: 'Harina de plumas/sangre en rango alto',
      detail: `${animHardPct.toFixed(1)}% incluido. Confirmá calidad térmica de procesamiento para mantener disponibilidad de aminoácidos.`,
    });
  }

  // Ruminant urea & N:S & acidosis & DCAD
  if (species === 'vacunos' && rumen) {
    if (rumen.ureaPctMS > 0.95) {
      alerts.push({
        id: 'urea_limite',
        severity: 'bad',
        title: 'Urea al límite de seguridad',
        detail: `Urea en ${rumen.ureaPctMS.toFixed(2)}% de MS (tope 1.0%). Exigir adaptación gradual de 14–21 días y mezclado homogéneo.`,
      });
    }
    if (rumen.ureaPctMS > 0.1 && rumen.nsRatio != null && rumen.nsRatio > 13) {
      alerts.push({
        id: 'relacion_ns',
        severity: 'warn',
        title: 'Relación N:S desbalanceada',
        detail: `N:S estimada ${rumen.nsRatio}:1 (óptimo 10:1 a 12:1 con urea). Sumar fuente de azufre para síntesis microbiana.`,
      });
    }
    if (rumen.acidosisRisk === 'alto') {
      alerts.push({
        id: 'acidosis_riesgo',
        severity: 'bad',
        title: 'Riesgo alto de acidosis ruminal',
        detail: `peFDN baja (${rumen.peFdnPct}%) con almidón elevado (${rumen.starchPctMS}% MS). Aumentar fibra efectiva o incluir buffer/ionóforo.`,
      });
    } else if (rumen.acidosisRisk === 'medio') {
      alerts.push({
        id: 'acidosis_medio',
        severity: 'info',
        title: 'Monitorear fibra efectiva ruminal',
        detail: `peFDN en ${rumen.peFdnPct}% MS. Vigilar lectura de comedero y escore fecal.`,
      });
    }
    if (rumen.caPRatio != null && (rumen.caPRatio < 1.2 || rumen.caPRatio > 3.5)) {
      alerts.push({
        id: 'cap_vacunos',
        severity: 'warn',
        title: 'Relación Ca:P fuera de rango ideal',
        detail: `Ca:P en ${rumen.caPRatio}:1 (referencia práctica 1.4:1 a 2.5:1).`,
      });
    }
  }

  // Monogastric dEB band
  if (species !== 'vacunos' && debActual != null) {
    if (debActual < 160 || debActual > 320) {
      alerts.push({
        id: 'deb_rango',
        severity: 'warn',
        title: 'Balance electrolítico (dEB) fuera de banda',
        detail: `dEB estimado ${Math.round(debActual)} mEq/kg (rango práctico típico 180–280 mEq/kg). Revisar Na, K y Cl.`,
      });
    }
  }

  return alerts;
}
