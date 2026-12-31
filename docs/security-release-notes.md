# Security release: SMS, notifications and account isolation

Branch `security/sms-notification-authorization-20261231`, based on GitHub
Production `5deda1fa5`. Not pushed, merged or published. No migration.

## Included

- Customer SMS, phone, reminder and notification routes require sign-in and act
  only on the session account. There is no professional-on-behalf access on
  these routes, so none was added.
- Phone numbers become verified only after the texted code. Consent is separate
  and explicit; a new number withdraws it. All text senders require both.
- Test-send routes: Development project, administrator with MFA, own account.
- Twilio callbacks require a valid signature and are exempt from the origin
  check, which had been rejecting them.
- A push device belongs to one account and is released at logout, session expiry
  or account switch (when the app is open).
- Meal reminder edits cannot change the owner.
- Voice meal logging requires sign-in and logs to the session account. It
  previously accepted any account ID without sign-in.
- Clients are no longer alerted about private professional notes.

Excluded: all other work on the Development branch.

## Verification

- 83 focused tests: synthetic accounts, mocked SMS and push, temporary database.
- TypeScript: 103 errors before and after on this base; none added.
- Server and client build. The built server was not started.
- Not tested with real Twilio, real devices or in a browser.

## Phone numbers verified by the old code

One old route accepted any code; the other could not succeed. So any earlier
`phone_verified` value is unproven.

Read-only counts on the shared database on 31 December 2026: 0 verified numbers,
0 SMS opt-ins, 0 stored phone numbers, 0 SMS settings rows, 0 SMS journal
reminders. **Nothing needs reverification.** Rerun before release:

```sql
SELECT count(*) FILTER (WHERE phone_verified) AS verified,
       count(*) FILTER (WHERE sms_opt_in) AS opted_in FROM users;
```

If it ever returns rows: a later, separately approved step should reset
`phone_verified` and `sms_opt_in` for them, or add a `phone_verified_at` column
and treat empty as unverified.

This database was identified as the shared one from project documentation;
confirm that Production uses it.

## Twilio configuration

| Setting | Use |
|---|---|
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Verification codes, journal texts, webhook signatures |
| `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM` | Older queued meal-text sender |
| `TWILIO_PHONE_NUMBER` | Older text helper |

- Incoming message URL, one of:
  `https://<public domain>/api/twilio/inbound-sms` (replies with STOP/START/HELP
  text) or `https://<public domain>/api/notify/sms/inbound`.
- HTTP POST. The URL must match exactly, including `www` or not.
- The Production server does not serve `/twilio/inbound` or `/twilio/status`.
- Without the auth token these routes answer 503 and STOP is not recorded.
- After release, send STOP from a test phone and check for a 200 in Twilio's log.
- Check Twilio's message log for unexpected sends made before this release.

## Remaining notification-session risks

- No sender checks for a live session. If a session expires while the app is
  closed, notifications continue until it is reopened.
- Password reset does not clear device subscriptions.
- Lock-screen text can include names and nutrition numbers.
- The shared database had 0 registered push devices on 31 December 2026.
- Pending verification codes and send limits are per server instance.

## Seen, not included

- `/api/voice/transcribe` needs no sign-in and calls a paid OpenAI service.
- The meal notification toggle writes columns the meals table lacks.
- Some Production notification links point to `/hub` and similar addresses.
- The placeholder SMS queue logs phone numbers and message text.

## Release and rollback

Push the branch, open a pull request into `production`, then publish. Republish
the Development app too, as it shares the database. Roll back by reverting the
merge; there is no schema change.
