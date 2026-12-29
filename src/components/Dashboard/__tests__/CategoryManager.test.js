import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import CategoryManager from '../CategoryManager';
import api from '../../../services/api';

jest.mock('../../../services/api', () => ({ __esModule: true, default: { patch: jest.fn(), post: jest.fn(), delete: jest.fn() } }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const tree = [
  { id: 1, name: 'Home & Kitchen', icon: '🏠', parent: null, subcategories: [
    { id: 11, name: 'Water Jug', icon: '🫗', parent: 1 },
    { id: 12, name: 'Kitchen Apron', icon: '🧑‍🍳', parent: 1 },
  ] },
  { id: 2, name: 'Toys', icon: '🧸', parent: null, subcategories: [{ id: 21, name: 'Puzzles', icon: '🧩', parent: 2 }] },
];
const list = [tree[0], tree[1], ...tree[0].subcategories, ...tree[1].subcategories];

let container; let root; let onChanged; let showToast;
const render = () => act(() => {
  root.render(<CategoryManager categoriesList={list} categoryTree={tree} categoryImages={{}}
    saveCategoryImage={jest.fn()} pickCategoryImage={jest.fn()} showToast={showToast} onChanged={onChanged} />);
});
const text = () => container.textContent;
const button = (label) => [...container.querySelectorAll('button')].find(b => b.textContent.includes(label) || b.title === label);
const click = (el) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
const type = (el, value) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});

beforeEach(() => {
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  onChanged = jest.fn(); showToast = jest.fn(); api.patch.mockResolvedValue({ data: {} });
});
afterEach(() => { act(() => root.unmount()); container.remove(); jest.clearAllMocks(); });

test('main categories and subcategories are listed on separate tabs', () => {
  render();
  expect(text()).toContain('Main Categories 2');
  expect(text()).toContain('Subcategories 3');
  expect(text()).toContain('Home & Kitchen');
  expect(text()).not.toContain('Water Jug');

  click(button('Subcategories'));
  expect(text()).toContain('Water Jug');
  expect(text()).toContain('Puzzles');
  expect(text()).not.toContain('2 sub');
});

test('the "N sub" link opens that main category\'s subcategories only', () => {
  render();
  click(button('2 sub'));
  expect(text()).toContain('Water Jug');
  expect(text()).toContain('Kitchen Apron');
  expect(text()).not.toContain('Puzzles');
});

test('a main category and a subcategory are each edited on their own', async () => {
  render();
  click(container.querySelector('button[title="Edit name and icon"]'));
  type(container.querySelector('input[aria-label="Category name"]'), 'Home and Kitchen');
  await act(async () => { container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  expect(api.patch).toHaveBeenCalledWith('/ecommerce/categories/1/', { name: 'Home and Kitchen', icon: '🏠' });
  expect(onChanged).toHaveBeenCalled();

  click(button('Subcategories'));
  click(container.querySelector('button[title="Edit name and icon"]'));
  type(container.querySelector('input[aria-label="Category name"]'), 'Water Jugs');
  await act(async () => { container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  expect(api.patch).toHaveBeenLastCalledWith('/ecommerce/categories/11/', { name: 'Water Jugs', icon: '🫗' });
});
