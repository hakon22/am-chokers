import _ from 'lodash';

import { OrderDiscountSourceEnum } from '@server/types/order/enums/order.discount.source.enum';

/** Ссылка комплекта на товар или группу */
export type KitTargetReference = {
  id: number;
  itemId: number | null;
  groupId: number | null;
  /** Текущая группа товара, если ссылка ведёт на товар */
  itemGroupId: number | null;
};

/** Правило комплекта для расчёта в браузере и на сервере */
export type KitRule = {
  id: number;
  name: string;
  discountPercent: number;
  oneSetCoversGroup: boolean;
  oneDiscountedUnitPerSet: boolean;
  includeTargets: KitTargetReference[];
  discountTargets: KitTargetReference[];
};

/**
 * Проверяет, что товар удовлетворяет include-целям комплекта
 * @param itemId - id товара
 * @param groupId - id группы товара или null
 * @param kit - правило комплекта
 * @returns true, если товар входит в состав комплекта
 */
export const itemMatchesKitInclude = (itemId: number, groupId: number | null, kit: KitRule): boolean => (
  kit.includeTargets.some((target) => {
    if (target.itemId === itemId) {
      return true;
    }

    if (!_.isNil(target.groupId) && target.groupId === groupId) {
      return true;
    }

    return false;
  })
);

/** Строка корзины, которая участвует в расчёте комплекта */
export type KitCartLine = {
  itemId: number;
  groupId: number | null;
  price: number;
  discountPrice: number;
  count: number;
};

/** Доля строки: несколько штук с одной скидкой комплекта или без неё */
export type KitAllocationPart = {
  itemId: number;
  count: number;
  price: number;
  catalogDiscountPrice: number;
  discountPrice: number;
  kitId: number | null;
  kitName: string | null;
  kitDiscountPercent: number | null;
  kitDiscountAmount: number;
};

/** Строка корзины после распределения скидок комплектов */
export type KitQuoteLine = {
  itemId: number;
  count: number;
  price: number;
  fullAmount: number;
  payAmount: number;
  parts: KitAllocationPart[];
};

/** Сумма скидки одного сработавшего комплекта */
export type KitDiscountLine = {
  kitId: number;
  kitName: string;
  discountPercent: number;
  amount: number;
};

/** Результат расчёта комплектов по отмеченным строкам */
export type KitQuote = {
  lines: KitQuoteLine[];
  discounts: KitDiscountLine[];
};

type KitPiece = {
  index: number;
  itemId: number;
  groupId: number | null;
  price: number;
  catalogDiscountPrice: number;
  showcasePrice: number;
};

/**
 * Рубли скидки комплекта с одной штуки
 * @param showcasePrice - витринная цена после каталожной скидки
 * @param discountPercent - процент комплекта
 * @returns рубли, которые добавляются к каталожной скидке и не делают итог выше цены
 */
export const getKitDiscountAmount = (showcasePrice: number, discountPercent: number): number => {
  if (!discountPercent || showcasePrice <= 0) {
    return 0;
  }

  const rawAmount = Math.round((showcasePrice * discountPercent) / 100);

  return Math.min(Math.max(rawAmount, 0), showcasePrice);
};

/**
 * Текущая группа товара из ссылки или из строки корзины
 * @param target - ссылка комплекта
 * @param lines - строки корзины
 * @returns id группы или null
 */
const resolveItemGroupId = (target: KitTargetReference, lines: KitCartLine[]): number | null => {
  if (!_.isNil(target.itemGroupId)) {
    return target.itemGroupId;
  }

  if (_.isNil(target.itemId)) {
    return null;
  }

  const line = lines.find((cartLine) => cartLine.itemId === target.itemId);

  return line?.groupId ?? null;
};

/**
 * Убирает товарную ссылку, пока товар входит в группу, выбранную в том же списке
 * @param targets - ссылки одного списка
 * @param lines - строки корзины
 * @returns ссылки, которые задают слоты состава или лимит скидки
 */
const getEffectiveTargets = (targets: KitTargetReference[], lines: KitCartLine[]): KitTargetReference[] => {
  const selectedGroupIds = new Set(
    targets
      .filter(({ groupId }) => !_.isNil(groupId))
      .map(({ groupId }) => groupId),
  );

  return targets.filter((target) => {
    if (_.isNil(target.itemId)) {
      return !_.isNil(target.groupId);
    }

    const itemGroupId = resolveItemGroupId(target, lines);

    if (_.isNil(itemGroupId)) {
      return true;
    }

    return !selectedGroupIds.has(itemGroupId);
  });
};

/**
 * Штука подходит под ссылку
 * @param piece - одна штука товара
 * @param target - ссылка комплекта
 * @returns true, если штука закрывает эту ссылку
 */
const pieceMatchesTarget = (piece: KitPiece, target: KitTargetReference): boolean => {
  if (!_.isNil(target.itemId)) {
    return piece.itemId === target.itemId;
  }

  if (!_.isNil(target.groupId)) {
    return piece.groupId === target.groupId;
  }

  return false;
};

/**
 * Разворачивает строки корзины в штуки
 * @param lines - строки корзины
 * @returns штуки в стабильном порядке
 */
const expandPieces = (lines: KitCartLine[]): KitPiece[] => {
  const pieces: KitPiece[] = [];

  lines.forEach((line) => {
    const count = Math.max(line.count, 0);
    const showcasePrice = line.price - line.discountPrice;

    for (let unitIndex = 0; unitIndex < count; unitIndex += 1) {
      pieces.push({
        index: pieces.length,
        itemId: line.itemId,
        groupId: line.groupId,
        price: line.price,
        catalogDiscountPrice: line.discountPrice,
        showcasePrice,
      });
    }
  });

  return pieces;
};

/**
 * Сравнивает штуки: сначала дешевле, при равенстве меньший id товара
 * @param left - первая штука
 * @param right - вторая штука
 * @returns отрицательное число, если left должна получить скидку раньше
 */
const comparePiecesByPrice = (left: KitPiece, right: KitPiece): number => {
  if (left.showcasePrice !== right.showcasePrice) {
    return left.showcasePrice - right.showcasePrice;
  }

  if (left.itemId !== right.itemId) {
    return left.itemId - right.itemId;
  }

  return left.index - right.index;
};

/**
 * Сколько свободных штук закрывают ссылку
 * @param pieces - все штуки корзины
 * @param blockedPieceIndexes - штуки, занятые другими комплектами
 * @param target - ссылка состава или скидки
 * @returns количество штук
 */
const countAvailablePieces = (
  pieces: KitPiece[],
  blockedPieceIndexes: Set<number>,
  target: KitTargetReference,
): number => pieces.filter((piece) => !blockedPieceIndexes.has(piece.index) && pieceMatchesTarget(piece, target)).length;

/**
 * Выбирает штуки, на которые этот комплект даёт скидку
 * @param kit - комплект
 * @param pieces - штуки корзины
 * @param lines - исходные строки, нужны для состава групп
 * @param blockedPieceIndexes - штуки, недоступные этому комплекту
 * @returns индексы штук со скидкой этого комплекта
 */
const allocateKitPieces = (
  kit: KitRule,
  pieces: KitPiece[],
  lines: KitCartLine[],
  blockedPieceIndexes: Set<number>,
): Set<number> => {
  const allocation = new Set<number>();

  if (!kit.discountPercent || !kit.includeTargets.length || !kit.discountTargets.length) {
    return allocation;
  }

  const includeTargets = getEffectiveTargets(kit.includeTargets, lines);

  if (!includeTargets.length) {
    return allocation;
  }

  const completeSets = Math.min(
    ...includeTargets.map((target) => countAvailablePieces(pieces, blockedPieceIndexes, target)),
  );

  if (completeSets < 1) {
    return allocation;
  }

  const discountTargets = getEffectiveTargets(kit.discountTargets, lines)
    .slice()
    .sort((left, right) => left.id - right.id);
  const availablePieces = pieces
    .filter((piece) => !blockedPieceIndexes.has(piece.index))
    .sort(comparePiecesByPrice);

  if (kit.oneSetCoversGroup) {
    availablePieces.forEach((piece) => {
      if (
        discountTargets.some((target) => pieceMatchesTarget(piece, target))
        && getKitDiscountAmount(piece.showcasePrice, kit.discountPercent) > 0
      ) {
        allocation.add(piece.index);
      }
    });

    return allocation;
  }

  if (kit.oneDiscountedUnitPerSet) {
    const matchingPieces = availablePieces.filter((piece) => (
      discountTargets.some((target) => pieceMatchesTarget(piece, target))
      && getKitDiscountAmount(piece.showcasePrice, kit.discountPercent) > 0
    ));

    matchingPieces.slice(0, completeSets).forEach((piece) => {
      allocation.add(piece.index);
    });

    return allocation;
  }

  discountTargets.forEach((target) => {
    const matchingPieces = availablePieces.filter((piece) => (
      pieceMatchesTarget(piece, target)
      && !allocation.has(piece.index)
      && getKitDiscountAmount(piece.showcasePrice, kit.discountPercent) > 0
    ));
    matchingPieces.slice(0, completeSets).forEach((piece) => {
      allocation.add(piece.index);
    });
  });

  return allocation;
};

/**
 * Сумма скидки комплекта, если он один в этой корзине
 * @param kit - комплект
 * @param pieces - штуки корзины
 * @param lines - строки корзины
 * @returns рубли скидки
 */
const getStandaloneDiscountAmount = (kit: KitRule, pieces: KitPiece[], lines: KitCartLine[]): number => {
  const allocation = allocateKitPieces(kit, pieces, lines, new Set());

  return pieces.reduce((sum, piece) => {
    if (!allocation.has(piece.index)) {
      return sum;
    }

    return sum + getKitDiscountAmount(piece.showcasePrice, kit.discountPercent);
  }, 0);
};

/**
 * Подпись распределения штук по комплектам
 * @param claim - индекс штуки и id комплекта
 * @returns строка для поиска повтора
 */
const getClaimSignature = (claim: Map<number, number>): string => [...claim.entries()]
  .sort((left, right) => left[0] - right[0])
  .map(([pieceIndex, kitId]) => `${pieceIndex}:${kitId}`)
  .join('|');

/**
 * Собирает комплекты, участвующие в цикле перераспределения
 * @param cycleStates - состояния от первого повтора подписи до текущего
 * @param pieces - штуки корзины
 * @returns id комплектов, у которых менялся владелец штуки
 */
const collectCycleParticipantKitIds = (cycleStates: Map<number, number>[], pieces: KitPiece[]): Set<number> => {
  const participantKitIds = new Set<number>();

  cycleStates.forEach((currentClaim, stateIndex) => {
    const previousClaim = stateIndex === 0
      ? cycleStates[cycleStates.length - 1]
      : cycleStates[stateIndex - 1];

    pieces.forEach(({ index }) => {
      const previousOwnerKitId = previousClaim.get(index);
      const currentOwnerKitId = currentClaim.get(index);

      if (previousOwnerKitId === currentOwnerKitId) {
        return;
      }

      if (!_.isNil(previousOwnerKitId)) {
        participantKitIds.add(previousOwnerKitId);
      }

      if (!_.isNil(currentOwnerKitId)) {
        participantKitIds.add(currentOwnerKitId);
      }
    });
  });

  return participantKitIds;
};

/**
 * Комплект, который выбывает из цикла
 * @param kits - комплекты, которые ещё участвуют
 * @param pieces - штуки корзины
 * @param lines - строки корзины
 * @param cycleParticipantKitIds - комплекты внутри цикла
 * @returns комплект с наименьшей собственной скидкой, при равенстве с большим id
 */
const chooseExcludedKit = (
  kits: KitRule[],
  pieces: KitPiece[],
  lines: KitCartLine[],
  cycleParticipantKitIds: Set<number>,
): KitRule | null => {
  const pool = kits.filter((kit) => cycleParticipantKitIds.has(kit.id));

  if (!pool.length) {
    return null;
  }

  return pool.slice().sort((left, right) => {
    const leftAmount = getStandaloneDiscountAmount(left, pieces, lines);
    const rightAmount = getStandaloneDiscountAmount(right, pieces, lines);

    if (leftAmount !== rightAmount) {
      return leftAmount - rightAmount;
    }

    return right.id - left.id;
  })[0];
};

/**
 * Одно распределение с учётом уже занятых штук
 * @param kits - активные комплекты
 * @param pieces - штуки корзины
 * @param lines - строки корзины
 * @param claim - распределение предыдущего шага
 * @returns новое распределение
 */
const proposeClaim = (
  kits: KitRule[],
  pieces: KitPiece[],
  lines: KitCartLine[],
  claim: Map<number, number>,
): Map<number, number> => {
  const proposals = new Map<number, Set<number>>();

  kits.forEach((kit) => {
    const blockedPieceIndexes = new Set<number>();

    claim.forEach((ownerKitId, pieceIndex) => {
      if (ownerKitId !== kit.id) {
        blockedPieceIndexes.add(pieceIndex);
      }
    });

    proposals.set(kit.id, allocateKitPieces(kit, pieces, lines, blockedPieceIndexes));
  });

  const nextClaim = new Map<number, number>();

  pieces.forEach((piece) => {
    const claimants = kits.filter((kit) => {
      if (!proposals.get(kit.id)?.has(piece.index)) {
        return false;
      }

      return getKitDiscountAmount(piece.showcasePrice, kit.discountPercent) > 0;
    });

    if (!claimants.length) {
      return;
    }

    const winner = claimants.slice().sort((left, right) => {
      const leftAmount = getKitDiscountAmount(piece.showcasePrice, left.discountPercent);
      const rightAmount = getKitDiscountAmount(piece.showcasePrice, right.discountPercent);

      if (leftAmount !== rightAmount) {
        return rightAmount - leftAmount;
      }

      return left.id - right.id;
    })[0];

    nextClaim.set(piece.index, winner.id);
  });

  return nextClaim;
};

/**
 * Сводит конфликты комплектов к одному распределению
 * @param kits - комплекты
 * @param pieces - штуки корзины
 * @param lines - строки корзины
 * @returns индекс штуки и id комплекта, который дал ей скидку
 */
const settleKitClaims = (kits: KitRule[], pieces: KitPiece[], lines: KitCartLine[]): Map<number, number> => {
  const excludedKitIds = new Set<number>();
  const maximumSettlementSteps = 10_000;

  while (excludedKitIds.size < kits.length) {
    const activeKits = kits.filter(({ id }) => !excludedKitIds.has(id));
    const claimStates: Map<number, number>[] = [new Map()];
    const firstSignatureIndex = new Map<string, number>([[getClaimSignature(new Map()), 0]]);
    let claim = new Map<number, number>();
    let isStable = false;
    let shouldExcludeKit = false;

    for (let step = 0; step < maximumSettlementSteps; step += 1) {
      const nextClaim = proposeClaim(activeKits, pieces, lines, claim);
      const nextSignature = getClaimSignature(nextClaim);

      if (nextSignature === getClaimSignature(claim)) {
        claim = nextClaim;
        isStable = true;
        break;
      }

      const repeatedSignatureIndex = firstSignatureIndex.get(nextSignature);

      if (!_.isNil(repeatedSignatureIndex)) {
        const cycleStates = [...claimStates.slice(repeatedSignatureIndex), nextClaim];
        const cycleParticipantKitIds = collectCycleParticipantKitIds(cycleStates, pieces);
        const excludedKit = chooseExcludedKit(activeKits, pieces, lines, cycleParticipantKitIds);

        if (!excludedKit) {
          claim = nextClaim;
          isStable = true;
          break;
        }

        excludedKitIds.add(excludedKit.id);
        shouldExcludeKit = true;
        break;
      }

      claimStates.push(nextClaim);
      firstSignatureIndex.set(nextSignature, claimStates.length - 1);
      claim = nextClaim;
    }

    if (!shouldExcludeKit) {
      if (!isStable) {
        throw new Error('Kit claim settlement exceeded maximum steps');
      }

      return claim;
    }
  }

  return new Map();
};

/**
 * Собирает доли строки из распределения штук
 * @param line - исходная строка
 * @param pieces - штуки этой строки
 * @param claim - победившие комплекты
 * @param kitsById - комплекты по id
 * @returns доли со скидкой и без неё
 */
const buildLineParts = (
  line: KitCartLine,
  pieces: KitPiece[],
  claim: Map<number, number>,
  kitsById: Map<number, KitRule>,
): KitAllocationPart[] => {
  const grouped = new Map<string, KitAllocationPart>();

  pieces.forEach((piece) => {
    const kitId = claim.get(piece.index) ?? null;
    const kit = _.isNil(kitId) ? null : kitsById.get(kitId) ?? null;
    const kitDiscountAmount = kit ? getKitDiscountAmount(piece.showcasePrice, kit.discountPercent) : 0;
    const key = kit ? String(kit.id) : 'catalog';
    const existing = grouped.get(key);

    if (existing) {
      existing.count += 1;
      return;
    }

    grouped.set(key, {
      itemId: line.itemId,
      count: 1,
      price: line.price,
      catalogDiscountPrice: line.discountPrice,
      discountPrice: line.discountPrice + kitDiscountAmount,
      kitId: kit?.id ?? null,
      kitName: kit?.name ?? null,
      kitDiscountPercent: kit?.discountPercent ?? null,
      kitDiscountAmount,
    });
  });

  return [...grouped.values()].sort((left, right) => {
    if (_.isNil(left.kitId)) {
      return 1;
    }

    if (_.isNil(right.kitId)) {
      return -1;
    }

    return left.kitId - right.kitId;
  });
};

/**
 * Считает скидки комплектов по отмеченным строкам корзины
 * @param lines - товары, которые идут в заказ
 * @param kits - активные комплекты с полным составом
 * @returns доли строк и суммы по комплектам
 */
export const calculateKitDiscount = (lines: KitCartLine[], kits: KitRule[]): KitQuote => {
  const activeKits = kits
    .filter(({ discountPercent }) => discountPercent > 0)
    .slice()
    .sort((left, right) => left.id - right.id);
  const pieces = expandPieces(lines);
  const claim = settleKitClaims(activeKits, pieces, lines);
  const kitsById = new Map(activeKits.map((kit) => [kit.id, kit]));

  let pieceCursor = 0;

  const quoteLines = lines.map((line) => {
    const linePieces = pieces.slice(pieceCursor, pieceCursor + Math.max(line.count, 0));
    pieceCursor += Math.max(line.count, 0);
    const parts = buildLineParts(line, linePieces, claim, kitsById);
    const payAmount = parts.reduce((sum, part) => sum + ((part.price - part.discountPrice) * part.count), 0);

    return {
      itemId: line.itemId,
      count: line.count,
      price: line.price,
      fullAmount: line.price * line.count,
      payAmount,
      parts,
    };
  });
  const discounts = activeKits.flatMap((kit) => {
    const amount = quoteLines.reduce((sum, line) => sum + line.parts.reduce((partSum, part) => {
      if (part.kitId !== kit.id) {
        return partSum;
      }

      return partSum + (part.kitDiscountAmount * part.count);
    }, 0), 0);

    if (!amount) {
      return [];
    }

    return [{
      kitId: kit.id,
      kitName: kit.name,
      discountPercent: kit.discountPercent,
      amount,
    }];
  });

  return {
    lines: quoteLines,
    discounts,
  };
};

/**
 * Выбирает источник скидки для оформления
 * @param kitPayable - сумма с комплектами, либо null, если скидки комплекта нет
 * @param promotionalPayable - сумма с промокодом, либо null, если промокода нет
 * @param manualSource - ручной выбор, пока этот вариант ещё доступен
 * @returns KIT, PROMOTIONAL или null
 */
export const chooseCheckoutDiscountSource = (
  kitPayable: number | null,
  promotionalPayable: number | null,
  manualSource: OrderDiscountSourceEnum | null,
): OrderDiscountSourceEnum | null => {
  const kitAvailable = !_.isNil(kitPayable);
  const promotionalAvailable = !_.isNil(promotionalPayable);

  if (!kitAvailable && !promotionalAvailable) {
    return null;
  }

  if (kitAvailable && !promotionalAvailable) {
    return OrderDiscountSourceEnum.KIT;
  }

  if (!kitAvailable && promotionalAvailable) {
    return OrderDiscountSourceEnum.PROMOTIONAL;
  }

  if (manualSource === OrderDiscountSourceEnum.KIT && kitAvailable) {
    return OrderDiscountSourceEnum.KIT;
  }

  if (manualSource === OrderDiscountSourceEnum.PROMOTIONAL && promotionalAvailable) {
    return OrderDiscountSourceEnum.PROMOTIONAL;
  }

  if ((promotionalPayable as number) < (kitPayable as number)) {
    return OrderDiscountSourceEnum.PROMOTIONAL;
  }

  return OrderDiscountSourceEnum.KIT;
};

/**
 * Источник, который сохраняется в заказе
 * @param requestedSource - значение из запроса, если клиент его прислал
 * @param kitApplied - комплект дал скидку хотя бы одной штуке
 * @param promotionalApplied - промокод проверен и сохранён
 * @returns фактически применённая скидка или null
 */
export const resolveStoredDiscountSource = (
  requestedSource: OrderDiscountSourceEnum | null | undefined,
  kitApplied: boolean,
  promotionalApplied: boolean,
): OrderDiscountSourceEnum | null => {
  if (requestedSource === OrderDiscountSourceEnum.KIT) {
    if (kitApplied) {
      return OrderDiscountSourceEnum.KIT;
    }

    return promotionalApplied ? OrderDiscountSourceEnum.PROMOTIONAL : null;
  }

  if (requestedSource === OrderDiscountSourceEnum.PROMOTIONAL || (_.isNil(requestedSource) && promotionalApplied)) {
    return promotionalApplied ? OrderDiscountSourceEnum.PROMOTIONAL : null;
  }

  return null;
};
