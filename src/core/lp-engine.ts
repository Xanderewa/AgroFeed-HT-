import type { FormulationConfig, FormulationResult, Ingredient } from '../domain/types';
import { dispatchFormulation } from './solver/dispatcher';
import {
  computeFixedContributions,
  computeSemaphore,
  getDmPct,
  getPhytaseCredit,
  pricePerKgBasisPYG,
  readNutrient,
} from './solver/lp-builder';

export {
  computeFixedContributions,
  computeSemaphore,
  getDmPct,
  getPhytaseCredit,
  pricePerKgBasisPYG,
  readNutrient,
};

export function formulateRation(
  config: FormulationConfig,
  catalog: Ingredient[]
): FormulationResult {
  return dispatchFormulation(config, catalog);
}
