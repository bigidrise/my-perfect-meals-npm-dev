---
name: Comparing existing test failures
description: Identical failure messages on both sides can hide a new regression.
---

A test that already fails tells nothing about a change: an outdated jest.mock (missing new module exports) makes whole suites fail identically before and after. Compare underlying causes, and repair mocks in a temporary copy before claiming "no new failures" for code those suites cover.

**Why:** a nutrition-validation change altered Create With Chef behavior while the baseline comparison reported no new failures, and it had already been published.
