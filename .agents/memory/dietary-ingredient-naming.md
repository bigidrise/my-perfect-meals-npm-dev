---
name: Dietary compatibility is judged on composition
description: Rules for plant alternatives, unnamed meats, certification claims, and the browser-shared cultural rules file.
---

Judge dietary compatibility from listed ingredients and preparation evidence, not dish names or single words. An unqualified processed meat is never assumed compatible; "vegetarian" does not prove vegan; a declared halal or kosher product is not verified certification. Allergy, clinical and direct "I avoid this food" checks do not get plant or source allowances.

**Why:** The founder asked (late December 2026) to stop false rejections of plant-based alternatives without weakening safety.

**How to apply:** Put shared comparison logic in shared code. The cultural rules module is also bundled into the browser, so it must not import server services. Packaged-food quality rejections are a separate rule; don't mistake them for dietary ones in tests.
