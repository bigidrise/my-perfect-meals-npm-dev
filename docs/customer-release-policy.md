# My Perfect Meals customer release policy

## Routine deployments

Technical build versions change on every deployment.
Routine maintenance, bug fixes, infrastructure changes and minor performance
improvements must not generate customer announcements.

Fresh online app launches load the latest available web version.
At an eligible completed sign-in destination, a confirmed newer technical
build may trigger one silent refresh per running/target version pair per tab.
Never force a refresh during active work, onboarding, payment or invitation
processing. If the version check fails, normal use continues.

Native binary installation remains the responsibility of the platform's
application store.

## Meaningful customer releases

Use scripts/cut-release.js only when announcing meaningful customer-facing
features or verified improvements.

The current customer release is a single announcement, not an update queue.
A newer announcement replaces the earlier announcement.

Later postpones the floating notification for the account and release on the
current browser. The pending announcement remains in My Hub with its red
indicator until acknowledged. Acknowledgement never requires a software refresh.

Do not claim unverified improvements or clinical accuracy percentages.
Do not generate announcements merely because the application was rebuilt.
