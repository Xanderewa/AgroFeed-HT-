import type { Ingredient } from '../domain/types';

export interface ParsedBromatologyRow {
  lineNumber: number;
  ingredient: Ingredient;
  pricePYG?: number;
  stockTons?: number;
  matchedExistingId: string | null;
  status: 'update' | 'create';
  warnings: string[];
}

export interface BromatologyParseSummary {
  delimiter: ',' | ';' | '\t';
  detectedColumns: string[];
  rows: ParsedBromatologyRow[];
  errors: string[];
}

function normalizeHeader(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function slugifyId(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return base || `lab_${Date.now()}`;
}

function splitDelimitedLine(line: string, delim: ',' | ';' | '\t'): string[] {
  if (delim === '\t') return line.split('\t').map((c) => c.trim());
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delim && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

function parseLocaleNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned.toLowerCase() === 'na') return null;
  // Support both "42,5" (LatAm/EU) and "42.5" (US); strip thousands separators if unambiguous
  let normalized = cleaned;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    normalized = cleaned.replace(/,/g, '');
  } else if (cleaned.includes(',') && !cleaned.includes('.')) {
    normalized = cleaned.replace(',', '.');
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

type ColumnTarget =
  | 'id'
  | 'name'
  | 'category'
  | 'source'
  | 'ms'
  | 'pb'
  | 'ee'
  | 'fb'
  | 'fdn'
  | 'fda'
  | 'cenizas'
  | 'almidon'
  | 'em_aves'
  | 'em_cerdos'
  | 'en_cerdos'
  | 'em_rum_mcal_kg'
  | 'ndt'
  | 'ca_total'
  | 'p_total'
  | 'p_disponible'
  | 'na'
  | 'k'
  | 'cl'
  | 'lys'
  | 'met'
  | 'met_cis'
  | 'thr'
  | 'trp'
  | 'price'
  | 'stock';

const HEADER_ALIASES: Record<string, ColumnTarget> = {
  id: 'id',
  codigo: 'id',
  code: 'id',
  nombre: 'name',
  name: 'name',
  ingrediente: 'name',
  ingredient: 'name',
  materia_prima: 'name',
  raw_material: 'name',
  categoria: 'category',
  category: 'category',
  fuente: 'source',
  source: 'source',
  origen: 'source',
  lote: 'source',
  lot: 'source',
  ms: 'ms',
  dm: 'ms',
  ms_pct: 'ms',
  dm_pct: 'ms',
  materia_seca: 'ms',
  dry_matter: 'ms',
  pb: 'pb',
  cp: 'pb',
  pb_pct: 'pb',
  cp_pct: 'pb',
  proteina: 'pb',
  proteina_bruta: 'pb',
  crude_protein: 'pb',
  ee: 'ee',
  grasa: 'ee',
  fat: 'ee',
  ether_extract: 'ee',
  extracto_etereo: 'ee',
  fb: 'fb',
  cf: 'fb',
  fibra: 'fb',
  crude_fiber: 'fb',
  fdn: 'fdn',
  ndf: 'fdn',
  fda: 'fda',
  adf: 'fda',
  cenizas: 'cenizas',
  ash: 'cenizas',
  mm: 'cenizas',
  almidon: 'almidon',
  starch: 'almidon',
  em_aves: 'em_aves',
  me_poultry: 'em_aves',
  em_poultry: 'em_aves',
  em_cerdos: 'em_cerdos',
  me_swine: 'em_cerdos',
  em_swine: 'em_cerdos',
  en_cerdos: 'en_cerdos',
  ne_swine: 'en_cerdos',
  em_rum: 'em_rum_mcal_kg',
  em_vacunos: 'em_rum_mcal_kg',
  em_rum_mcal_kg: 'em_rum_mcal_kg',
  me_cattle: 'em_rum_mcal_kg',
  ndt: 'ndt',
  tdn: 'ndt',
  ca: 'ca_total',
  ca_total: 'ca_total',
  calcio: 'ca_total',
  calcium: 'ca_total',
  p: 'p_total',
  p_total: 'p_total',
  fosforo: 'p_total',
  phosphorus: 'p_total',
  p_disp: 'p_disponible',
  p_disponible: 'p_disponible',
  avp: 'p_disponible',
  p_av: 'p_disponible',
  na: 'na',
  sodio: 'na',
  sodium: 'na',
  k: 'k',
  potasio: 'k',
  potassium: 'k',
  cl: 'cl',
  cloro: 'cl',
  chloride: 'cl',
  lys: 'lys',
  lys_dig: 'lys',
  lisina: 'lys',
  met: 'met',
  met_dig: 'met',
  metionina: 'met',
  met_cis: 'met_cis',
  metcis: 'met_cis',
  thr: 'thr',
  thr_dig: 'thr',
  treonina: 'thr',
  trp: 'trp',
  trp_dig: 'trp',
  triptofano: 'trp',
  precio: 'price',
  price: 'price',
  precio_pyg: 'price',
  price_pyg: 'price',
  stock: 'stock',
  stock_t: 'stock',
  stock_tons: 'stock',
};

const VALID_CATEGORIES = new Set([
  'energetico',
  'proteico_veg',
  'proteico_anim',
  'forraj',
  'mineral',
  'grasa',
  'aa',
  'lacteo',
  'levadura',
  'aditivo',
]);

/**
 * Parses CSV or TSV bromatology / NIR lab reports and maps rows cleanly onto existing
 * catalog ingredients or new custom entries.
 */
export function parseBromatologyTable(
  rawText: string,
  catalog: Ingredient[]
): BromatologyParseSummary {
  const lines = rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return {
      delimiter: ',',
      detectedColumns: [],
      rows: [],
      errors: ['Pegá o cargá al menos una fila de encabezados y una fila de datos.'],
    };
  }

  const headerLine = lines[0];
  const tabCount = (headerLine.match(/\t/g) || []).length;
  const semiCount = (headerLine.match(/;/g) || []).length;
  const commaCount = (headerLine.match(/,/g) || []).length;
  const delimiter: ',' | ';' | '\t' =
    tabCount >= semiCount && tabCount >= commaCount && tabCount > 0
      ? '\t'
      : semiCount > commaCount
      ? ';'
      : ',';

  const rawHeaders = splitDelimitedLine(headerLine, delimiter);
  const colMap: Array<ColumnTarget | null> = rawHeaders.map((h) => HEADER_ALIASES[normalizeHeader(h)] ?? null);
  const detectedColumns = colMap.filter((c): c is ColumnTarget => c !== null);

  if (!colMap.includes('name') && !colMap.includes('id')) {
    return {
      delimiter,
      detectedColumns,
      rows: [],
      errors: [
        'No se detectó columna "nombre" / "name" ni "id". Revisá la fila de encabezados.',
      ],
    };
  }

  const byId = new Map(catalog.map((i) => [i.id.toLowerCase(), i]));
  const byNormName = new Map(catalog.map((i) => [normalizeHeader(i.name), i]));

  const rows: ParsedBromatologyRow[] = [];
  const errors: string[] = [];

  for (let li = 1; li < lines.length; li++) {
    const cells = splitDelimitedLine(lines[li], delimiter);
    const vals: Partial<Record<ColumnTarget, string>> = {};
    colMap.forEach((target, idx) => {
      if (target && cells[idx] !== undefined) vals[target] = cells[idx];
    });

    const rawName = (vals.name || '').trim();
    const rawId = (vals.id || '').trim().toLowerCase();
    if (!rawName && !rawId) {
      errors.push(`Fila ${li + 1}: omitida por nombre/ID vacío.`);
      continue;
    }

    const existing =
      (rawId ? byId.get(rawId) : undefined) ??
      (rawName ? byNormName.get(normalizeHeader(rawName)) : undefined);

    const rowWarnings: string[] = [];
    const base: Ingredient = existing
      ? {
          ...existing,
          composition: { ...existing.composition },
          energy: { ...existing.energy },
          minerals: { ...existing.minerals },
          aminoAcids: { ...existing.aminoAcids },
          fattyAcids: existing.fattyAcids ? { ...existing.fattyAcids } : undefined,
        }
      : {
          id: rawId || `lab_${slugifyId(rawName)}`,
          name: rawName || rawId,
          category:
            vals.category && VALID_CATEGORIES.has(normalizeHeader(vals.category))
              ? normalizeHeader(vals.category)
              : 'energetico',
          source: vals.source?.trim() || 'Lab NIR / Bromatología',
          isCustom: true,
          composition: { ms: 88, pb: 0, ee: 0, fb: 0, fdn: 0, fda: 0, cenizas: 0 },
          energy: { em_aves: 0, em_cerdos: 0, em_rum_mcal_kg: 0, ndt: 0 },
          minerals: { ca_total: 0, p_total: 0, p_disponible: 0, na: 0, k: 0, cl: 0 },
          aminoAcids: {},
        };

    if (rawName && !existing) base.name = rawName;
    if (vals.source?.trim()) base.source = vals.source.trim();
    if (vals.category && VALID_CATEGORIES.has(normalizeHeader(vals.category))) {
      base.category = normalizeHeader(vals.category);
    }

    const num = (t: ColumnTarget) => parseLocaleNumber(vals[t]);

    const setBounded = (
      bag: Record<string, number | null | undefined>,
      key: string,
      val: number | null,
      min: number,
      max: number,
      label: string
    ) => {
      if (val == null) return;
      if (val < min || val > max) {
        rowWarnings.push(`${label} (${val}) fuera de rango [${min}..${max}]`);
        bag[key] = Math.max(min, Math.min(max, val));
      } else {
        bag[key] = val;
      }
    };

    setBounded(base.composition, 'ms', num('ms'), 5, 100, 'MS%');
    setBounded(base.composition, 'pb', num('pb'), 0, 99.5, 'PB%');
    setBounded(base.composition, 'ee', num('ee'), 0, 100, 'EE%');
    setBounded(base.composition, 'fb', num('fb'), 0, 65, 'FB%');
    setBounded(base.composition, 'fdn', num('fdn'), 0, 90, 'FDN%');
    setBounded(base.composition, 'fda', num('fda'), 0, 75, 'FDA%');
    setBounded(base.composition, 'cenizas', num('cenizas'), 0, 100, 'Cenizas%');
    setBounded(base.composition, 'almidon', num('almidon'), 0, 85, 'Almidón%');

    setBounded(base.energy, 'em_aves', num('em_aves'), 0, 9500, 'EM Aves');
    setBounded(base.energy, 'em_cerdos', num('em_cerdos'), 0, 9500, 'EM Cerdos');
    setBounded(base.energy, 'en_cerdos', num('en_cerdos'), 0, 8500, 'EN Cerdos');
    setBounded(base.energy, 'em_rum_mcal_kg', num('em_rum_mcal_kg'), 0, 8, 'EM Rum');
    setBounded(base.energy, 'ndt', num('ndt'), 0, 100, 'NDT%');

    setBounded(base.minerals, 'ca_total', num('ca_total'), 0, 45, 'Ca%');
    setBounded(base.minerals, 'p_total', num('p_total'), 0, 25, 'P tot%');
    setBounded(base.minerals, 'p_disponible', num('p_disponible'), 0, 25, 'P disp%');
    setBounded(base.minerals, 'na', num('na'), 0, 42, 'Na%');
    setBounded(base.minerals, 'k', num('k'), 0, 50, 'K%');
    setBounded(base.minerals, 'cl', num('cl'), 0, 62, 'Cl%');

    // Enforce physical invariant P_disponible <= P_total
    const pTot = base.minerals.p_total;
    const pDisp = base.minerals.p_disponible;
    if (typeof pTot === 'number' && typeof pDisp === 'number' && pDisp > pTot) {
      base.minerals.p_disponible = pTot;
      rowWarnings.push(`P_disp ajustado a P_total (${pTot}%)`);
    }

    const aaKeys: Array<[ColumnTarget, string[]]> = [
      ['lys', ['lys_dig_ave', 'lys_dig_cerdo']],
      ['met', ['met_dig_ave', 'met_dig_cerdo']],
      ['met_cis', ['met_cis_dig_ave', 'met_cis_dig_cerdo']],
      ['thr', ['thr_dig_ave', 'thr_dig_cerdo']],
      ['trp', ['trp_dig_ave', 'trp_dig_cerdo']],
    ];
    for (const [colKey, aaFields] of aaKeys) {
      const v = num(colKey);
      if (v != null && v >= 0 && v <= 99) {
        for (const f of aaFields) base.aminoAcids[f] = v;
      }
    }

    const price = num('price');
    const stock = num('stock');

    rows.push({
      lineNumber: li + 1,
      ingredient: base,
      pricePYG: price != null && price >= 0 ? Math.round(price) : undefined,
      stockTons: stock != null && stock >= 0 ? +stock.toFixed(2) : undefined,
      matchedExistingId: existing ? existing.id : null,
      status: existing ? 'update' : 'create',
      warnings: rowWarnings,
    });
  }

  return {
    delimiter,
    detectedColumns,
    rows,
    errors,
  };
}

export function buildBromatologyTemplateCSV(lang: 'es' | 'en'): string {
  const header =
    lang === 'en'
      ? 'name,category,source,ms,pb,ee,fdn,em_aves,em_cerdos,ca,p_total,p_disp,lys,met,price_pyg,stock_tons'
      : 'nombre,categoria,fuente,ms,pb,ee,fdn,em_aves,em_cerdos,ca,p_total,p_disp,lys,met,precio_pyg,stock_t';
  const sample1 = 'Maíz Grano (Media),energetico,NIR Lote Zafra 2026,87.5,8.4,3.8,9.2,3360,3340,0.03,0.26,0.09,0.22,0.16,2150,42';
  const sample2 = 'Expeller de Soja Extrusado Lab,proteico_veg,Certificado Lab #412,91.0,43.2,6.8,14.1,2520,3480,0.28,0.61,0.24,2.45,0.58,3950,18';
  return `${header}\r\n${sample1}\r\n${sample2}\r\n`;
}
