# Notification and SMS security corrections

31 December 2026. Source review, isolated tests with synthetic accounts and a
mocked SMS provider, and unauthenticated probes of the local Development app.
No text was sent, no customer record was read, and the live site was not probed.

## Corrected

| Area | Was | Now |
|---|---|---|
| `/api/sms/settings`, `/history` | No sign-in; any account by ID, including number and message history | Session account only |
| `/api/test-sms` | No sign-in; any number, any text | Development project, admin with MFA, own verified number |
| `/api/notify/sms/start`, `/verify` | No sign-in; verify accepted any code and opted in | Session account; real code check; no consent granted |
| `/api/notify/next`, `disable-today`, `ack`; `/api/meal-schedule` | No sign-in; supplied account ID | Session account; `ack` limited to own job |
| `/api/meals/:mealId/notifications` | No sign-in | Meal owner only |
| `/api/notify/register-push` (both routers) | No sign-in | Session account (previous round) |
| Test push and quick-test routes, `/api/push/test` | No sign-in (push/test: any member) | Development project, admin with MFA, own account |
| Meal reminder edit | Body could move a reminder to another account | Owner and ID cannot be changed |
| Twilio callbacks | No signature check | Signature required; 503 without a token |
| Consent | `/api/sms/settings` enabled texts for any typed number | Explicit `true` and verified number; a new number withdraws consent |
| Journal, queued and slot texts | Journal text ignored consent | Verified number and consent required |

No professional-on-behalf-of-client access exists on these routes in the app, so
none was added.

The request-origin (CSRF) check rejected Twilio's posts, which carry no origin.
The four callback paths are now exempt and rely on the signature.

## Phone verification

The earlier `/api/users/:userId/phone` routes wrote columns that are not in the
database, so verification could not succeed. They now use `users.phone`,
`phone_verified` and `sms_opt_in`.

Codes: 6 digits, 10 minutes, 5 guesses, 1 per minute and 5 per hour per account
and per number. They are held in memory (no migration): a restart or a second
server instance rejects the code, and limits are per instance.

No current screen calls phone verification.

## Notifications after a session expires (investigated, not changed)

- Sending reads `users.push_tokens`. No sender checks for a live session.
- Browser sessions idle out after 15 or 60 minutes, bearer tokens after 30 days.
- With the app closed, nothing runs in the browser, so notifications continue
  until the app is next opened, notifications are turned off, or the push
  service drops the subscription.
- Password reset does not clear subscriptions.

Options: generic lock-screen text; an expiry stored with each subscription and
refreshed by signed-in use (no migration, but reminders stop for inactive
members); clear subscriptions on password reset. These are product decisions.

## GitHub Production (`5deda1fa5`, 30 December)

The route files above are identical to the pre-correction versions, so the
vulnerabilities are present in that source. Whether the live deployment runs it,
and whether Twilio and push keys are configured there, was not checked.

The server changes from this and the previous round apply to that commit as a
patch without conflicts. They have not been built or tested on it.

Correction: an earlier version said both apps share a database. Since 24
December 2026 the Development project is locked to its own database. Production
records were not inspected.

## Before release

- Set the Twilio callback URL to one of: `/api/twilio/inbound-sms`,
  `/api/notify/sms/inbound` (both servers), `/twilio/inbound`, `/twilio/status`
  (Development server only). The signature covers the exact URL.
- Members without a verified number stop receiving journal and reminder texts.
- `phone_verified` values set by the old accept-any-code route cannot be told
  apart from real ones. No data was inspected or changed.

## Seen, outside this scope

- `/api/voice/log-meal` accepts a supplied account ID without sign-in. Its effect
  was not traced.
- The meal notification toggle writes columns the meals table definition lacks,
  so saving fails for the owner too.
- The placeholder SMS queue logs phone numbers and message text.
