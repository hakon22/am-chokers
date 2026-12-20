import { projectCheckoutPublicPromotional } from '@/utilities/promotional/projectCheckoutPublicPromotional';
import type { OrderInterface } from '@/types/order/Order';
import type { OrderEntity } from '@server/db/entities/order.entity';

/**
 * Готовит заказ для публичного ответа createOne без чувствительных полей промокода
 * @param order - заказ после записи в БД
 * @returns заказ с ограниченным promotional для API
 */
export const projectOrderForCheckoutResponse = (
  order: OrderEntity | OrderInterface,
): OrderInterface => ({
  ...order,
  promotional: projectCheckoutPublicPromotional(order.promotional) ?? undefined,
} as OrderInterface);