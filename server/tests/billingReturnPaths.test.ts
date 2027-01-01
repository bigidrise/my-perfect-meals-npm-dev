import fs from "node:fs";

// Every place billing sends a member back to must be a page the app has.
const router = fs.readFileSync("client/src/components/Router.tsx", "utf8");
const files = [
  "server/routes/stripe.ts", "server/routes/stripeCheckout.ts", "server/routes/studioStripeRoutes.ts",
  "server/routes/procareRoutes.ts", "server/services/billingSafeguards/runtime.ts",
  "client/src/pages/PricingPage.tsx",
];

it("has no billing return to a missing page", () => {
  const found = files.flatMap(file => {
    const source = fs.readFileSync(file, "utf8");
    return [...source.matchAll(/(?:billingPath:\s*"|billingPath \|\| "|_url: `\$\{appUrl\}|cancelUrl \|\| `\$\{appUrl\})(\/[a-z/-]*)/g)]
      .map(match => ({ file, path: match[1] }));
  });
  expect(found.length).toBeGreaterThan(8);
  // Provider payout onboarding is not a billing return; tracked separately.
  expect(found.filter(({ path }) => !router.includes(`path="${path}"`))).toEqual([]);
});
