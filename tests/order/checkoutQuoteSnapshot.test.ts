import { describe, expect, it } from 'vitest';

import { DeliveryTypeEnum } from '@server/types/delivery/enums/delivery.type.enum';
import {
  buildConfirmedQuoteCartSelectionSignature,
  buildConfirmedQuoteSelectionBindingSignature,
} from '@/utilities/order/checkoutQuoteSnapshot';
import type { CartItemInterface } from '@/types/cart/Cart';

describe('checkoutQuoteSnapshot', () => {
  it('сохраняет подпись после внутренней синхронизации и сбрасывает её при ручном изменении количества', () => {
    const deliveryBinding = {
      deliveryType: DeliveryTypeEnum.CDEK,
      savedDeliveryPrice: 350,
      deliveryAddress: 'point-1',
    };
    const cartListAfterSync = [{
      id: 'cart-1',
      count: 2,
      item: { id: 11 },
    }] as CartItemInterface[];
    const cartListAfterManualIncrement = [{
      id: 'cart-1',
      count: 3,
      item: { id: 11 },
    }] as CartItemInterface[];
    const bindingFromResponse = buildConfirmedQuoteSelectionBindingSignature(cartListAfterSync, deliveryBinding);
    const bindingAfterSyncRender = buildConfirmedQuoteSelectionBindingSignature(cartListAfterSync, deliveryBinding);
    const bindingAfterManualChange = buildConfirmedQuoteSelectionBindingSignature(cartListAfterManualIncrement, deliveryBinding);

    expect(buildConfirmedQuoteCartSelectionSignature(cartListAfterSync)).toBe('cart-1:2');
    expect(bindingFromResponse).toBe(bindingAfterSyncRender);
    expect(bindingAfterManualChange).not.toBe(bindingFromResponse);
    expect(bindingAfterManualChange).toBe('cart-1:3@@CDEK@@350@@point-1');
  });
});