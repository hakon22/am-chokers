import type { PromotionalInterface } from '@/types/promotional/PromotionalInterface';
import type { PromotionalEntity } from '@server/db/entities/promotional.entity';

/** Промокод в публичном ответе оформления без персональных данных */
export interface CheckoutPublicPromotionalInterface {
  id: number;
  name: string;
  description: string;
  discount: number | null;
  discountPercent: number | null;
  freeDelivery: boolean;
  buyTwoGetOne: boolean;
  singleUse: boolean;
  items: { id: number; }[];
}

/**
 * Ограничивает промокод полями, нужными клиенту для расчёта и отображения
 * @param promotional - полная сущность или интерфейс промокода
 * @returns публичное представление без users и лишних связей
 */
export const projectCheckoutPublicPromotional = (
  promotional: PromotionalEntity | PromotionalInterface | null | undefined,
): CheckoutPublicPromotionalInterface | null => {
  if (!promotional) {
    return null;
  }

  return {
    id: promotional.id,
    name: promotional.name,
    description: promotional.description,
    discount: promotional.discount ?? null,
    discountPercent: promotional.discountPercent ?? null,
    freeDelivery: promotional.freeDelivery,
    buyTwoGetOne: promotional.buyTwoGetOne,
    singleUse: promotional.singleUse,
    items: (promotional.items ?? []).map((item) => ({ id: item.id })),
  };
};