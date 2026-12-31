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
- Voice transcription (paid): see below.

Excluded: all other work on the Development branch.

## Verification

- 83 focused tests: synthetic accounts, mocked SMS and push, temporary database.
- 6 further tests for voice transcription with a mocked OpenAI.
- TypeScript: 103 errors before and after on this base; none added.
- Server and client build. The built server was not started.
- Not tested with real Twilio, real devices or in a browser.

## Voice transcription

Members must present a valid session or token: 20 requests per 10 minutes and 100
per day per account, recordings up to 10 MB. Guests keep dictation because the
guest builder, craving creator and fridge rescue offer it: 5 per hour per
address, 200 per day for all guests together, up to 1.5 MB. No subscription
requirement was added. Counters are in memory, per server instance.

## Phone numbers verified by the old code

One old route accepted any code; the other could not succeed. So any earlier
`phone_verified` value is unproven.

**Production has not been inspected.** An earlier version of this note reported
zero records and called the database shared. That was wrong: the Development
project has been locked to its own database since 24 December 2026, and it holds
only 2 accounts, both created that day. Its empty counts say nothing about
customers.

Run these read-only counts in the Production workspace before release:

```sql
SELECT count(*) FILTER (WHERE phone_verified) AS verified,
       count(*) FILTER (WHERE sms_opt_in) AS opted_in,
       count(*) FILTER (WHERE phone IS NOT NULL) AS with_phone,
       count(*) FILTER (WHERE jsonb_array_length(coalesce(push_tokens,'[]')) > 0) AS with_devices
FROM users;
SELECT count(*) AS sms_settings, count(*) FILTER (WHERE consent) AS consented
FROM user_sms_settings;
```

If any are verified: a later, separately approved step should reset
`phone_verified` and `sms_opt_in` for them, or add a `phone_verified_at` column
and treat empty as unverified. Until then, those values are trusted by senders.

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
- The number of registered devices in Production is unknown.
- Pending verification codes and send limits are per server instance.

## Seen, not included

- Some meal generation routes used by guests call paid AI without sign-in.
- The meal notification toggle writes columns the meals table lacks.
- Some Production notification links point to `/hub` and similar addresses.
- The placeholder SMS queue logs phone numbers and message text.

## Release checklist

Before merging
1. Review the diff from `5deda1fa5`.
2. Confirm GitHub `production` is still `5deda1fa5`; otherwise rebase and retest.
3. Run the counts above in the Production workspace and decide on any rows.
4. Check Production has `OPENAI_API_KEY`, the push keys and, if texting is used,
   the Twilio settings.

Release
5. Push the branch, open a pull request into `production`, merge after checks.
6. Sync the Production workspace and publish.

After publishing
7. Signed out, `/api/sms/history` answers 401.
8. Dictate once as a member and once as a guest.
9. Turn notifications on, log out, and confirm none arrive.
10. Send STOP from a test phone; Twilio's log shows 200.
11. Review Twilio and OpenAI usage for activity you do not recognize.
12. Republish the Development app.

Rollback: revert the merge and publish. There is no schema change.
