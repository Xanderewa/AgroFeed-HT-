export type Species = 'aves' | 'cerdos' | 'vacunos';
export type Basis = 'MN' | 'MS';
export type Currency = 'PYG' | 'USD' | 'BRL' | 'EUR' | 'ARS';
export type PriceUnit = 'kg' | 'ton';
export type AppView = 'studio' | 'formulate' | 'ingredients' | 'scenarios' | 'settings';
export type EnzymeType = 'xilanasa' | 'carbohidrasa' | 'proteasa';

export interface Ingredient {
  id: string;
  name: string;
  category: string;
  source?: string;
  forRuminants?: boolean;
  composition: Record<string, number | null | undefined>;
  energy: Record<string, number | null | undefined>;
  minerals: Record<string, number | null | undefined>;
  aminoAcids: Record<string, number | null | undefined>;
  fattyAcids?: Record<string, number | null | undefined>;
  recommendation?: Record<string, unknown>;
  fieldSources?: Record<string, string>;
  note?: string;
  auditNote?: string;
  estimatedFields?: string[];
  isCustom?: boolean;
}

export interface RecipePreset {
  id: string;
  nombre: string;
  grupo: 'aves' | 'codornices' | 'cerdos' | 'vacunos';
  descripcion: string;
  nota: string;
  color: string;
  config: {
    species: Species;
    category: string;
    phase: string;
    sex?: string;
    performance?: string;
    system?: string;
  };
  ingredientes: string[];
}

export interface EnzymeMatrixDef {
  label: string;
  dose: string;
  pct: number;
  source: string;
  aves: Record<string, number>;
  cerdos: Record<string, number>;
}

export interface FixedValueItem {
  id: string;
  name: string;
  type: 'premix' | 'fitasa' | 'enzima' | 'otro';
  pct: number;
  price: number; // always stored in active currency per kg
  fitasaFtu?: number;
  enzima?: EnzymeType;
  matrix?: Record<string, number>;
}

export interface RestrictionBound {
  min?: number | null;
  max?: number | null;
}

export type OptimizationMode =
  | 'min_cost'
  | 'max_quality'
  | 'max_roi'
  | 'goal_eco'
  | 'robust';

export type ConfidenceLevel = 0.5 | 0.8 | 0.9 | 0.95;

export interface QualityWeights {
  energy: number;
  aminoAcids: number;
  minerals: number;
}

export interface SolverStrategyConfig {
  mode: OptimizationMode;
  budgetCapPYGPerKg?: number | null;
  confidenceLevel?: ConfidenceLevel;
  qualityWeights?: QualityWeights;
  ecoPenalty?: { nWeight: number; pWeight: number };
  advancedAAProfile?: boolean;
  strictRumenGuards?: boolean;
}

export interface ParetoPoint {
  factor: number;
  qualityIndexPct: number;
  costPerKgBasisPYG: number;
  costPerTonBasisPYG: number;
  valuePerCostRatio: number;
  feasible: boolean;
  isKnee?: boolean;
}

export interface OptimizationMeta {
  mode: OptimizationMode;
  qualityIndexPct: number;
  valuePerCostRatio: number;
  ecoLoadScore: number;
  confidencePct: number;
  energyBasisUsed: 'EM' | 'EN';
  iterations: number;
  budgetCapAppliedPYG: number | null;
  note?: string;
}

export interface FormulationConfig {
  species: Species;
  category: string;
  phase: string;
  sex: string;
  performance: string;
  system: string;
  weight: number;
  gmd: number;
  lactWeek: number;
  milkProd: number;
  ambientTemp: number | null;
  currency: Currency;
  exchangeRate: number; // PYG per USD
  priceUnit: PriceUnit;
  basis: Basis;
  activeIngredientIds: string[];
  prices: Record<string, number>; // PYG per kg (canonical internal store!)
  restrictions: Record<string, RestrictionBound>;
  nutrientTargets: Record<string, { min?: number | null; max?: number | null }>;
  fixedValues: FixedValueItem[];
  idealProteinActive: boolean;
  debTarget: number | null;
  enforceMinMaxByIngredient?: boolean;
  enforceRecommendationLimits?: boolean;
  energyBasis?: 'EM' | 'EN';
  solverStrategy?: SolverStrategyConfig;
}

export interface FormulaRow {
  id: string;
  name: string;
  category: string;
  isFixed: boolean;
  pct: number; // % in optimization basis (MN for mono, MS for vacunos)
  pctMS: number;
  pctMN: number;
  kgMSday: number | null;
  kgMNday: number | null;
  pricePerKgBasisPYG: number | null;
  pricePerKgMNPYG: number | null;
  costPerKgBasisPYG: number | null;
  costSharePct: number;
  dmPct: number;
  shadowPricePYG?: number | null;
  estimated?: boolean;
  recommendationMax?: number | null;
}

export interface ShadowPriceItem {
  id: string;
  name: string;
  category: string;
  currentPricePYG: number;
  shadowPricePYG: number; // marginal cost increase per kg added (Gs/kg)
  breakEvenPricePYG: number; // price at which ingredient enters optimal diet (Gs/kg)
  dropNeededPct: number;
  recommendationMax: number | null;
}

export interface SensitivityPoint {
  factor: number; // e.g. 0.6 to 1.6
  pricePYG: number;
  inclusionPct: number;
  costPerTonBasisPYG: number;
  feasible: boolean;
}

export interface SensitivityResult {
  ingredientId: string;
  ingredientName: string;
  basePricePYG: number;
  baseInclusionPct: number;
  baseCostPerTonPYG: number;
  points: SensitivityPoint[];
  entryPricePYG: number | null;
  exitPricePYG: number | null;
}

export interface InfeasibilityBlocker {
  id: string;
  label: string;
  type: 'nutrient' | 'ingredient' | 'fiber' | 'deb';
  suggestion: string;
}

export interface AntiNutritionalAlert {
  id: string;
  severity: 'info' | 'warn' | 'bad';
  title: string;
  detail: string;
}

export interface EnEstimate {
  source: string;
  emRef: number;
  enKcalKg: number;
  enRatio: number;
  caRef: number | null;
}

export interface NutrientCheck {
  id: string;
  label: string;
  unit: string;
  targetMin: number | null;
  targetMax: number | null;
  actual: number | null;
  status: 'ok' | 'warn' | 'bad' | 'missing';
  deltaPct: number | null;
  missingIngredients: string[];
}

export interface SemaphoreSummary {
  ok: number;
  warn: number;
  bad: number;
  missing: number;
}

export interface RumenSummary {
  cmsKgDay: number;
  fdnPct: number;
  peFdnPct: number;
  pdrPctPb: number;
  pndrPctPb: number;
  caPRatio: number | null;
  ureaPctMS: number;
  dcadMeqKg: number | null;
  nsRatio: number | null;
  starchPctMS: number;
  acidosisRisk: 'bajo' | 'medio' | 'alto';
}

export interface FormulationResult {
  feasible: boolean;
  feasibilityLevel: 'factible' | 'relajado' | 'inviable';
  usedRelaxation: number; // 1.0 = strict
  species: Species;
  basis: Basis;
  costPerKgBasisPYG: number;
  costPerTonBasisPYG: number;
  costPerKgMNPYG: number;
  costPerTonMNPYG: number;
  rows: FormulaRow[];
  nutrients: NutrientCheck[];
  supply: Record<string, number | null>;
  semaphore: SemaphoreSummary;
  warnings: string[];
  alerts: AntiNutritionalAlert[];
  infeasibilityBlockers?: InfeasibilityBlocker[];
  debActual?: number | null;
  enEstimate?: EnEstimate | null;
  relaxationNote?: string;
  rumen?: RumenSummary;
  cmsKgDay?: number | null;
  solvedAt: string;
  optimizationMeta?: OptimizationMeta;
}

export type BatchStage =
  | 'macro_energia'
  | 'proteicos'
  | 'minerales_aa'
  | 'premezcla_enzimas'
  | 'liquidos';

export interface BatchStep {
  order: number;
  id: string;
  name: string;
  stage: BatchStage;
  stageLabel: string;
  pct: number;
  targetKg: number;
  minKg: number;
  maxKg: number;
  cumulativeKg: number;
  costPYG: number;
  note: string;
}

export interface BatchOrder {
  batchSizeKg: number;
  tolerancePct: number;
  totalCostPYG: number;
  costPerKgPYG: number;
  steps: BatchStep[];
  mixingNotes: string[];
}

export interface BackupPayload {
  app: 'AgroFeed Studio';
  schemaVersion: number;
  exportedAt: string;
  customIngredients: Ingredient[];
  ingredientOverrides: Record<string, Partial<Ingredient>>;
  prices: Record<string, number>;
  scenarios: SavedScenario[];
}

export interface SavedScenario {
  id: string;
  nombre: string;
  fecha: string;
  config: FormulationConfig;
  result: FormulationResult;
  notes?: string;
}

export interface EconomicsInput {
  species: Species;
  mode: 'carne' | 'huevos' | 'leche';
  costPerKgPYG: number;
  dailyIntakeKg: number;
  dailyGainKg?: number;
  eggsPerDay?: number;
  milkLitersDay?: number;
  salePricePerUnitPYG: number;
  headCount: number;
  days: number;
}

export interface EconomicsResult {
  costPerUnitOutputPYG: number | null;
  revenuePerDayPYG: number | null;
  feedCostPerDayPYG: number | null;
  iofcPerDayPYG: number | null;
  feedConversion: number | null;
  totalPeriodProfitPYG: number | null;
  marginPct: number | null;
}

export interface MultiBlendItem {
  scenarioId: string;
  nombre: string;
  species: Species;
  tons: number;
}

export interface MultiBlendResult {
  totalTons: number;
  totalCostPYG: number;
  avgCostPerTonPYG: number;
  ingredients: Array<{
    id: string;
    name: string;
    category: string;
    kg: number;
    tons: number;
    sharePct: number;
    costPYG: number;
  }>;
}
