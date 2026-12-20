import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TreeSelect } from 'antd';
import axios from 'axios';
import { isEmpty, isNil } from 'lodash';

import { useUserLang } from '@/hooks/useUserLang';
import { routes } from '@/routes';
import { axiosErrorHandler } from '@/utilities/axiosErrorHandler';
import styles from '@/components/admin/GroupAndItemTreeSelect.module.scss';
import type { KitTreeNodeInterface } from '@/types/kit/Kit';

type TreeNode = KitTreeNodeInterface & { key: string; children?: TreeNode[]; };
type TreeValue = { value: string; label: string; halfChecked?: boolean; };

/** Исходник вдвое больше миниатюры, чтобы оптимизатор отдавал чёткое изображение */
const treeThumbnailSourceWidth = 56;
const treeThumbnailSourceHeight = 72;

/** Ссылка на группу или товар */
export type GroupOrItemReference = {
  itemId: number | null;
  groupId: number | null;
};

interface LoadNodesOptionsInterface {
  groupId?: number;
  search?: string;
  itemIds?: number[];
}

interface GroupAndItemTreeSelectPropsInterface {
  id?: string;
  value?: GroupOrItemReference[];
  onChange?: (references: GroupOrItemReference[]) => void;
  /** Подписи выбранных значений, пока их нет в дереве */
  labels?: Record<string, string>;
  /** Группа выбранного товара, пока узел не загружен */
  itemGroupIdByItemId?: Record<number, number>;
}

/**
 * Загружает узлы каталога
 * @param lang - язык названий
 * @param signal - сигнал отмены при закрытии дерева
 * @param options - группа, поиск или список выбранных товаров
 * @returns загруженные узлы
 */
const loadNodes = async (
  lang: ReturnType<typeof useUserLang>,
  signal: AbortSignal | undefined,
  options: LoadNodesOptionsInterface,
): Promise<TreeNode[]> => {
  const { data } = await axios.get<{ code: number; nodes: KitTreeNodeInterface[]; }>(routes.kit.findTree, {
    params: { ...options, lang },
    signal,
  });
  return (data.nodes ?? []).map((node) => ({ ...node, key: node.value }));
};

/**
 * Превращает ссылку формы в ключ дерева
 * @param target - сохранённая группа или товар
 * @returns ключ узла
 */
const targetKey = ({ itemId, groupId }: GroupOrItemReference): string => (
  isNil(itemId) ? `group:${groupId}` : `item:${itemId}`
);

/**
 * Совместный выбор групп и товаров
 * @param props - текущие ссылки и уведомление формы
 * @returns дерево выбора с поиском
 */
const GroupAndItemTreeSelectField = ({
  id, value, onChange, labels, itemGroupIdByItemId, lang,
}: GroupAndItemTreeSelectPropsInterface & { lang: ReturnType<typeof useUserLang>; }) => {
  const { t: translateToast } = useTranslation('translation', { keyPrefix: 'toast' });
  const [search, setSearch] = useState('');
  const [treeResult, setTreeResult] = useState<{ nodes: TreeNode[]; search: string; }>({ nodes: [], search: '' });
  const [knownNodes, setKnownNodes] = useState<Record<string, TreeNode>>({});
  const [groupChildren, setGroupChildren] = useState<Record<number, TreeNode[]>>({});
  const requestController = useRef<AbortController | null>(null);
  const requestedItemKeys = useRef(new Set<string>());
  const groupChildrenRequests = useRef(new Map<number, Promise<TreeNode[]>>());
  const groupSelectionVersions = useRef(new Map<number, symbol>());
  const latestTargets = useRef<GroupOrItemReference[]>(value ?? []);

  useEffect(() => {
    latestTargets.current = value ?? [];
  }, [value]);

  /**
   * Индексирует узлы для подписей и определения групп товаров
   * @param nodes - загруженные узлы
   */
  const rememberNodes = (nodes: TreeNode[]) => {
    setKnownNodes((current) => ({ ...current, ...Object.fromEntries(nodes.map((node) => [node.key, node])) }));
  };

  /**
   * Загружает все товары группы и переиспользует запрос, в том числе для пустой группы
   * @param groupId - номер группы
   * @returns товары группы
   */
  const fetchGroupChildren = (groupId: number): Promise<TreeNode[]> => {
    const requests = groupChildrenRequests.current;
    const cachedRequest = requests.get(groupId);
    if (cachedRequest) {
      return cachedRequest;
    }

    const request = loadNodes(lang, requestController.current?.signal, { groupId })
      .then((children) => {
        if (groupChildrenRequests.current === requests) {
          rememberNodes(children);
          setGroupChildren((current) => ({ ...current, [groupId]: children }));
        }
        return children;
      })
      .catch((error) => {
        requests.delete(groupId);
        if (!axios.isCancel(error)) {
          axiosErrorHandler(error, translateToast);
        }
        throw error;
      });

    requests.set(groupId, request);
    return request;
  };

  /**
   * Загружает товары при раскрытии группы
   * @param node - раскрытый узел дерева
   */
  const loadGroupItems = async ({ groupId, isLeaf }: { groupId?: number | null; isLeaf?: boolean; }) => {
    if (!isLeaf && !isNil(groupId)) {
      await fetchGroupChildren(groupId);
    }
  };

  /**
   * Определяет группу товара по узлу дерева или данным формы
   * @param itemId - номер товара
   * @returns номер группы, если он известен
   */
  const getItemGroup = (itemId: number): number | undefined => (
    knownNodes[`item:${itemId}`]?.groupId ?? itemGroupIdByItemId?.[itemId]
  );

  /**
   * Возвращает подпись выбранной ссылки
   * @param key - ключ узла дерева
   * @returns название или ключ, пока название загружается
   */
  const nodeTitle = (key: string): string => knownNodes[key]?.title ?? labels?.[key] ?? key;

  /**
   * Передаёт форме новый выбор и обновляет ссылки для незавершённых запросов
   * @param targets - выбранные группы и товары
   */
  const changeTargets = (targets: GroupOrItemReference[]) => {
    if (onChange) {
      latestTargets.current = targets;
      onChange(targets);
    }
  };

  /**
   * Переключает только явную ссылку на группу, не трогая отдельно выбранные товары
   * @param groupId - номер группы
   * @param checked - выбрана ли группа целиком
   */
  const changeGroupSelection = (groupId: number, checked: boolean) => {
    groupSelectionVersions.current.set(groupId, Symbol());
    const targets = new Map(latestTargets.current.map((target) => [targetKey(target), target]));
    const groupKey = `group:${groupId}`;

    if (checked) {
      if (!targets.has(groupKey)) {
        targets.set(groupKey, { itemId: null, groupId });
      }
    } else {
      targets.delete(groupKey);
    }

    changeTargets([...targets.values()]);
  };

  /**
   * Переключает один товар. При снятии галочки внутри выбранной группы сохраняет остальные товары группы
   * @param itemId - номер товара
   * @param checked - выбран ли товар
   */
  const changeItemSelection = async (itemId: number, checked: boolean) => {
    if (checked) {
      changeTargets([...latestTargets.current, { itemId, groupId: null }]);
      return;
    }

    const groupId = getItemGroup(itemId);
    const versions = groupSelectionVersions.current;
    const version = isNil(groupId) ? undefined : versions.get(groupId);
    const groupSelected = !isNil(groupId) && latestTargets.current.some((target) => target.groupId === groupId);

    try {
      const children = groupSelected ? groupChildren[groupId] ?? await fetchGroupChildren(groupId) : [];
      if (groupSelectionVersions.current !== versions || (!isNil(groupId) && versions.get(groupId) !== version)) {
        return;
      }

      const targets = new Map(latestTargets.current
        .filter((target) => target.itemId !== itemId)
        .map((target) => [targetKey(target), target]));
      if (groupSelected && targets.delete(`group:${groupId}`)) {
        for (const { itemId: childId } of children) {
          if (!isNil(childId) && childId !== itemId) {
            targets.set(`item:${childId}`, { itemId: childId, groupId: null });
          }
        }
      }
      changeTargets([...targets.values()]);
    } catch {
      // Ошибка загрузки уже показана. Текущий выбор сохраняется.
    }
  };

  /**
   * Направляет событие TreeSelect к выбранному узлу
   * @param key - ключ узла
   * @param checked - состояние чекбокса после клика
   */
  const changeSelection = (key: string | TreeValue[], checked: boolean) => {
    if (typeof key === 'string') {
      const [kind, identifier] = key.split(':');
      if (kind === 'group') {
        void changeGroupSelection(Number(identifier), checked);
      } else if (kind === 'item') {
        void changeItemSelection(Number(identifier), checked);
      }
    }
  };

  const selectedTargets = value ?? [];
  const selectedKeys = new Set(selectedTargets.map(targetKey));
  const groupsWithSelectedItems = new Set(selectedTargets.flatMap(({ itemId }) => (
    isNil(itemId) ? [] : [getItemGroup(itemId)]
  )));
  const treeValue: TreeValue[] = [...selectedKeys].map((key) => ({ value: key, label: nodeTitle(key) }));
  const treeData = treeResult.nodes.map((node) => {
    const { key, groupId, itemId } = node;
    if (isNil(groupId)) {
      return node;
    }

    const groupSelected = selectedKeys.has(`group:${groupId}`);
    if (!isNil(itemId)) {
      if (groupSelected && !selectedKeys.has(key)) {
        treeValue.push({ value: key, label: node.title });
      }
      return node;
    }

    if (!groupSelected && groupsWithSelectedItems.has(groupId)) {
      treeValue.push({ value: key, label: node.title, halfChecked: true });
    }

    const children = treeResult.search ? undefined : groupChildren[groupId];
    if (isNil(children)) {
      return node;
    }

    if (groupSelected) {
      for (const child of children) {
        if (!selectedKeys.has(child.key)) {
          treeValue.push({ value: child.key, label: child.title });
        }
      }
    }

    return { ...node, children, isLeaf: isEmpty(children) };
  });

  useEffect(() => {
    const controller = new AbortController();
    requestController.current = controller;

    return () => {
      controller.abort();
      requestedItemKeys.current.clear();
      groupChildrenRequests.current = new Map();
      groupSelectionVersions.current = new Map();
    };
  }, []);

  useEffect(() => {
    let current = true;
    const query = search.trim();
    loadNodes(lang, requestController.current?.signal, { search: query || undefined })
      .then((nodes) => {
        if (current) {
          rememberNodes(nodes);
          setTreeResult({ nodes, search: query });
        }
      })
      .catch((error) => {
        if (current && !axios.isCancel(error)) {
          axiosErrorHandler(error, translateToast);
        }
      });

    return () => {
      current = false;
    };
  }, [lang, search]);

  useEffect(() => {
    const requestedKeys = requestedItemKeys.current;
    const missingItemIds = selectedTargets.flatMap(({ itemId }) => {
      const key = `item:${itemId}`;
      if (isNil(itemId) || requestedKeys.has(key) || knownNodes[key] || (labels?.[key] && !isNil(getItemGroup(itemId)))) {
        return [];
      }

      requestedKeys.add(key);
      return [itemId];
    });

    if (!isEmpty(missingItemIds)) {
      const signal = requestController.current?.signal;
      loadNodes(lang, signal, { itemIds: missingItemIds })
        .then((nodes) => {
          if (!signal?.aborted) {
            rememberNodes(nodes);
          }
        })
        .catch((error) => {
          if (!axios.isCancel(error)) {
            missingItemIds.forEach((itemId) => requestedKeys.delete(`item:${itemId}`));
            axiosErrorHandler(error, translateToast);
          }
        });
    }
  }, [lang, value, knownNodes, labels, itemGroupIdByItemId]);

  return (
    <TreeSelect<string | TreeValue[], TreeNode>
      id={id}
      className={styles.select}
      allowClear
      treeCheckable
      treeCheckStrictly
      showCheckedStrategy={TreeSelect.SHOW_ALL}
      virtual
      labelInValue
      treeData={treeData}
      listItemHeight={48}
      classNames={{ popup: { root: styles.dropdown } }}
      loadData={loadGroupItems}
      value={treeValue}
      treeTitleRender={({ title, imageSrc }) => (
        <span className={styles.treeTitle}>
          {imageSrc ? (
            <Image
              src={imageSrc}
              alt={title}
              width={treeThumbnailSourceWidth}
              height={treeThumbnailSourceHeight}
              quality={100}
              className={styles.treeImage}
            />
          ) : <span className={styles.treeImagePlaceholder} />}
          <span>{title}</span>
        </span>
      )}
      tagRender={(tag) => {
        const key = String(tag.value);
        if (!selectedKeys.has(key)) {
          return <span />;
        }

        return (
          <span className="ant-select-selection-item">
            <span className="ant-select-selection-item-content">{nodeTitle(key)}</span>
            {tag.closable ? (
              <span
                className="ant-select-selection-item-remove"
                onMouseDown={(event) => event.preventDefault()}
                onClick={tag.onClose}
              >
                ×
              </span>
            ) : null}
          </span>
        );
      }}
      showSearch={{
        filterTreeNode: (input, node) => String(node.title ?? '').toLowerCase().includes(input.toLowerCase()),
        onSearch: setSearch,
      }}
      onSelect={(key) => changeSelection(key, true)}
      onDeselect={(key) => changeSelection(key, false)}
      onChange={(_nextValue, _labels, { triggerValue }) => {
        setSearch('');
        if (isNil(triggerValue)) {
          groupSelectionVersions.current = new Map();
          changeTargets([]);
        }
      }}
    />
  );
};

/**
 * Изолирует загруженные подписи и товары для текущего языка
 * @param props - настройки поля выбора
 * @returns дерево на текущем языке
 */
const GroupAndItemTreeSelect = (props: GroupAndItemTreeSelectPropsInterface) => {
  const lang = useUserLang();
  return <GroupAndItemTreeSelectField key={lang} lang={lang} {...props} />;
};

export default GroupAndItemTreeSelect;
