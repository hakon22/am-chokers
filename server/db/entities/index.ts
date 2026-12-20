import { UserEntity } from '@server/db/entities/user.entity';
import { ItemEntity } from '@server/db/entities/item.entity';
import { ItemGroupEntity } from '@server/db/entities/item.group.entity';
import { ItemCollectionEntity } from '@server/db/entities/item.collection.entity';
import { OrderEntity } from '@server/db/entities/order.entity';
import { OrderPositionEntity } from '@server/db/entities/order.position.entity';
import { ImageEntity } from '@server/db/entities/image.entity';
import { CartEntity } from '@server/db/entities/cart.entity';
import { CommentEntity } from '@server/db/entities/comment.entity';
import { GradeEntity } from '@server/db/entities/grade.entity';
import { RatingEntity } from '@server/db/entities/rating.entity';
import { ItemGradeEntity } from '@server/db/entities/item.grade.entity';
import { MessageEntity } from '@server/db/entities/message.entity';
import { PromotionalEntity } from '@server/db/entities/promotional.entity';
import { KitEntity } from '@server/db/entities/kit.entity';
import { KitTargetEntity } from '@server/db/entities/kit.target.entity';
import { CompositionEntity } from '@server/db/entities/composition.entity';
import { AcquiringCredentialsEntity } from '@server/db/entities/acquiring.credentials.entity';
import { AcquiringTransactionEntity } from '@server/db/entities/acquiring.transaction.entity';
import { DeliveryCredentialsEntity } from '@server/db/entities/delivery.credentials.entity';
import { DeliveryEntity } from '@server/db/entities/delivery.entity';
import { ColorEntity } from '@server/db/entities/color.entity';
import { ItemTranslateEntity } from '@server/db/entities/item.translate.entity';
import { ColorTranslateEntity } from '@server/db/entities/color.translate.entity';
import { ItemGroupTranslateEntity } from '@server/db/entities/item.group.translate.entity';
import { CompositionTranslateEntity } from '@server/db/entities/composition.translate.entity';
import { ItemCollectionTranslateEntity } from '@server/db/entities/item.collection.translate.entity';
import { DeliveryCredentialsTranslateEntity } from '@server/db/entities/delivery.credentials.translate.entity';
import { UserRefreshTokenEntity } from '@server/db/entities/user.refresh.token.entity';
import { DeferredPublicationEntity } from '@server/db/entities/deferred.publication.entity';
import { YandexDirectCampaignEntity } from '@server/db/entities/yandex.direct.campaign.entity';
import { YandexDirectStatisticsEntity } from '@server/db/entities/yandex.direct.statistics.entity';
import { BannerEntity } from '@server/db/entities/banner.entity';
import { SiteSettingsEntity } from '@server/db/entities/site.settings.entity';
import { ItemHistoryEntity } from '@server/db/entities/item.history.entity';
import { AiAgentEntity } from '@server/db/entities/ai/ai-agent.entity';
import { AiPromptTemplateEntity } from '@server/db/entities/ai/ai-prompt-template.entity';
import { AiItemGroupTryOnEntity } from '@server/db/entities/ai/ai-item-group-try-on.entity';
import { AiTryOnLogEntity } from '@server/db/entities/ai/ai-try-on-log.entity';

export const entities = [
  UserEntity,
  ItemEntity,
  ItemGroupEntity,
  OrderEntity,
  OrderPositionEntity,
  ImageEntity,
  ItemCollectionEntity,
  CartEntity,
  GradeEntity,
  CommentEntity,
  RatingEntity,
  ItemGradeEntity,
  MessageEntity,
  PromotionalEntity,
  KitEntity,
  KitTargetEntity,
  CompositionEntity,
  AcquiringCredentialsEntity,
  AcquiringTransactionEntity,
  DeliveryCredentialsEntity,
  DeliveryEntity,
  ColorEntity,
  ItemTranslateEntity,
  ColorTranslateEntity,
  ItemGroupTranslateEntity,
  CompositionTranslateEntity,
  ItemCollectionTranslateEntity,
  DeliveryCredentialsTranslateEntity,
  UserRefreshTokenEntity,
  DeferredPublicationEntity,
  YandexDirectCampaignEntity,
  YandexDirectStatisticsEntity,
  BannerEntity,
  SiteSettingsEntity,
  ItemHistoryEntity,
  AiAgentEntity,
  AiPromptTemplateEntity,
  AiItemGroupTryOnEntity,
  AiTryOnLogEntity,
];
