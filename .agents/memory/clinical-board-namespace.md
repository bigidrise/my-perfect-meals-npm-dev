---
name: Clinical board namespace
description: The anti_inflammatory Builder key is not a board; cardiac, renal, liver and oncology users have their own weekly board.
---

Any path that reads or writes a weekly board for a person must resolve the board from their clinical protocols, not from the Builder key or a default taken while protocols are still loading.

**Why:** Menu saved by Builder key and the Builder loaded the plain board before protocols arrived. A cardiac user saw meals "disappear" although nothing was deleted.

**How to apply:** check new add-to-plan, preview and board-loading paths with a cardiac fixture.
