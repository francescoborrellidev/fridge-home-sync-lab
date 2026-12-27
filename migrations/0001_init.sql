CREATE TABLE items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  quantity TEXT NOT NULL,
  done INTEGER NOT NULL CHECK (done IN (0, 1)),
  version INTEGER NOT NULL,
  deleted INTEGER NOT NULL CHECK (deleted IN (0, 1))
);

-- One row per mutation ever answered: the source of idempotency.
CREATE TABLE outcomes (
  mutation_id TEXT PRIMARY KEY,
  outcome TEXT NOT NULL
);
