# ADR 0001: merge by comparing values, ask when a change would be lost

Status: accepted.

## Context

Two devices change the same list while apart. The server must neither overwrite silently nor turn
every overlap into a question: renaming an item on one phone while ticking it on the other is not a
disagreement.

## Decision

Each mutation carries what the device saw (`before`) and what the person wanted (`after`). The
server applies the fields that changed when its own value is still `before` or already `after`, and
otherwise answers with a conflict. A version number guards the write itself.

## Alternatives

- **Last write wins:** no questions, and changes vanish without anyone knowing.
- **Version check only:** simple and safe, but asks about changes that do not collide.
- **A version per field:** same merges, more state to store and explain.
- **CRDT:** converges without asking, at a cost a shopping list does not justify, and still has to
  pick a name when two people type different ones.

## Consequences

The server needs no history, and a queue of changes to one item works without rebasing: each one
expects what the previous one wrote. A value changed and then changed back is indistinguishable from
one never touched. Conflicts reach a person, so the UI has to explain them.
