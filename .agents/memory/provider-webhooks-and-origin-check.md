---
name: Provider webhooks and the origin check
description: Why third-party callbacks fail silently here and what a new one needs.
---

The global request-origin (CSRF) check rejects any POST without an Origin or app
marker, which includes Twilio-style provider callbacks.

**Why:** SMS STOP callbacks were being refused before reaching their handlers.

**How to apply:** A new callback needs provider signature verification and an
exact-path exemption, never one without the other. The origin marker is trivial
for any script to send, so it is not authentication.
