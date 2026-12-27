import type { Item } from './domain.ts';

const item = (id: string, name: string, quantity: string, done = false): Item => ({
  id,
  name,
  quantity,
  done,
  version: 1,
  deleted: false,
});

/** Synthetic sample list. */
export const SEED: readonly Item[] = [
  item('seed-oats', 'Rolled oats', '1 bag'),
  item('seed-tomatoes', 'Cherry tomatoes', '500 g'),
  item('seed-soap', 'Dish soap', '1 bottle'),
  item('seed-eggs', 'Eggs', '6', true),
];
