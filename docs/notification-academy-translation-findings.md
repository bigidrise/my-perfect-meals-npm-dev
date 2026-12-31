# Findings: Academy access, notifications, translation tests

Recorded 31 December 2026 from source review and local tests. No real device,
push service or account was used.

## Academy: enrollment and progression

| Step | Requirement | Enforced by |
|---|---|---|
| Open the Marketing & Coaching course | Signed in | `BusinessSuiteGate` |
| Join the waitlist | Signed in | server |
| Take lessons and quizzes | Signed in; the course screen keeps lessons in order (no server order check found) | client |
| Claim the Specialist credential | All Marketing & Coaching modules **and** Platform Mastery | server (`/complete`) |
| Personal affiliate commercial access | Core credential complete | server |

The course is open by design of the current code; the credential and what it
unlocks are gated. The Academy screens offer the course after Platform Mastery.
**Recommendation:** no access change.

## Notification language

- Every push title and body is fixed English. None reads the recipient's language.
- `users.preferred_language` exists, but the default is `auto`, which the server cannot resolve.
- iPhone meal reminders are scheduled on the device, also with English text.
- Reminder titles include the member's own slot label; target updates include calorie and protein numbers.

**Suggested:** save the device's language with each push subscription; use the
saved account language when it is not `auto`; translate fixed text in one server
catalogue (English and Spanish first).

## Device subscriptions at logout (fixed)

- A push address now belongs to one account. Subscribing moves it from any other account.
- Logout, idle timeout, expired session and account switch end the browser subscription and remove the address on the server.
- The same account signing back in has notifications switched on again if permission is still granted.
- Turning notifications off removes only that device.
- The registration addresses that accepted a caller-supplied account ID without sign-in now require a session.

Limits:

- A session that expires while the app is closed is only noticed when the app is next opened.
- Subscriptions registered by someone else before this fix cannot be told apart from real ones.
- iPhone meal reminders were already cancelled at logout.

## Destinations after sign-in (fixed)

Signed-out visits to the message inbox, `/weekly`, `/weekly-meal-board`,
`/my-biometrics` and `/pro/clients` now keep the address through sign-in. Plain
`/dashboard` is already where sign-in lands. Route guards are unchanged.

## Translation failure (fixed)

It set the same state as "messages could not load", which hides the list. It now
has its own message in both dashboard panels and the professional client folder.

## Open: unauthenticated notification and SMS routes

Not changed. `server/routes/notify.ts`: SMS verify accepts any code and marks a
supplied account verified and opted in; SMS start changes that account's phone
number, but only where Twilio is configured (not in Development; the published
project was not checked); inbound SMS has no sender signature check. The test-push, quick-test, acknowledgement and
related `/api/notify/*` routes also take an account ID without sign-in.

## Also noticed: Ask Chef and pet safety

Ask Chef has no pet-specific safety rules, so the pet help buttons were not
redirected to it. A member can still type a pet question into Ask Chef, as
before; it would not pass through the pet ingredient scanner.
