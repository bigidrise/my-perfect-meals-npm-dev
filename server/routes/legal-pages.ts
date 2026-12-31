import { Router, Request, Response, NextFunction } from "express";
// The same catalogs as the in-app Terms page. Spanish awaits legal review:
// docs/localization/terms-of-service-es-legal-review.md
import english from "../../client/src/i18n/locales/en.json";
import spanish from "../../client/src/i18n/locales/es.json";

const router = Router();

const escape = (value: string) => value.replace(/&/g, "&amp;");

// Signed-in visitors belong on the in-app page, which keeps their navigation.
const SIGNED_IN_REDIRECT = `<script>try{if(localStorage.getItem("mpm_auth_token"))location.replace("/terms?app=1")}catch(e){}</script>`;

function legalShell(title: string, body: string, terms?: { lang: string; heading: string }): string {
  const route = title === "Privacy Policy" ? "/privacy-policy" : "/terms";
  const description =
    title === "Privacy Policy"
      ? "Read the My Perfect Meals Privacy Policy, including how nutrition, health, account, and usage information is handled."
      : "Read the My Perfect Meals Terms of Service, including acceptable use, subscriptions, medical disclaimers, and account responsibilities.";
  const canonical = `https://app.myperfectmeals.com${route}`;
  return `<!DOCTYPE html>
<html lang="${terms?.lang ?? "en"}">
<head>
  <meta charset="UTF-8" />
  ${terms ? SIGNED_IN_REDIRECT : ""}
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} — My Perfect Meals</title>
  <meta name="description" content="${description}" />
  <meta name="robots" content="index, follow" />
  <link rel="canonical" href="${canonical}" />
  <meta property="og:site_name" content="My Perfect Meals" />
  <meta property="og:title" content="${title} — My Perfect Meals" />
  <meta property="og:description" content="${description}" />
  <meta property="og:type" content="article" />
  <meta property="og:url" content="${canonical}" />
  <meta property="og:image" content="https://app.myperfectmeals.com/icons/ChefMPMLogo-v2.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${title} — My Perfect Meals" />
  <meta name="twitter:description" content="${description}" />
  <meta name="twitter:image" content="https://app.myperfectmeals.com/icons/ChefMPMLogo-v2.png" />
  <script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: `${title} — My Perfect Meals`,
    description,
    url: canonical,
    isPartOf: { "@type": "WebSite", name: "My Perfect Meals", url: "https://app.myperfectmeals.com" },
  }).replace(/</g, "\\u003c")}</script>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    html { font-size: 16px; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background: #0a0a0a;
      color: #e5e5e5;
      line-height: 1.7;
      min-height: 100vh;
    }
    header {
      background: #111;
      border-bottom: 1px solid #2a2a2a;
      padding: 18px 24px;
      display: flex;
      align-items: center;
      gap: 12px;
    }
    header .logo {
      font-size: 1.1rem;
      font-weight: 700;
      color: ${terms ? "#f97316" : "#84cc16"};
      text-decoration: none;
      letter-spacing: -0.02em;
    }
    header .sep { color: #444; }
    header .page-title { font-size: 1rem; color: #aaa; }
    main {
      max-width: 760px;
      margin: 0 auto;
      padding: 40px 24px 80px;
    }
    h1 {
      font-size: 1.75rem;
      font-weight: 800;
      color: #fff;
      margin-bottom: 6px;
    }
    .meta {
      font-size: 0.8rem;
      color: #666;
      margin-bottom: 36px;
    }
    h2 {
      font-size: 1.1rem;
      font-weight: 700;
      color: #fff;
      margin: 32px 0 10px;
    }
    h3 {
      font-size: 0.95rem;
      font-weight: 600;
      color: #ccc;
      margin: 20px 0 6px;
    }
    p {
      color: #b0b0b0;
      font-size: 0.9rem;
      margin-bottom: 10px;
    }
    ul {
      color: #b0b0b0;
      font-size: 0.9rem;
      padding-left: 22px;
      margin-bottom: 10px;
    }
    li { margin-bottom: 4px; }
    a { color: ${terms ? "#f97316" : "#84cc16"}; text-decoration: underline; }
    strong { color: #ddd; }
    hr { border: none; border-top: 1px solid #2a2a2a; margin: 36px 0; }
    .contact-block {
      background: #111;
      border: 1px solid #2a2a2a;
      border-radius: 10px;
      padding: 20px;
      margin-top: 36px;
    }
  </style>
</head>
<body>
  <header>
    <a class="logo" href="/">My Perfect Meals</a>
    <span class="sep">/</span>
    <span class="page-title">${terms?.heading ?? title}</span>
  </header>
  <main>
    ${body}
  </main>
</body>
</html>`;
}

const PRIVACY_BODY = `
<h1>Privacy Policy</h1>
<p class="meta">My Perfect Meals &mdash; Last Updated: January 2025</p>

<p>My Perfect Meals ("we," "us," "our") provides a personalized nutrition application powered by AI meal generation, lifestyle guidance, and optional ProCare coaching features. We are committed to protecting your privacy and handling your information responsibly.</p>
<p>By using My Perfect Meals, you agree to this Privacy Policy.</p>

<h2>1. Information We Collect</h2>
<p>We collect information to personalize nutrition guidance, improve app performance, and provide safe user experiences.</p>

<h3>1.1 Information You Provide</h3>
<p><strong>Account Information:</strong> Name, email, password, birthday (for personalization and birthday greetings).</p>
<p><strong>Health &amp; Nutrition Preferences:</strong> Dietary focus (Diabetes, GLP-1, Cardiac, Anti-Inflammatory, General Nutrition), sex, age, height, weight, allergies, activity level, glycemic preferences, macro goals and meal preferences, cravings and food preferences, fridge items you enter manually.</p>
<p><strong>Coaching / ProCare Data:</strong> If you connect with a trainer, coach, or physician through My Perfect Meals ProCare, we collect goals and assigned nutrition plans, coach-assigned adjustments, and progress notes.</p>

<h3>1.2 Automatically Collected Information</h3>
<p>Device type, OS, app version, IP address, usage patterns, error logs and crash diagnostics.</p>

<h3>1.3 Financial Information</h3>
<p>We do not collect or store your credit card information. Apple manages all in-app billing directly. Stripe processes website payments; we never store card numbers.</p>

<h3>1.4 Sensitive Health Data</h3>
<p>My Perfect Meals does not diagnose, treat, or provide medical care. Any health-related data you share is for nutrition personalization only. We do not store protected health information (PHI) as defined by HIPAA.</p>

<h2>2. How We Use Your Information</h2>
<ul>
  <li>Personalize meals, macros, and AI recommendations</li>
  <li>Provide Diabetes, GLP-1, Cardiac, and Anti-Inflammatory guardrails</li>
  <li>Build shopping lists and automate meal planning</li>
  <li>Provide birthday greetings</li>
  <li>Improve AI accuracy</li>
  <li>Offer ProCare client-coach functionality</li>
  <li>Inform you of updates, new features, or account changes</li>
  <li>Support security, fraud prevention, and authentication</li>
</ul>

<h2>3. How We Share Your Information</h2>
<p>We only share your information in the following situations.</p>

<h3>3.1 With Your Coach or Physician</h3>
<p>If you join a ProCare plan or connect with a trainer or doctor, they may see your nutrition data, assigned dietary focus, progress logs, and selected meals and macros. You control whether you connect to a coach.</p>

<h3>3.2 With Service Providers</h3>
<p>We use third-party vendors for database hosting, email delivery, analytics, crash reporting, and payment processing (Stripe and Apple).</p>

<h3>3.3 Legal Requirements</h3>
<p>We may disclose information if required by law enforcement, court order, fraud investigation, or App Store compliance.</p>

<p><strong>We do not sell or rent your information. Ever.</strong></p>

<h2>4. Data Security</h2>
<p>We use token-based authentication, encrypted data transmission (HTTPS), secure storage for user profiles, strict access controls, and continuous security monitoring. No system is 100% secure, but we maintain industry-standard protections.</p>

<h2>5. Messaging Privacy</h2>
<p>My Perfect Meals does not record or provide transcripts of coach-client conversations. All communication within ProCare is intended to remain private between the client and the coach. Users are responsible for saving any information they wish to keep. My Perfect Meals does not act as a record-keeping or documentation service for conversations.</p>

<h2>6. Your Rights</h2>
<p>Depending on your region, you may request a copy of your data, update or delete your data, withdraw consent, or close your account at any time.</p>
<p>Contact us at <a href="mailto:support@myperfectmeals.ai">support@myperfectmeals.ai</a> for requests.</p>

<h2>7. Children's Privacy</h2>
<p>My Perfect Meals is intended for users 13 and older. We do not knowingly collect data from children under 13.</p>

<h2>8. AI Usage Disclosure</h2>
<p>My Perfect Meals uses generative AI to suggest meals, personalize macros, transform cravings into healthier versions, and provide dietary recommendations within your selected guardrails. AI suggestions are not medical advice.</p>

<h2>9. Changes to This Policy</h2>
<p>We may update this policy periodically. Continued use of the app means you accept the updated version.</p>

<hr />

<div class="contact-block">
  <h2 style="margin-top:0">10. Contact Us</h2>
  <p>My Perfect Meals</p>
  <p>Support Email: <a href="mailto:support@myperfectmeals.ai">support@myperfectmeals.ai</a></p>
</div>
`;

function termsBody(t: typeof english.termsPage): string {
  return `
<h1>${t.title}</h1>
<p class="meta">My Perfect Meals &mdash; ${t.lastUpdated}</p>

<p>${t.intro}</p>

<h2>${t.useTitle}</h2>
<p>${t.useIntro}</p>
<ul>
  <li>${t.useRepurpose}</li>
  <li>${t.useMisuseAi}</li>
  <li>${t.useReverse}</li>
  <li>${t.useShare}</li>
  <li>${t.usePaywallWeb}</li>
</ul>

<h2>${t.medicalTitle}</h2>
<p>${t.medicalGuidance} ${t.medicalNot}</p>
<ul>
  <li>${t.medicalDiagnose}</li>
  <li>${t.medicalPrescribe}</li>
  <li>${t.medicalReplace}</li>
</ul>
<p><strong>${t.medicalConsult}</strong></p>

<h2>${t.accountTitle}</h2>
<ul>
  <li>${t.accountAccurate}</li>
  <li>${t.accountCredentials}</li>
  <li>${t.accountSuspend}</li>
</ul>

<h2>${escape(t.billingTitle)}</h2>

<h3>${t.tiersTitle}</h3>
<p>${t.tiersWeb}</p>

<h3>${t.paymentsTitle}</h3>
<ul>
  <li>${t.paymentsApple}</li>
  <li>${t.paymentsStripe}</li>
  <li>${t.paymentsStoreWeb}</li>
</ul>

<h3>${t.trialsTitle}</h3>
<p>${t.trials}</p>

<h3>${t.refundsTitle}</h3>
<p>${t.refunds}</p>

<h2>${t.coachTitle}</h2>
<p>${t.coachIntro}</p>
<ul>
  <li>${t.coachShare}</li>
  <li>${t.coachAssign}</li>
  <li>${t.coachDisconnect}</li>
</ul>
<p>${t.coachContractors}</p>

<h2>${t.affiliateTitle}</h2>
<p>${t.affiliate}</p>

<h2>${t.aiTitle}</h2>
<p>${t.ai}</p>

<h2>${t.terminationTitle}</h2>
<p>${t.termination}</p>

<h2>${t.liabilityTitle}</h2>
<p>${t.liabilityIntro}</p>
<ul>
  <li>${t.liabilityMedical}</li>
  <li>${t.liabilityReliance}</li>
  <li>${t.liabilityDamages}</li>
</ul>
<p>${t.liabilityDiscretion}</p>

<h2>${t.lawTitle}</h2>
<p>${t.law}</p>

<hr />

<div class="contact-block">
  <h2 style="margin-top:0">${t.contactTitle}</h2>
  <p>My Perfect Meals</p>
  <p>${t.supportEmail} <a href="mailto:support@myperfectmeals.ai">support@myperfectmeals.ai</a></p>
</div>
`;
}

router.get("/privacy-policy", (_req: Request, res: Response) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.status(200).send(legalShell("Privacy Policy", PRIVACY_BODY));
});

router.get("/terms", (req: Request, res: Response, next: NextFunction) => {
  if (req.query.app === "1") return next(); // in-app page
  const lang = req.acceptsLanguages("en", "es") === "es" ? "es" : "en";
  const t = (lang === "es" ? spanish : english).termsPage;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.vary("Accept-Language");
  res.status(200).send(legalShell("Terms of Service", termsBody(t), { lang, heading: t.title }));
});

router.get("/terms-of-service", (_req: Request, res: Response) => {
  res.redirect(301, "/terms");
});

export default router;
