import * as yup from 'yup';
import _ from 'lodash';

import { DeliveryTypeEnum } from '@server/types/delivery/enums/delivery.type.enum';
import { OrderStatusEnum } from '@server/types/order/enums/order.status.enum';
import { SalesReportPromoFilterEnum } from '@server/types/reports/sales/enums/sales-report-promo-filter.enum';
import { ItemSortEnum } from '@server/types/item/enums/item.sort.enum';
import { MessageTypeEnum } from '@server/types/message/enums/message.type.enum';
import { UserLangEnum } from '@server/types/user/enums/user.lang.enum';
import { BannerMediaTypeEnum } from '@server/types/banner/enums/banner.media.type.enum';
import { TableSortOrderEnum } from '@server/types/table/table-sort-order.enum';
import { UserListSortFieldEnum } from '@server/types/user/enums/user-list-sort-field.enum';
import { TryOnReportSortFieldEnum } from '@server/types/reports/try-on/enums/try-on-report-sort-field.enum';
import { ChartPeriodEnum } from '@server/types/reports/enums/chart-period.enum';
import { AiTryOnVtoTypeEnum } from '@server/types/ai/enums/ai-try-on-vto-type.enum';
import { parseCatalogIdQueryValue, type CatalogIdQueryValue } from '@shared/parse-catalog-id-query-value';

const catalogIdQueryArraySchema = yup
  .mixed<number[]>()
  .transform((value) => parseCatalogIdQueryValue(value as CatalogIdQueryValue))
  .optional();

export const userOptionalParamsSchema = yup.object().shape({
  userId: yup
    .number()
    .transform((value) => +value)
    .optional(),
});

export const booleanSchema = yup
  .mixed<boolean>()
  .transform((value) => ['true', true].includes(value) ? true : false)
  .optional();

export const queryOptionalSchema = userOptionalParamsSchema.concat(yup.object().shape({
  withDeleted: booleanSchema.default(false),
  withUser: booleanSchema,
}));

export const queryIdOptionalSchema = yup.object().shape({
  id: yup
    .number()
    .transform((value) => +value)
    .optional(),
}).concat(queryOptionalSchema);

export const queryIdRequiredSchema = yup.object().shape({
  id: yup
    .number()
    .transform((value) => +value)
    .required(),
}).concat(queryOptionalSchema);

export const paramsIdSchema = yup.object().shape({
  id: yup
    .number()
    .transform((value) => +value)
    .required(),
});

export const kitTreeQuerySchema = yup.object().shape({
  groupId: yup
    .number()
    .transform((value) => +value)
    .positive()
    .optional(),
  search: yup
    .string()
    .trim()
    .transform((value: string) => value || undefined)
    .optional(),
  itemIds: yup
    .array()
    .of(yup.number().integer().positive().required())
    .transform((_value, originalValue) => {
      if (_.isNil(originalValue) || originalValue === '') {
        return undefined;
      }

      const rawValues = Array.isArray(originalValue) ? originalValue : String(originalValue).split(',');

      return rawValues
        .map((entry) => String(entry).trim())
        .filter(Boolean);
    })
    .optional(),
});

export const kitItemsQuerySchema = yup.object().shape({
  itemIds: yup
    .array()
    .of(yup.number().integer().positive().required())
    .transform((_value, originalValue) => {
      if (_.isNil(originalValue) || originalValue === '') {
        return [];
      }

      const rawValues = Array.isArray(originalValue) ? originalValue : String(originalValue).split(',');

      return rawValues
        .map((entry) => String(entry).trim())
        .filter(Boolean);
    })
    .default([]),
});

export const queryPaginationSchema = yup.object().shape({
  limit: yup
    .number()
    .integer()
    .transform((value) => +value)
    .min(0)
    .notRequired(),
  offset: yup
    .number()
    .integer()
    .transform((value) => +value)
    .min(0)
    .notRequired(),
});

export const queryDatePeriodParams = yup.object().shape({
  from: yup.string().optional(),
  to: yup.string().optional(),
});

export const querySalesReportParams = queryDatePeriodParams.concat(yup.object().shape({
  deliveryTypes: yup.array(yup.string().oneOf(Object.values(DeliveryTypeEnum)).defined()).optional(),
  promoFilter: yup.string().oneOf(Object.values(SalesReportPromoFilterEnum)).optional(),
  ignorePeriod: booleanSchema,
}));

export const queryPaginationWithParams = queryPaginationSchema
  .concat(queryDatePeriodParams.concat(
    userOptionalParamsSchema.concat(yup.object().shape({
      withDeleted: booleanSchema,
      showAccepted: booleanSchema,
      search: yup.string().optional(),
    }))),
  );

/**
 * Схема query-параметров сортировки Ant Design Table для конкретного endpoint
 * @param allowedSortFields - whitelist полей sortField
 * @returns yup-схема с проверкой пары sortField + sortOrder
 */
export const createTableSortParamsSchema = (allowedSortFields: readonly string[]) => yup.object({
  sortField: yup.string().oneOf([...allowedSortFields]).optional(),
  sortOrder: yup.string().oneOf(Object.values(TableSortOrderEnum)).optional(),
}).test(
  'table-sort-pair',
  'sortField and sortOrder must be provided together',
  ({ sortField, sortOrder }) =>
    (_.isNil(sortField) && _.isNil(sortOrder))
    || (!_.isNil(sortField) && !_.isNil(sortOrder)),
);

export const queryUsersListParams = queryPaginationWithParams.concat(
  createTableSortParamsSchema(Object.values(UserListSortFieldEnum)),
);

export const queryTryOnReportParams = queryPaginationSchema.concat(
  createTableSortParamsSchema(Object.values(TryOnReportSortFieldEnum)),
);

export const queryTryOnAnalyticsReportParams = queryDatePeriodParams.concat(yup.object().shape({
  ignorePeriod: booleanSchema,
  chartPeriod: yup.string().oneOf(Object.values(ChartPeriodEnum)).optional(),
  vtoTypes: yup.array(yup.string().oneOf(Object.values(AiTryOnVtoTypeEnum)).defined()).optional(),
  attributionWindowDays: yup
    .number()
    .integer()
    .transform((value) => +value)
    .oneOf([...[1, 3, 7, 14, 30]])
    .optional(),
}));

export const queryOrderParams = queryPaginationSchema.concat(
  userOptionalParamsSchema.concat(yup.object().shape({
    withDeleted: booleanSchema,
    statuses: yup.array(yup.string().oneOf(Object.values(OrderStatusEnum)).defined()),
  })),
);

export const queryPromotionalParams = yup.object().shape({
  withDeleted: booleanSchema,
  withExpired: booleanSchema,
  name: yup.string().optional(),
});

export const queryBannerParams = yup.object().shape({
  withDeleted: booleanSchema,
});

export const querySearchParams = yup.object().shape({
  withDeleted: booleanSchema,
  search: yup.string(),
});

export const queryUploadImageParams = yup.object().shape({
  cover: booleanSchema,
  coverCollection: booleanSchema,
  bannerType: yup.string().oneOf(Object.values(BannerMediaTypeEnum)).optional(),
});

export const queryItemsParams = queryPaginationWithParams.concat(
  yup.object().shape({
    groupCode: yup.string().optional(),
    groupIds: catalogIdQueryArraySchema,
    itemIds: catalogIdQueryArraySchema,
    collectionIds: catalogIdQueryArraySchema,
    compositionIds: catalogIdQueryArraySchema,
    colorIds: catalogIdQueryArraySchema,
    from: yup.number().optional(),
    to: yup.number().optional(),
    new: booleanSchema,
    bestseller: booleanSchema,
    inStock: booleanSchema,
    outOfStock: booleanSchema,
    withoutTryOn: booleanSchema,
    sort: yup.string().oneOf(Object.values(ItemSortEnum)).optional(),
    excludeIds: catalogIdQueryArraySchema,
  }),
);

const itemBulkSelectionShape = {
  all: booleanSchema,
  ids: yup.array(yup.number().integer().required()).optional(),
  withDeleted: booleanSchema,
  search: yup.string().optional(),
  outOfStock: booleanSchema,
  withoutTryOn: booleanSchema,
};

/** Режим `all: true` (фильтры списка) или непустой `ids` — взаимоисключающие */
export const bodyItemBulkSelectionSchema = yup.object(itemBulkSelectionShape).test(
  'bulk-selection-mode',
  'Either all: true without ids or non-empty ids without all: true',
  (value) => {
    if (!value) {
      return false;
    }
    if (value.all === true) {
      return !value.ids?.length;
    }
    return Array.isArray(value.ids) && value.ids.length > 0;
  },
);

export const bodyItemBulkOutStockSchema = bodyItemBulkSelectionSchema.concat(
  yup.object({ outStock: yup.mixed().required() }),
);

export const bodyItemBulkOutStockClearSchema = bodyItemBulkSelectionSchema;

export const bodyItemBulkPriceAdjustSchema = bodyItemBulkSelectionSchema.concat(
  yup.object({
    percentage: yup.number().required(),
    multiple: yup.number().integer().min(1).required(),
  }),
);

export const queryTranslateNameParams = yup.object().shape({
  translateName: yup.string().required(),
});

export const isFullParams = yup.object().shape({
  isFull: booleanSchema,
});

export const queryCodeParams = yup.object().shape({
  code: yup.string().required(),
});

export const queryTopSalesHitsParams = yup.object().shape({
  limit: yup
    .number()
    .transform((value) => +value)
    .min(1)
    .max(4)
    .default(4)
    .optional(),
});

export const queryMessageReportParams = queryPaginationSchema.concat(
  userOptionalParamsSchema.concat(yup.object().shape({
    phone: yup.string().optional(),
    onlyUnsent: booleanSchema,
    types: yup.array(yup.string().oneOf(Object.values(MessageTypeEnum)).defined()),
  })),
);

export const queryLanguageParams = yup.object().shape({
  lang: yup.string().oneOf(Object.values(UserLangEnum)),
});
