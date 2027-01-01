// Takes pictures of a browser game and lists its errors.
//   npm i puppeteer-core
//   node capture.mjs <folder or http address> [--out shots] [--size 1280x720] [--at 2,5] [--keys "w:1500,Space:100"] [--eval "code"] [--page index.html]
// Each number in --at is seconds after loading. --keys presses keys before the pictures. --eval runs once in the page (await works).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
const puppeteer = (
  await import("puppeteer-core").catch(async () => {
    try {
      return await import(pathToFileURL(createRequire(path.resolve("x.js")).resolve("puppeteer-core")));
    } catch {
      throw new Error('Run "npm i puppeteer-core" in your project folder first.');
    }
  })
).default; // also found when this file lives outside the project
const [target, ...rest] = process.argv.slice(2);
if (!target) {
  console.log(
    fs
      .readFileSync(new URL(import.meta.url), "utf8")
      .split("\n")
      .slice(0, 6)
      .join("\n"),
  );
  process.exit(1);
}
const o = { out: "shots", size: "1280x720", at: "2", page: "index.html" };
for (let i = 0; i < rest.length; i += 2) o[rest[i].slice(2)] = rest[i + 1];
const TYPES = {
  html: "text/html",
  js: "text/javascript",
  mjs: "text/javascript",
  css: "text/css",
  json: "application/json",
  png: "image/png",
  jpg: "image/jpeg",
  svg: "image/svg+xml",
  glb: "model/gltf-binary",
  wasm: "application/wasm",
  hdr: "application/octet-stream",
};
let url = target,
  server;
if (!/^https?:/.test(target)) {
  const root = path.resolve(target);
  server = http.createServer((q, r) => {
    if (q.url === "/favicon.ico") {
      r.writeHead(204).end();
      return;
    }
    const f = path.join(root, decodeURIComponent(new URL(q.url, "http://x").pathname));
    if (f !== root && !f.startsWith(root + path.sep)) {
      r.writeHead(403).end();
      return;
    }
    fs.readFile(f, (e, d) => {
      if (e) r.writeHead(404).end();
      else
        r.writeHead(200, { "content-type": TYPES[f.split(".").pop()] || "application/octet-stream" }).end(d);
    });
  });
  await new Promise((k) => server.listen(0, "127.0.0.1", k));
  url = `http://127.0.0.1:${server.address().port}/${o.page}`;
}
const guess = [
  process.env.CHROME_PATH,
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
].find((p) => p && fs.existsSync(p));
if (!guess) throw new Error("Chrome not found. Set CHROME_PATH.");
const [width, height] = o.size.split("x").map(Number),
  b = await puppeteer.launch({
    executablePath: guess,
    headless: true,
    protocolTimeout: 600000,
    args: [
      "--no-sandbox",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
      "--mute-audio",
    ],
  }),
  p = await b.newPage();
await p.setViewport({ width, height });
const errors = [];
p.on("console", (m) => {
  if (["error", "warn"].includes(m.type()) && !m.text().includes("GL Driver Message"))
    errors.push(`${m.type()}: ${m.text()}`);
});
p.on("pageerror", (e) => errors.push("page error: " + e.message));
p.on("requestfailed", (r) => errors.push("missing: " + r.url()));
let failed = false;
try {
  fs.mkdirSync(o.out, { recursive: true });
  await p.goto(url, { waitUntil: "load", timeout: 300000 });
  const t0 = Date.now();
  if (o.eval) {
    const v = await p.evaluate(`(async()=>{${o.eval}})()`);
    if (v !== undefined) console.log("eval:", JSON.stringify(v));
  }
  if (o.keys)
    for (const k of o.keys.split(",")) {
      const [key, ms = 80] = k.split(":");
      await p.keyboard.down(key);
      await new Promise((r) => setTimeout(r, +ms));
      await p.keyboard.up(key);
    }
  for (const s of o.at.split(",")) {
    await new Promise((r) => setTimeout(r, Math.max(0, +s * 1000 - (Date.now() - t0))));
    const f = path.join(o.out, `shot-${s}.png`);
    await p.screenshot({ path: f });
    console.log("picture", f);
  }
} catch (e) {
  failed = true;
  console.log("failed:", e.message);
}
console.log(errors.length ? [...new Set(errors)].join("\n") : "no console errors");
console.log("Note: this uses a software renderer. Judge the picture here, not the frame rate.");
await b.close();
server?.close();
process.exit(failed || errors.some((e) => /^(error|page)/.test(e)) ? 1 : 0);
