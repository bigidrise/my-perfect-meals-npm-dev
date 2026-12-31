---
name: Legal pages have two copies
description: Server serves standalone legal HTML on full page loads, separate from the in-app React legal pages.
---
`/terms` and `/privacy-policy` each exist twice: standalone server HTML (public, app-store/SEO) and an in-app page. A full reload (`window.location.href`) lands on the server copy, with no app navigation.

**Why:** Navigation, language and branding defects were reported on the server copy while the React page looked fine. The two English texts also differ (plan names, paywall wording), pending a legal owner's decision; do not silently unify them.

**How to apply:** Link to legal pages with in-app navigation, and fix wording in both copies. Spanish legal text needs human legal review; the protected-wording localization gate is expected to block until approved.
