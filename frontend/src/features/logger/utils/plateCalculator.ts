export const STANDARD_PLATES_KG = [25, 20, 15, 10, 5, 2.5, 1.25] as const;

export interface PlateBreakdown {
  targetWeightKg: number;
  barWeightKg: number;
  platesPerSide: number[];
  remainderKg: number;
}

/**
 * Pure helper: compute greedy barbell plate loading per side for a target total weight.
 */
export function calculateBarbellPlates(
  targetWeightKg: number,
  barWeightKg = 20,
  availablePlates: readonly number[] = STANDARD_PLATES_KG
): PlateBreakdown {
  if (!Number.isFinite(targetWeightKg) || targetWeightKg <= barWeightKg) {
    return {
      targetWeightKg: Math.max(0, targetWeightKg || 0),
      barWeightKg,
      platesPerSide: [],
      remainderKg: 0,
    };
  }

  const sortedPlates = [...availablePlates].filter((p) => p > 0).sort((a, b) => b - a);
  let remainingPerSide = (targetWeightKg - barWeightKg) / 2;
  const platesPerSide: number[] = [];

  for (const plate of sortedPlates) {
    while (remainingPerSide + 1e-6 >= plate) {
      platesPerSide.push(plate);
      remainingPerSide -= plate;
    }
  }

  const totalRemainderKg = Math.max(0, Math.round(remainingPerSide * 2 * 100) / 100);
  return {
    targetWeightKg,
    barWeightKg,
    platesPerSide,
    remainderKg: totalRemainderKg < 0.01 ? 0 : totalRemainderKg,
  };
}
