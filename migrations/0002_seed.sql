-- The sample list, as in shared/seed.ts.
INSERT OR IGNORE INTO items (id, name, quantity, done, version, deleted) VALUES
  ('seed-oats', 'Rolled oats', '1 bag', 0, 1, 0),
  ('seed-tomatoes', 'Cherry tomatoes', '500 g', 0, 1, 0),
  ('seed-soap', 'Dish soap', '1 bottle', 0, 1, 0),
  ('seed-eggs', 'Eggs', '6', 1, 1, 0);
