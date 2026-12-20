import { useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useRouter } from 'next/router';
import { useSearchParams } from 'next/navigation';
import { QuestionCircleOutlined } from '@ant-design/icons';
import { Button, Checkbox, Form, Input, InputNumber, Modal, Popconfirm, Radio, Table, Tag, Tooltip, type TableProps } from 'antd';
import axios from 'axios';
import { isEmpty, isNil } from 'lodash';

import { Helmet } from '@/components/Helmet';
import { BackButton } from '@/components/BackButton';
import { AdminListPrimaryActionButton } from '@/components/admin/AdminListPrimaryActionButton';
import GroupAndItemTreeSelect from '@/components/admin/GroupAndItemTreeSelect';
import { NotFoundContent } from '@/components/NotFoundContent';
import { MobileContext, SubmitContext } from '@/components/Context';
import { useAppSelector } from '@/hooks/reduxHooks';
import { routes } from '@/routes';
import { axiosErrorHandler } from '@/utilities/axiosErrorHandler';
import { toast } from '@/utilities/toast';
import { booleanSchema } from '@server/utilities/convertation.params';
import { newKitValidation } from '@/validations/validations';
import styles from '@/pages/admin/kits/kitsForm.module.scss';
import type { KitFormInterface, KitInterface } from '@/types/kit/Kit';

/** Режим распределения скидки комплекта за собранный набор */
type KitDiscountAllocationMode = 'perTarget' | 'singlePerSet' | 'allMatching';

interface KitFormValuesInterface extends KitFormInterface {
  kitDiscountAllocationMode: KitDiscountAllocationMode;
}

interface KitTableInterface {
  key: string;
  name: string;
  discountPercent: number;
  active: boolean;
  deleted?: string | null;
}

/**
 * Оставляет у ссылок только поля схемы
 * @param value - значение поля формы или ответ API
 * @returns ссылки itemId и groupId
 */
const formTargets = (value: unknown): KitFormInterface['discountTargets'] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((entry) => {
    if (isNil(entry) || typeof entry !== 'object') {
      return [];
    }

    const { itemId, groupId } = entry as { itemId?: number | null; groupId?: number | null; };
    return [{ itemId: itemId ?? null, groupId: groupId ?? null }];
  });
};

/**
 * Собирает подписи уже выбранных групп и товаров
 * @param targets - состав комплекта из списка
 * @returns заголовок по ключу group: или item:
 */
const targetLabels = (targets: KitInterface['includeTargets']): Record<string, string> => {
  const labels: Record<string, string> = {};

  targets.forEach((target) => {
    const { itemId, groupId, name, groupName, price, discountPrice } = target;
    const key = itemId ? `item:${itemId}` : `group:${groupId}`;
    const showcasePrice = !isNil(price) && !isNil(discountPrice) ? `${price - discountPrice} ₽` : null;
    const titleParts = itemId ? [name, groupName, showcasePrice] : [groupName ?? name];
    const title = titleParts.filter((part): part is string => !isNil(part) && !isEmpty(part)).join(' · ');

    if (!isEmpty(title)) {
      labels[key] = title;
    }
  });

  return labels;
};

/**
 * Сопоставляет выбранные товары с их группами из ответа списка
 * @param targets - состав комплекта из списка
 * @returns id группы по id товара
 */
const targetItemGroupIds = (targets: KitInterface['includeTargets']): Record<number, number> => Object.fromEntries(
  targets.flatMap((target) => {
    const { itemId, itemGroupId } = target;

    if (isNil(itemId) || isNil(itemGroupId)) {
      return [];
    }

    return [[itemId, itemGroupId]];
  }),
);

/**
 * Переводит два флага комплекта в режим формы
 * @param kit - сохранённый комплект или поля формы
 * @returns режим распределения скидки
 */
const resolveKitDiscountAllocationMode = (
  kit: Pick<KitInterface, 'oneSetCoversGroup' | 'oneDiscountedUnitPerSet'>,
): KitDiscountAllocationMode => {
  if (kit.oneSetCoversGroup) {
    return 'allMatching';
  }

  if (kit.oneDiscountedUnitPerSet) {
    return 'singlePerSet';
  }

  return 'perTarget';
};

/**
 * Переводит режим формы в флаги комплекта
 * @param mode - выбранный режим распределения скидки
 * @returns флаги oneSetCoversGroup и oneDiscountedUnitPerSet
 */
const kitDiscountAllocationFlags = (
  mode: KitDiscountAllocationMode,
): Pick<KitFormInterface, 'oneSetCoversGroup' | 'oneDiscountedUnitPerSet'> => {
  if (mode === 'allMatching') {
    return { oneSetCoversGroup: true, oneDiscountedUnitPerSet: false };
  }

  if (mode === 'singlePerSet') {
    return { oneSetCoversGroup: false, oneDiscountedUnitPerSet: true };
  }

  return { oneSetCoversGroup: false, oneDiscountedUnitPerSet: false };
};

/**
 * Админка комплектов
 * @returns страница списка и формы
 */
const KitsPage = () => {
  const { t } = useTranslation('translation', { keyPrefix: 'pages.kits' });
  const { t: tToast } = useTranslation('translation', { keyPrefix: 'toast' });
  const router = useRouter();
  const urlParams = useSearchParams();
  const withDeletedParams = urlParams.get('withDeleted');
  const { isAdmin } = useAppSelector((state) => state.user);
  const { axiosAuth } = useAppSelector((state) => state.app);
  const { isMobile } = useContext(MobileContext);
  const { setIsSubmit } = useContext(SubmitContext);
  const [form] = Form.useForm();
  const [kits, setKits] = useState<KitInterface[]>([]);
  const [data, setData] = useState<KitTableInterface[]>([]);
  const [withDeleted, setWithDeleted] = useState<boolean | undefined>(booleanSchema.validateSync(withDeletedParams));
  const [editing, setEditing] = useState<KitInterface | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  /**
   * Преобразует комплект API в строку таблицы реестра
   * @param kit - комплект с сервера
   * @returns строка для Table
   */
  const parseKitRow = (kit: KitInterface): KitTableInterface => ({
    key: kit.id.toString(),
    name: kit.name,
    discountPercent: kit.discountPercent,
    active: kit.active,
    deleted: kit.deleted ?? null,
  });

  /**
   * Загружает список комплектов
   * @param includeDeleted - показывать удалённые
   */
  const loadKits = async (includeDeleted = withDeleted ?? false) => {
    setIsSubmit(true);
    try {
      const { data: response } = await axios.get<{ code: number; kits: KitInterface[]; }>(routes.kit.findMany, {
        params: { withDeleted: includeDeleted },
      });
      if (response.code === 1) {
        const sortedKits = [...response.kits].sort((left, right) => right.id - left.id);
        setKits(sortedKits);
        setData(sortedKits.map(parseKitRow));
      }
    } catch (error) {
      axiosErrorHandler(error, tToast);
    }
    setIsSubmit(false);
  };

  /**
   * Переключает показ удалённых комплектов в реестре
   */
  const withDeletedHandler = () => {
    setWithDeleted(!withDeleted);
  };

  useEffect(() => {
    if ((withDeleted !== undefined || !data.length) && axiosAuth && isAdmin) {
      router.push(`?withDeleted=${withDeleted}`, undefined, { shallow: true });
      loadKits(withDeleted ?? false);
    }
  }, [withDeleted, axiosAuth, isAdmin]);

  /**
   * Открывает пустую форму
   */
  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({
      active: true,
      kitDiscountAllocationMode: 'perTarget',
      discountPercent: 10,
      discountTargets: [],
      includeTargets: [],
    });
    setIsOpen(true);
  };

  /**
   * Открывает комплект в форме
   * @param kit - сохранённый комплект
   */
  const openEdit = (kit: KitInterface) => {
    const discountTargets = formTargets(kit.discountTargets);
    const includeTargets = formTargets(kit.includeTargets);
    setEditing(kit);
    form.setFieldsValue({
      name: kit.name,
      discountPercent: kit.discountPercent,
      kitDiscountAllocationMode: resolveKitDiscountAllocationMode(kit),
      active: kit.active,
      discountTargets,
      includeTargets,
    });
    setIsOpen(true);
  };

  /**
   * Сохраняет комплект
   * @param values - поля формы, включая режим распределения скидки
   */
  const saveKit = async (values: KitFormValuesInterface) => {
    const { kitDiscountAllocationMode, name, discountPercent, active, discountTargets, includeTargets } = values;
    const payload: KitFormInterface = {
      name,
      discountPercent,
      active,
      discountTargets,
      includeTargets,
      ...kitDiscountAllocationFlags(kitDiscountAllocationMode),
    };

    try {
      setIsSubmit(true);
      const response = editing
        ? await axios.put<{ code: number; }>(routes.kit.updateOne(editing.id), payload)
        : await axios.post<{ code: number; }>(routes.kit.createOne, payload);

      if (response.data.code === 2) {
        toast(t('nameTaken'), 'error');
        setIsSubmit(false);
        return;
      }

      setIsOpen(false);
      await loadKits();
      toast(t('saved'), 'success');
    } catch (error) {
      axiosErrorHandler(error, tToast, setIsSubmit);
    }
  };

  /**
   * Удаляет или восстанавливает комплект
   * @param kit - строка таблицы
   */
  const toggleDeleted = async (kit: KitInterface) => {
    try {
      if (kit.deleted) {
        await axios.patch(routes.kit.restoreOne(kit.id));
      } else {
        await axios.delete(routes.kit.deleteOne(kit.id));
      }
      await loadKits();
    } catch (error) {
      axiosErrorHandler(error, tToast);
    }
  };

  const columns: TableProps<KitTableInterface>['columns'] = [
    {
      title: t('columns.name'),
      dataIndex: 'name',
      width: '40%',
      render: (_: unknown, record: KitTableInterface) => (
        <div className="d-flex align-items-center gap-3">
          <span>{record.name}</span>
          {record.deleted ? <Tag color="volcano" variant="outlined">{t('deleted')}</Tag> : null}
        </div>
      ),
    },
    {
      title: t('columns.percent'),
      dataIndex: 'discountPercent',
      width: '15%',
    },
    {
      title: t('columns.active'),
      dataIndex: 'active',
      width: '10%',
      render: (active: boolean) => (
        <Checkbox className="d-flex justify-content-center" checked={active} />
      ),
    },
    {
      title: t('columns.operation'),
      dataIndex: 'operation',
      render: (_: unknown, record: KitTableInterface) => (
        <div className="d-flex gap-2">
          {!record.deleted ? (
            <>
              <Button
                color="default"
                variant="text"
                disabled={isOpen}
                onClick={() => {
                  const kit = kits.find((entry) => entry.id.toString() === record.key);

                  if (kit) {
                    openEdit(kit);
                  }
                }}
              >
                {t('edit')}
              </Button>
              <Popconfirm
                rootClassName="ant-input-group-addon"
                title={t('deleteConfirm')}
                okText={t('okText')}
                cancelText={t('cancel')}
                onConfirm={() => {
                  const kit = kits.find((entry) => entry.id.toString() === record.key);

                  if (kit) {
                    toggleDeleted(kit);
                  }
                }}
              >
                <Button color="default" variant="text">
                  {t('delete')}
                </Button>
              </Popconfirm>
            </>
          ) : (
            <Popconfirm
              rootClassName="ant-input-group-addon"
              title={t('restoreConfirm')}
              okText={t('okText')}
              cancelText={t('cancel')}
              onConfirm={() => {
                const kit = kits.find((entry) => entry.id.toString() === record.key);

                if (kit) {
                  toggleDeleted(kit);
                }
              }}
            >
              <Button color="default" variant="text" disabled={isOpen}>
                {t('restore')}
              </Button>
            </Popconfirm>
          )}
        </div>
      ),
    },
  ];

  if (!isAdmin) {
    return null;
  }

  return (
    <div className="d-flex flex-column mb-5 justify-content-center" style={isMobile ? { marginTop: '50px' } : {}}>
      <Helmet title={t('title')} description={t('description')} />
      <h1 className="font-good-vibes-pro text-center mb-5" style={{ marginTop: '12%' }}>{t('title')}</h1>
      <div className="d-flex flex-column justify-content-center">
        <div className="mb-3">
          <BackButton style={{}} />
        </div>
        <div className="d-flex align-items-center gap-3 mb-3">
          <AdminListPrimaryActionButton onClick={openCreate} disabled={isOpen}>
            {t('add')}
          </AdminListPrimaryActionButton>
          <Checkbox checked={withDeleted} onChange={withDeletedHandler}>{t('withDeleted')}</Checkbox>
        </div>
      </div>
      <Form form={form} component={false} className="d-flex flex-column gap-3" style={{ width: '60%' }}>
        <Table<KitTableInterface>
          bordered
          rowKey="key"
          dataSource={data}
          pagination={false}
          locale={{
            emptyText: <NotFoundContent />,
          }}
          columns={columns}
        />
      </Form>
      <Modal
        centered
        open={isOpen}
        zIndex={10000}
        title={editing ? t('modal.editTitle') : t('modal.createTitle')}
        onCancel={() => setIsOpen(false)}
        onOk={() => form.submit()}
        okText={t('save')}
        cancelText={t('cancel')}
      >
        <Form form={form} layout="vertical" onFinish={saveKit} className={styles.form}>
          <Form.Item name="name" label={t('name')} rules={[newKitValidation]}><Input /></Form.Item>
          <Form.Item name="discountPercent" label={t('percent')} rules={[newKitValidation]}><InputNumber min={1} max={99} precision={0} step={1} className={styles.percent} /></Form.Item>
          <div className={styles.checkboxes}>
            <Form.Item name="active" valuePropName="checked" rules={[newKitValidation]}><Checkbox>{t('active')}</Checkbox></Form.Item>
          </div>
          <Form.Item
            name="kitDiscountAllocationMode"
            label={(
              <span className={styles.checkboxLabel}>
                {t('discountAllocationMode')}
                <Tooltip title={t('discountAllocationModeHint')} styles={{ container: { maxWidth: 360 } }}>
                  <QuestionCircleOutlined
                    className={styles.hintIcon}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => event.stopPropagation()}
                  />
                </Tooltip>
              </span>
            )}
          >
            <Radio.Group className={styles.allocationMode}>
              <Radio value="perTarget">{t('discountAllocationPerTarget')}</Radio>
              <Radio value="singlePerSet">{t('discountAllocationSinglePerSet')}</Radio>
              <Radio value="allMatching">{t('discountAllocationAllMatching')}</Radio>
            </Radio.Group>
          </Form.Item>
          {(['discountTargets', 'includeTargets'] as const).map((fieldName) => (
            <Form.Item key={fieldName} name={fieldName} label={t(fieldName)} rules={[newKitValidation]}>
              <GroupAndItemTreeSelect
                labels={editing ? targetLabels(editing[fieldName]) : undefined}
                itemGroupIdByItemId={editing ? targetItemGroupIds(editing[fieldName]) : undefined}
              />
            </Form.Item>
          ))}
        </Form>
      </Modal>
    </div>
  );
};

export default KitsPage;
