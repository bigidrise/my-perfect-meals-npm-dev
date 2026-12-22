// Preloaded before any application import.
import pg from "pg";
import { accounts, assertNotPublished, connectTestDatabase, database, dbPort } from "./target.mjs";

assertNotPublished();
await (await connectTestDatabase()).end();

const connect = pg.Client.prototype.connect;
pg.Client.prototype.connect = function (...args) {
  const p = this.connectionParameters;
  if (p.host !== "127.0.0.1" || Number(p.port) !== dbPort || p.database !== database) {
    throw new Error("PROCARE_TEST_GUARD: refused a PostgreSQL connection outside the test database");
  }
  return connect.apply(this, args);
};

// Real email goes only to the founder's own test addresses.
const allowed = new Set(Object.values(accounts));
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (url.hostname === "api.resend.com") {
    const body = JSON.parse(String(init?.body ?? (await input.clone?.().text()) ?? "null"));
    const messages = Array.isArray(body) ? body : [body];
    const recipients = messages.flatMap(m => [m?.to, m?.cc, m?.bcc].flat().filter(Boolean));
    if (!recipients.length || !recipients.every(to => allowed.has(String(to).trim().toLowerCase()))) {
      throw new Error("PROCARE_TEST_GUARD: refused email to an address outside the test accounts");
    }
  }
  return realFetch(input, init);
};
console.log("[procare-test] Database and email allowlists installed.");
