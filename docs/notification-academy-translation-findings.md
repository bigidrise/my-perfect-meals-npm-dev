# Findings: Academy access, notifications, translation tests

Recorded 31 December 2026 from source review and local tests. No behaviour
described here was changed. No real device, push service or account was used.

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

## Device subscriptions at logout

- Logout revokes the session but leaves the browser's push subscription and the server's `users.pushTokens` entry.
- A signed-out browser keeps receiving that account's notifications, including their text.
- If another account then subscribes on the same browser, the same address is stored under **both** accounts.
- Turning notifications off removes every device for the account, not only the current one.
- Expired subscriptions are logged but not removed.
- iPhone meal reminders **are** cancelled at logout.

This is a privacy and account-isolation gap. **Suggested:** at logout, remove only
this device's subscription (server and browser); on subscribe, remove that
address from any other account. Handle logout while offline and session expiry.

## Destinations after sign-in

- Signed in: notification addresses open as intended (covered by tests of the handlers, not a device).
- Signed out: `/dashboard?open=messages`, `/dashboard`, `/weekly`, `/my-biometrics` and `/pro/clients` are not "business intent" paths, so `AppRouter` sends the visitor to `/welcome` and the destination is lost.
- The existing `returnTo` handling already validates internal paths and keeps the query.

**Suggested:** pass `returnTo` for these notification paths. After sign-in the
page shows the signed-in account's own data, so another person using the device
does not see the recipient's content there.

## Two failing translation tests

`dashboardClientMessaging.test.tsx`, "displays a localized error for an invalid
translation response" (English and Spanish).

- The localized error appears, which is correct.
- The test then expects the conversation to stay visible. It does not.
- **Root cause (app, not test):** translation failure calls `setTabletError`, the same state used for "messages could not load". The message list renders only when that state is empty, so one failed translation hides the whole conversation until the next refresh clears the error.
- Send and playback failures already use their own error states. Translation does not.
- The provider conversation panel has the same pattern (`setProviderError`); it has no test here.
- The tests could not load at all before the earlier test-setup fix, so this was hidden.

**Suggested:** give translation failures their own error message and keep the
conversation on screen.

## Also noticed: Ask Chef and pet safety

Ask Chef has no pet-specific safety rules. The pet help buttons now carry only the
page's existing guidance and a question about how to use it. A member could still
type an ingredient-safety question there, which would not pass through the pet
ingredient scanner.
