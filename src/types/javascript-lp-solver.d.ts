declare module 'javascript-lp-solver' {
  export interface LPVariable {
    [constraintOrObjective: string]: number;
  }

  export interface LPConstraint {
    min?: number;
    max?: number;
    equal?: number;
  }

  export interface LPModel {
    optimize: string;
    opType: 'min' | 'max';
    constraints: Record<string, LPConstraint>;
    variables: Record<string, LPVariable>;
    ints?: Record<string, number>;
    binaries?: Record<string, number>;
    options?: {
      tolerance?: number;
      timeout?: number;
    };
  }

  export interface LPSolution {
    feasible: boolean;
    result: number;
    bounded?: boolean;
    isIntegral?: boolean;
    [variableName: string]: number | boolean | undefined;
  }

  const solver: {
    Solve: (model: LPModel, precision?: number, full?: boolean) => LPSolution;
  };

  export default solver;
}
