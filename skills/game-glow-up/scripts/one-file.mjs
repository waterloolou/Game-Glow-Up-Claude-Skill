// Packs a browser game into one HTML file that opens with a double click.
//   npm i esbuild three      node one-file.mjs game/index.html game.html
// Bundles <script type="module" src>, inline modules and linked css, and embeds pictures, sounds and models that are imported or named in the code.
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";
const [src, out] = process.argv.slice(2);
if (!out) {
  console.log("node one-file.mjs <index.html> <result.html>");
  process.exit(1);
}
const dir = path.dirname(path.resolve(src));
let html = fs.readFileSync(src, "utf8");
const MIME = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    svg: "image/svg+xml",
    glb: "model/gltf-binary",
    mp3: "audio/mpeg",
    ogg: "audio/ogg",
    wav: "audio/wav",
    hdr: "application/octet-stream",
  },
  embedded = [];
const embed = (t) =>
  t.replace(
    /(["'`])((?:\.{0,2}\/)?[\w\-./ ]+\.(png|jpe?g|webp|svg|glb|mp3|ogg|wav|hdr))\1/g,
    (all, q, f, ext) => {
      const p = path.join(dir, f);
      if (!p.startsWith(dir + path.sep) || !fs.existsSync(p)) return all;
      embedded.push(f);
      return `${q}data:${MIME[ext]};base64,${fs.readFileSync(p).toString("base64")}${q}`;
    },
  );
const pack = async (opt) =>
  (
    await build({
      bundle: true,
      write: false,
      format: "esm",
      minify: true,
      target: "es2022",
      nodePaths: [path.join(process.cwd(), "node_modules")],
      ...opt,
    })
  ).outputFiles[0].text;
html = html.replace(/<script type="importmap">[\s\S]*?<\/script>/, "");
for (const m of [...html.matchAll(/<script type="module"([^>]*)>([\s\S]*?)<\/script>/g)]) {
  const s = m[1].match(/src="([^"]+)"/);
  const js = embed(
    await pack(s ? { entryPoints: [path.join(dir, s[1])] } : { stdin: { contents: m[2], resolveDir: dir } }),
  ).replaceAll("</script", "<\\/script");
  html = html.replace(m[0], () => `<script type="module">${js}</script>`);
}
for (const m of [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g)])
  if (!/^https?:/.test(m[1]))
    html = html.replace(m[0], () => `<style>${fs.readFileSync(path.join(dir, m[1]), "utf8")}</style>`);
html = embed(html);
fs.writeFileSync(out, html);
const left = [...html.matchAll(/(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1]);
console.log(
  `${out}: ${(html.length / 1e6).toFixed(1)} MB, ${new Set(embedded).size} files embedded${left.length ? "\nStill needs the internet: " + left.join(", ") : ""}`,
);
