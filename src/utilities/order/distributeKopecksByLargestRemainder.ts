import _ from 'lodash';

/** Доля, между которыми распределяется сумма в копейках */
export interface KopeckRemainderShareInterface {
  key: string;
  exactKopecks: number;
  eligible: boolean;
  /** Верхняя граница доли в копейках; без поля доля не ограничена сверху */
  maxKopecks?: number;
}

/**
 * Сравнивает доли для стабильной выдачи остатка: большая дробная часть, затем ключ
 * @param leftShare - первая доля
 * @param rightShare - вторая доля
 * @returns отрицательное число, если первая доля получает остаток раньше
 */
const compareRemainderPriority = (
  leftShare: KopeckRemainderShareInterface,
  rightShare: KopeckRemainderShareInterface,
): number => {
  const leftFraction = leftShare.exactKopecks - Math.floor(leftShare.exactKopecks);
  const rightFraction = rightShare.exactKopecks - Math.floor(rightShare.exactKopecks);

  if (leftFraction !== rightFraction) {
    return rightFraction - leftFraction;
  }

  return leftShare.key.localeCompare(rightShare.key);
};

/**
 * Распределяет целевую сумму в копейках по долям методом наибольшего остатка
 * @param shares - доли с точной суммой и признаком участия в остатке
 * @param targetKopecks - итоговая сумма, которую должны дать все доли
 * @returns целые копейки по ключу доли
 */
export const distributeKopecksByLargestRemainder = (
  shares: KopeckRemainderShareInterface[],
  targetKopecks: number,
): Record<string, number> => {
  const allocatedKopecks: Record<string, number> = {};

  if (_.isEmpty(shares)) {
    return allocatedKopecks;
  }

  shares.forEach((share) => {
    const flooredKopecks = Math.floor(share.exactKopecks);
    allocatedKopecks[share.key] = _.isNil(share.maxKopecks)
      ? flooredKopecks
      : Math.min(flooredKopecks, share.maxKopecks);
  });

  const allocatedTotalKopecks = shares.reduce((acc, share) => acc + allocatedKopecks[share.key], 0);
  let remainderKopecks = targetKopecks - allocatedTotalKopecks;
  const eligibleShares = shares
    .filter(({ eligible }) => eligible)
    .sort(compareRemainderPriority);

  if (_.isEmpty(eligibleShares)) {
    return allocatedKopecks;
  }

  let shareIndex = 0;
  let skippedShareCount = 0;
  while (remainderKopecks > 0) {
    const share = eligibleShares[shareIndex % eligibleShares.length];
    const currentKopecks = allocatedKopecks[share.key];
    const canIncrease = _.isNil(share.maxKopecks) || currentKopecks < share.maxKopecks;

    if (canIncrease) {
      allocatedKopecks[share.key] += 1;
      remainderKopecks -= 1;
      skippedShareCount = 0;
    } else {
      skippedShareCount += 1;
    }

    shareIndex += 1;
    if (skippedShareCount >= eligibleShares.length) {
      break;
    }
  }

  const reverseEligibleShares = [...eligibleShares].reverse();
  shareIndex = 0;
  while (remainderKopecks < 0) {
    const share = reverseEligibleShares[shareIndex % reverseEligibleShares.length];
    if (allocatedKopecks[share.key] > 0) {
      allocatedKopecks[share.key] -= 1;
      remainderKopecks += 1;
    }
    shareIndex += 1;
    if (shareIndex > reverseEligibleShares.length * (Math.abs(targetKopecks) + 1)) {
      break;
    }
  }

  return allocatedKopecks;
};

/**
 * Делит сумму строки на единицы так, чтобы сумма единиц совпала со строкой
 * @param lineAmountKopecks - сумма строки в копейках
 * @param quantity - число единиц
 * @returns суммы единиц в копейках
 */
export const splitLineKopecksToUnitAmounts = (
  lineAmountKopecks: number,
  quantity: number,
): number[] => {
  if (quantity <= 0) {
    return [];
  }

  const baseUnitAmountKopecks = Math.floor(lineAmountKopecks / quantity);
  const remainderKopecks = lineAmountKopecks - (baseUnitAmountKopecks * quantity);

  return Array.from({ length: quantity }, (_, unitIndex) => (
    baseUnitAmountKopecks + (unitIndex < remainderKopecks ? 1 : 0)
  ));
};
