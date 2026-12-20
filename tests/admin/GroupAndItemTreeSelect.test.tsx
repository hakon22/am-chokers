// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';

import GroupAndItemTreeSelect, { type GroupOrItemReference } from '@/components/admin/GroupAndItemTreeSelect';
import type { KitTreeNodeInterface } from '@/types/kit/Kit';

vi.mock('@/hooks/useUserLang', () => ({ useUserLang: () => 'ru' }));
vi.mock('@/utilities/axiosErrorHandler', () => ({ axiosErrorHandler: vi.fn() }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('antd', async () => ({ TreeSelect: (await import('antd/lib/tree-select')).default }));

const earrings = { itemId: null, groupId: 1 };
const brooches = { itemId: null, groupId: 2 };
const firstEarring = { itemId: 11, groupId: null };
const secondEarring = { itemId: 12, groupId: null };

const nodes: KitTreeNodeInterface[] = [
  { ...earrings, value: 'group:1', title: 'Серьги', isLeaf: false, price: null, imageSrc: null },
  { ...brooches, value: 'group:2', title: 'Броши', isLeaf: false, price: null, imageSrc: null },
  { ...firstEarring, groupId: 1, value: 'item:11', title: 'Зелёный лес', isLeaf: true, price: 1800, imageSrc: null },
  { ...secondEarring, groupId: 1, value: 'item:12', title: 'Тихое утро', isLeaf: true, price: 1800, imageSrc: null },
];

/**
 * Открывает управляемое дерево с ответами каталога
 * @param initialTargets - исходные ссылки формы
 * @returns пользователь и история изменений формы
 */
const openTree = async (initialTargets: GroupOrItemReference[] = []) => {
  const loadNodes = vi.spyOn(axios, 'get').mockImplementation(async (_url, config) => {
    const { groupId, search, itemIds } = config?.params ?? {};
    const result = nodes.filter((node) => {
      if (search) {
        return node.title.includes(search);
      }
      if (itemIds) {
        return itemIds.includes(node.itemId);
      }
      return groupId ? node.isLeaf && node.groupId === groupId : !node.isLeaf;
    });

    return { data: { code: 1, nodes: result } };
  });
  const change = vi.fn();
  const Wrapper = () => {
    const [value, setValue] = useState(initialTargets);
    return (
      <GroupAndItemTreeSelect
        value={value}
        itemGroupIdByItemId={{ 11: 1, 12: 1 }}
        onChange={(targets) => {
          change(targets);
          setValue(targets);
        }}
      />
    );
  };
  render(<Wrapper />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('combobox'));
  await screen.findByText('Серьги', { selector: '.ant-select-tree-title span' });
  return { user, change, loadNodes };
};

/**
 * Находит чекбокс узла по его подписи в раскрытом списке
 * @param title - подпись узла
 * @returns чекбокс
 */
const treeCheckbox = (title: string) => {
  const label = screen.getByText(title, { selector: '.ant-select-tree-title span' });
  const checkbox = label.closest('.ant-select-tree-treenode')?.querySelector('.ant-select-tree-checkbox');
  if (!checkbox) {
    throw new Error(`У узла «${title}» отсутствует чекбокс`);
  }
  return checkbox;
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('GroupAndItemTreeSelect', () => {
  it('выбирает частично отмеченную группу целиком и снимает её следующим кликом', async () => {
    const { user, change, loadNodes } = await openTree([firstEarring, brooches]);
    expect(treeCheckbox('Серьги')).toHaveClass('ant-select-tree-checkbox-indeterminate');

    await user.click(treeCheckbox('Серьги'));
    expect(change).toHaveBeenLastCalledWith([firstEarring, brooches, earrings]);
    expect(treeCheckbox('Серьги')).toHaveClass('ant-select-tree-checkbox-checked');
    expect(loadNodes.mock.calls.some(([, config]) => config?.params?.groupId === 1)).toBe(false);

    const switcher = treeCheckbox('Серьги').parentElement?.querySelector('.ant-select-tree-switcher');
    expect(switcher).not.toBeNull();
    if (switcher) {
      await user.click(switcher);
    }
    await screen.findByText('Зелёный лес', { selector: '.ant-select-tree-title span' });
    expect(treeCheckbox('Зелёный лес')).toHaveClass('ant-select-tree-checkbox-checked');

    await user.click(treeCheckbox('Серьги'));
    expect(change).toHaveBeenLastCalledWith([firstEarring, brooches]);
    expect(treeCheckbox('Серьги')).not.toHaveClass('ant-select-tree-checkbox-checked');
    expect(treeCheckbox('Зелёный лес')).toHaveClass('ant-select-tree-checkbox-checked');
  });

  it('сохраняет остальные товары группы при снятии товара из результатов поиска', async () => {
    const { user, change } = await openTree([earrings, brooches]);
    await user.type(screen.getByRole('combobox'), 'Зелёный');
    await screen.findByText('Зелёный лес', { selector: '.ant-select-tree-title span' });
    expect(treeCheckbox('Зелёный лес')).toHaveClass('ant-select-tree-checkbox-checked');

    await user.click(treeCheckbox('Зелёный лес'));
    await waitFor(() => expect(change).toHaveBeenLastCalledWith([brooches, secondEarring]));
    await screen.findByText('Серьги', { selector: '.ant-select-tree-title span' });
    expect(treeCheckbox('Серьги')).toHaveClass('ant-select-tree-checkbox-indeterminate');
  });
});
