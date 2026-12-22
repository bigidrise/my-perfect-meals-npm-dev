---
name: ProCare relationship ending
description: Founder-approved disconnect/archive/reconnect rules and the unapplied history migration.
---
Disconnect (either side) archives the engagement; there is no manual restore. Reconnecting the same pair needs a Care Team invitation issued after the end and explicitly accepted.

**Why:** restore bypassed the client's consent.

**How to apply:** any new path that activates or revives a membership must pass through the central activation check, and any provider read keyed by membership must exclude ended rows (the single membership row survives disconnect).

The engagement-history migration is deliberately not registered at boot because Development and Production share a database; it needs explicit release approval. Code must keep disconnect working without the table.
