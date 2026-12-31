import express from "express";
import http from "node:http";
import router from "../routes/legal-pages";

let server: http.Server;
let base: string;
beforeAll(done => {
  const app = express();
  app.use(router);
  app.use((_req, res) => { res.send("in-app"); });
  server = app.listen(0, () => { base = `http://127.0.0.1:${(server.address() as any).port}`; done(); });
});
afterAll(done => { server.close(done); });
const get = (path: string, language = "en") => new Promise<string>(resolve => {
  http.get(base + path, { headers: { "accept-language": language } }, res => {
    let body = ""; res.on("data", c => body += c); res.on("end", () => resolve(body));
  });
});

test("the plain Terms copy stays readable, in the browser's language, in orange", async () => {
  const english = await get("/terms?plain=1");
  expect(english).toContain("Always consult a licensed medical professional");
  expect(english).toContain("Basic, Premium, Ultimate");
  expect(english).not.toContain("#84cc16");
  expect(english).toContain('<a href="/">&larr; Back</a>');
  const spanish = await get("/terms?plain=1", "es-MX,es;q=0.9");
  expect(spanish).toContain('<html lang="es">');
  expect(spanish).toContain("No es asesoramiento médico");
  expect(spanish).not.toContain("undefined");
});

test("/terms always goes to the in-app page, signed in or not", async () => {
  expect(await get("/terms")).toBe("in-app");
  expect(await get("/terms?app=1")).toBe("in-app");
});
