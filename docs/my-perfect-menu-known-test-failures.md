# Known failing tests: My Perfect Menu no-save suite

File: `server/tests/myPerfectMenuDevelopmentNoSave.test.ts`, 22 cases: 12 pass,
10 fail. The same 10 fail on `production` at `2eb750548`, with the same
assertion messages. They are not fixed here.

| Line | Case | Observed |
|---|---|---|
| 165 | compatible previous choices on a failed replacement | 200 expected, 502 |
| 165 | stale previous choices on a failed replacement | 200 expected, 502 |
| 187 | runs engine and validators without saving | 200 expected, 502 |
| 213 | Development route repairs dessert metadata | 200 expected, 502 |
| 234 | Production route repairs dessert metadata | expected no `console.info`, 7 calls |
| 283 | cannot silently run a second live generation | 200 expected, 502 |
| 301 | five-round limit, never saves a partial set | 422 expected, 502 |
| 311 | preserves historical duplicate filtering | 422 expected, 502 |
| 319 | recovers display length, rejects metadata errors | 200 expected, 502 |
| 332 | ordinary saving endpoint and prompt unchanged | 200 expected, 502 |

Likely causes, from reading the code (not proven by a fix):

- The nine 502 cases: the Development path runs the AI occasion review, and the
  test's AI stub answers it with menu ideas, so the review reports unavailable.
- Line 234: partial snack recovery already writes content-free diagnostics in
  Production; the assertion predates it.

Until repaired, these cases give no coverage of the no-save endpoint.
