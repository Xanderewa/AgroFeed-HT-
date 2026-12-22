import enTablesRaw from '../data/en-tables.json';
import type { EnEstimate, Species } from '../domain/types';

interface EnTableRow {
  src: string;
  em: number[];
  en: number[];
  ca: number[] | null;
}

const EN_TABLES = enTablesRaw as EnTableRow[];

/**
 * Resolve Net Energy (EN, kcal/kg) and reference Ca from the 47 real Rostagno 2024
 * tables stored in `en-tables.json`, matching species table group and EM value.
 */
export function estimateNetEnergyFromTables(
  species: Species,
  emKcalKg: number | null | undefined,
  category?: string
): EnEstimate | null {
  if (species === 'vacunos' || emKcalKg == null || !Number.isFinite(emKcalKg) || emKcalKg <= 0) {
    return null;
  }

  // Rostagno 2024 table prefix grouping:
  // T. 2.xx = Aves (broilers / layers), T. 3.xx = Cerdos (growing / finishing), T. 6.xx = Reproductoras / otros
  const preferredPrefix =
    species === 'cerdos'
      ? 'T. 3.'
      : category && /repro|codorn/i.test(category)
      ? 'T. 6.'
      : 'T. 2.';

  const candidates = EN_TABLES.filter((t) => t.src.includes(preferredPrefix) && Array.isArray(t.em) && Array.isArray(t.en) && t.em.length > 0 && t.em.length === t.en.length);
  const pool = candidates.length > 0 ? candidates : EN_TABLES.filter((t) => t.em?.length && t.en?.length === t.em.length);
  if (pool.length === 0) return null;

  let bestTable = pool[0];
  let bestDist = Infinity;
  let bestEn = pool[0].en[0];
  let bestEm = pool[0].em[0];
  let bestCa: number | null = pool[0].ca?.[0] ?? null;

  for (const t of pool) {
    const minEm = Math.min(...t.em);
    const maxEm = Math.max(...t.em);

    // Exact or bracketed linear interpolation inside the table
    for (let i = 0; i < t.em.length; i++) {
      const dist = Math.abs(t.em[i] - emKcalKg);
      if (dist < bestDist) {
        bestDist = dist;
        bestTable = t;
        bestEm = t.em[i];
        bestEn = t.en[i];
        bestCa = t.ca && t.ca[i] != null ? t.ca[i] : null;
      }
    }

    if (emKcalKg >= minEm && emKcalKg <= maxEm) {
      for (let i = 0; i < t.em.length - 1; i++) {
        const e0 = t.em[i];
        const e1 = t.em[i + 1];
        if (e1 > e0 && emKcalKg >= e0 && emKcalKg <= e1) {
          const frac = (emKcalKg - e0) / (e1 - e0);
          const interpEn = t.en[i] + frac * (t.en[i + 1] - t.en[i]);
          const interpCa =
            t.ca && t.ca[i] != null && t.ca[i + 1] != null
              ? t.ca[i] + frac * (t.ca[i + 1] - t.ca[i])
              : t.ca?.[i] ?? null;
          return {
            source: t.src,
            emRef: Math.round(emKcalKg),
            enKcalKg: Math.round(interpEn),
            enRatio: +(interpEn / emKcalKg).toFixed(3),
            caRef: interpCa != null ? +interpCa.toFixed(3) : null,
          };
        }
      }
    }
  }

  return {
    source: bestTable.src,
    emRef: Math.round(bestEm),
    enKcalKg: Math.round(bestEn),
    enRatio: +(bestEn / Math.max(bestEm, 1)).toFixed(3),
    caRef: bestCa != null ? +bestCa.toFixed(3) : null,
  };
}

export function getEnTablesCount(): number {
  return EN_TABLES.length;
}
