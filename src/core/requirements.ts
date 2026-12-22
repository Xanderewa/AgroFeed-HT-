import { REQUIREMENTS_TABLE } from '../data';
import type { Species } from '../domain/types';

export interface ResolvedRequirement {
  species: Species;
  label: string;
  source: string;
  targets: Record<string, number>; // canonical nutrient catalog keys -> min value
  cmsKgDay: number | null;
  raw?: Record<string, number>;
}

const MONO_MAP: Record<string, string> = {
  em: 'em_kcal_kg',
  pb: 'pb_total_pct',
  ca: 'ca_total_pct',
  pd: 'p_disp_pct',
  pgd: 'p_dig_estd_pct',
  lys: 'lys_dig_pct',
  met: 'met_dig_pct',
  mc: 'met_cis_dig_pct',
  thr: 'thr_dig_pct',
  trp: 'trp_dig_pct',
  arg: 'arg_dig_pct',
  val: 'val_dig_pct',
  ile: 'ile_dig_pct',
  leu: 'leu_dig_pct',
  his: 'his_dig_pct',
  phe: 'phe_dig_pct',
  pht: 'phe_tir_dig_pct',
  na: 'na_pct',
  k: 'k_pct',
  cl: 'cl_pct',
  lin: 'linoleic_pct',
};

export function getCategoriesForSpecies(species: Species): Array<{ id: string; label: string }> {
  if (species === 'aves') {
    return [
      { id: 'broilers', label: 'Pollos de engorde (broilers)' },
      { id: 'ponedoras', label: 'Gallinas ponedoras' },
      { id: 'reproductoras', label: 'Reproductoras pesadas' },
      { id: 'reposicion', label: 'Pollitas de reposición' },
      { id: 'codornices_jap', label: 'Codorniz japonesa' },
      { id: 'codornices_eur', label: 'Codorniz europea' },
    ];
  }
  if (species === 'cerdos') {
    return [
      { id: 'lechones', label: 'Lechones (pre-iniciadores)' },
      { id: 'machos_castrados', label: 'Machos castrados' },
      { id: 'hembras', label: 'Hembras en crecimiento' },
      { id: 'machos_enteros', label: 'Machos enteros' },
      { id: 'gestacion', label: 'Cerdas en gestación' },
      { id: 'lactacion', label: 'Cerdas en lactación' },
    ];
  }
  return [
    { id: 'zebu', label: 'Cebú (Nelore / Brahman)' },
    { id: 'cruzado_corte', label: 'Cruzado de corte' },
    { id: 'cruzado_lechero', label: 'Cruzado lechero' },
    { id: 'vacas_lactantes', label: 'Vacas lactantes' },
    { id: 'terneros', label: 'Terneros en cría' },
  ];
}

export function getPhasesForCategory(species: Species, category: string): Array<{ id: string; label: string }> {
  if (species === 'vacunos') {
    if (category === 'vacas_lactantes') {
      return [
        { id: 'primipara', label: 'Primípara' },
        { id: 'multipara', label: 'Multípara' },
      ];
    }
    if (category === 'terneros') {
      return [{ id: 'todos', label: 'Ternero en recría inicial' }];
    }
    return [
      { id: 'recria', label: 'Recría' },
      { id: 'engorde', label: 'Engorde' },
      { id: 'terminacion', label: 'Terminación' },
    ];
  }

  const branch = (REQUIREMENTS_TABLE[species] as Record<string, unknown> | undefined)?.[category] as
    | Record<string, unknown>
    | undefined;
  if (!branch) return [];

  const sample =
    category === 'broilers'
      ? (branch.mixto as Record<string, Record<string, unknown>> | undefined)?.superior
      : ['ponedoras', 'machos_castrados', 'hembras', 'machos_enteros'].includes(category)
      ? (branch.superior as Record<string, unknown> | undefined)
      : category === 'gestacion'
      ? (branch.op1 as Record<string, unknown> | undefined)
      : category === 'lactacion'
      ? (branch.op1 as Record<string, unknown> | undefined)
      : branch;

  if (!sample || typeof sample !== 'object') return [];
  const labelMap: Record<string, string> = {
    'pre-inicial': 'Pre-inicial (1-7 d)',
    inicial: 'Inicial',
    crec: 'Crecimiento',
    crecimiento: 'Crecimiento',
    'final-i': 'Final I',
    'final-ii': 'Final II',
    final: 'Final',
    pico: 'Pico de postura',
    'post-pico': 'Post-pico',
    cria: 'Cría',
    recria: 'Recría',
    'pre-post': 'Pre-postura',
    postura: 'Postura',
    'pre-i': 'Pre-iniciador I',
    'pre-ii': 'Pre-iniciador II',
    'pre-iii': 'Pre-iniciador III',
    'term-i': 'Terminación I',
    'term-ii': 'Terminación II',
    'term-iii': 'Terminación III',
    '0_85': 'Gestación 0-85 d',
    '86_115': 'Gestación 86-115 d',
    gpl_bajo: 'Lactación GPL bajo',
    gpl_alto: 'Lactación GPL alto',
  };

  return Object.keys(sample).map((id) => ({ id, label: labelMap[id] ?? id }));
}

function normalizeSexKey(sex: string, species: Species): string {
  const s = sex.toLowerCase();
  if (species === 'vacunos') {
    if (s.includes('castrad')) return 'macho_castrado';
    if (s.includes('hembr')) return 'hembra';
    return 'macho_entero';
  }
  if (s.includes('macho')) return 'macho';
  if (s.includes('hembra')) return 'hembra';
  return 'mixto';
}

function normalizePerfKey(perf: string): string {
  return perf?.toLowerCase() === 'medio' ? 'medio' : 'superior';
}

/** Bilinear interpolation over BR-CORTE 2023 rows [x, y, ...] */
export function interpolateBilinear(
  rows: number[][],
  xTarget: number,
  yTarget: number,
  xCol = 0,
  yCol = 1
): number[] {
  if (!rows.length) return [];
  const xs = [...new Set(rows.map((r) => r[xCol]))].sort((a, b) => a - b);
  const clampedX = Math.max(xs[0], Math.min(xs[xs.length - 1], xTarget));
  let xLow = xs[0];
  let xHigh = xs[xs.length - 1];
  for (let i = 0; i < xs.length - 1; i++) {
    if (clampedX >= xs[i] && clampedX <= xs[i + 1]) {
      xLow = xs[i];
      xHigh = xs[i + 1];
      break;
    }
  }

  const interpY = (xVal: number): number[] => {
    const subset = rows.filter((r) => r[xCol] === xVal).sort((a, b) => a[yCol] - b[yCol]);
    if (!subset.length) return rows[0].slice();
    const clampedY = Math.max(subset[0][yCol], Math.min(subset[subset.length - 1][yCol], yTarget));
    let r0 = subset[0];
    let r1 = subset[subset.length - 1];
    for (let i = 0; i < subset.length - 1; i++) {
      if (clampedY >= subset[i][yCol] && clampedY <= subset[i + 1][yCol]) {
        r0 = subset[i];
        r1 = subset[i + 1];
        break;
      }
    }
    const ty = r1[yCol] === r0[yCol] ? 0 : (clampedY - r0[yCol]) / (r1[yCol] - r0[yCol]);
    return r0.map((v, idx) => v + (r1[idx] - v) * ty);
  };

  const lowRow = interpY(xLow);
  if (xHigh === xLow) return lowRow;
  const highRow = interpY(xHigh);
  const tx = (clampedX - xLow) / (xHigh - xLow);
  return lowRow.map((v, idx) => v + (highRow[idx] - v) * tx);
}

/**
 * Thermal correction for monogastrics (NRC / Rostagno practical adjustment):
 * Above 24°C reduces energy slightly and increases AA/nutrient density ~0.8%/°C;
 * below 18°C increases energy ~1.0%/°C.
 */
export function applyThermalAdjustment(
  targets: Record<string, number>,
  species: Species,
  ambientTemp: number | null
): Record<string, number> {
  if (species === 'vacunos' || ambientTemp == null || !Number.isFinite(ambientTemp)) return targets;
  const out = { ...targets };
  if (ambientTemp > 24) {
    const heatDelta = Math.min(ambientTemp - 24, 14);
    const densFactor = 1 + heatDelta * 0.008;
    for (const k of Object.keys(out)) {
      if (k === 'em_kcal_kg') continue;
      out[k] = +(out[k] * densFactor).toFixed(4);
    }
  } else if (ambientTemp < 18) {
    const coldDelta = Math.min(18 - ambientTemp, 14);
    if (out.em_kcal_kg) {
      out.em_kcal_kg = Math.round(out.em_kcal_kg * (1 + coldDelta * 0.008));
    }
  }
  return out;
}

export function resolveRequirements(params: {
  species: Species;
  category: string;
  phase: string;
  sex?: string;
  performance?: string;
  system?: string;
  weight?: number;
  gmd?: number;
  lactWeek?: number;
  milkProd?: number;
  ambientTemp?: number | null;
}): ResolvedRequirement {
  const { species, category, phase, sex = 'Mixto', performance = 'superior', system = 'Confinamiento' } = params;

  if (species === 'vacunos') {
    const vac = REQUIREMENTS_TABLE.vacunos as Record<string, unknown>;
    const cols = vac._cols as Record<string, string[]>;
    if (category === 'vacas_lactantes') {
      const parity = phase === 'primipara' ? 'primipara' : 'multipara';
      const table = (vac.vacas_lactantes as Record<string, { src: string; label: string; rows: number[][] }>)[parity];
      const bw = params.weight ?? 550;
      const milk = params.milkProd ?? 20;
      const row = interpolateBilinear(table.rows, bw, milk, 0, 2);
      const map = Object.fromEntries(cols.vaca.map((c, idx) => [c, row[idx]]));
      const dmi = Math.max(map.dmi || 14, 1);
      return {
        species,
        label: table.label,
        source: table.src,
        cmsKgDay: +dmi.toFixed(2),
        raw: map,
        targets: {
          pb_total_pct: +(map.cp_pct || 14).toFixed(2),
          em_rum_mcal_kg: +((map.me || 35) / dmi).toFixed(2),
          ndt_pct: +(map.tdn_pct || 68).toFixed(1),
          ca_total_pct: +(((map.ca || 70) / 1000) / dmi * 100).toFixed(3),
          p_total_pct: +(((map.p || 45) / 1000) / dmi * 100).toFixed(3),
        },
      };
    }

    if (category === 'terneros') {
      const table = (vac.terneros as { todos: { src: string; label: string; rows: number[][] } }).todos;
      const bw = params.weight ?? 150;
      const adg = params.gmd ?? 0.6;
      const row = interpolateBilinear(table.rows, bw, adg, 0, 2);
      const map = Object.fromEntries(cols.ternero.map((c, idx) => [c, row[idx]]));
      const dmi = Math.max(map.dmi || 3.5, 0.8);
      return {
        species,
        label: table.label,
        source: table.src,
        cmsKgDay: +dmi.toFixed(2),
        raw: map,
        targets: {
          pb_total_pct: +(map.cp_pct || 15).toFixed(2),
          em_rum_mcal_kg: +((map.me || 9) / dmi).toFixed(2),
          ndt_pct: +(map.tdn_pct || 68).toFixed(1),
          ca_total_pct: 0.55,
          p_total_pct: 0.35,
        },
      };
    }

    const catObj = (vac[category] ?? vac.zebu) as Record<string, Record<string, { src: string; label: string; rows: number[][] }>>;
    const sexKey = normalizeSexKey(sex, 'vacunos');
    const sexObj = catObj[sexKey] ?? catObj.macho_entero;
    const sysKey = system.toLowerCase().includes('past') && sexObj.pastoreo ? 'pastoreo' : 'confinamiento';
    const table = sexObj[sysKey] ?? sexObj.confinamiento;
    const defaultBw = phase === 'recria' ? 280 : phase === 'engorde' ? 400 : 480;
    const defaultGmd = phase === 'recria' ? 0.7 : phase === 'engorde' ? 1.1 : 1.3;
    const bw = params.weight ?? defaultBw;
    const adg = params.gmd ?? defaultGmd;
    const row = interpolateBilinear(table.rows, bw, adg, 0, 1);
    const map = Object.fromEntries(cols.crec.map((c, idx) => [c, row[idx]]));
    const dmi = Math.max(map.dmi || 8, 1);
    return {
      species,
      label: table.label,
      source: table.src,
      cmsKgDay: +dmi.toFixed(2),
      raw: map,
      targets: {
        pb_total_pct: +(map.cp_pct || 12).toFixed(2),
        em_rum_mcal_kg: +((map.me || 20) / dmi).toFixed(2),
        ndt_pct: +(map.tdn_pct || 65).toFixed(1),
        ca_total_pct: +(((map.ca || 28) / 1000) / dmi * 100).toFixed(3),
        p_total_pct: +(((map.p || 16) / 1000) / dmi * 100).toFixed(3),
      },
    };
  }

  const branch = (REQUIREMENTS_TABLE[species] as Record<string, unknown>)[category] as Record<string, unknown> | undefined;
  let leaf: Record<string, number> | undefined;
  if (branch) {
    if (category === 'broilers') {
      const sexKey = normalizeSexKey(sex, 'aves');
      const perfKey = normalizePerfKey(performance);
      const b = branch[sexKey] as Record<string, Record<string, Record<string, number>>> | undefined;
      leaf = b?.[perfKey]?.[phase] ?? Object.values(b?.[perfKey] ?? {})[0];
    } else if (['ponedoras', 'machos_castrados', 'hembras', 'machos_enteros'].includes(category)) {
      const perfKey = normalizePerfKey(performance);
      const b = branch[perfKey] as Record<string, Record<string, number>> | undefined;
      leaf = b?.[phase] ?? Object.values(b ?? {})[0];
    } else if (category === 'gestacion' || category === 'lactacion') {
      const b = branch.op1 as Record<string, Record<string, number>> | undefined;
      leaf = b?.[phase] ?? Object.values(b ?? {})[0];
    } else {
      leaf = (branch[phase] as Record<string, number> | undefined) ?? (Object.values(branch)[0] as Record<string, number>);
    }
  }

  const targets: Record<string, number> = {};
  if (leaf) {
    for (const [k, v] of Object.entries(leaf)) {
      const mapped = MONO_MAP[k];
      if (mapped && typeof v === 'number' && Number.isFinite(v)) {
        targets[mapped] = v;
      }
    }
  }

  const adjusted = applyThermalAdjustment(targets, species, params.ambientTemp ?? null);
  return {
    species,
    label: `${species === 'aves' ? 'Aves' : 'Cerdos'} · ${category} · ${phase}`,
    source: 'Rostagno et al. (2024) 5ª ed.',
    targets: adjusted,
    cmsKgDay: null,
    raw: leaf,
  };
}
