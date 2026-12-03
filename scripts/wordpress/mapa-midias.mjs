// Monta wordpress/midias.json: o endereço, na biblioteca do WordPress, de cada
// arquivo de imagem/vídeo referenciado pelo index.html.
// Uso: bun scripts/wordpress/mapa-midias.mjs
import { readFileSync, writeFileSync } from "node:fs";

const SITE = "https://drafabioladonza.com.br";
const chave = texto =>
  texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\.[^.]+$/, "")
    .replace(/-\d+$/, "");

const midias = [];
for (let pagina = 1; pagina <= 20; pagina += 1) {
  const resposta = await fetch(`${SITE}/wp-json/wp/v2/media?per_page=100&page=${pagina}&orderby=id&order=desc`, {
    headers: { "User-Agent": "fabioladonza-site" },
  });
  if (!resposta.ok) break;
  const lote = await resposta.json();
  if (!Array.isArray(lote) || !lote.length) break;
  midias.push(...lote);
  if (lote.length < 100) break;
}

const porChave = new Map();
for (const item of midias) {
  const url = item.source_url;
  if (!url) continue;
  const nome = decodeURIComponent(url.split("/").pop());
  const k = chave(nome);
  if (!porChave.has(k)) porChave.set(k, []);
  porChave.get(k).push({ url, extensao: (nome.match(/\.[^.]+$/) || [""])[0].toLowerCase() });
}

const html = readFileSync("index.html", "utf8");
const referencias = new Set();
for (const m of html.matchAll(/images\/[^"'()\s]+?\.(?:webp|png|jpe?g|mp4|mov)/gi)) referencias.add(decodeURI(m[0]));

const mapa = {};
const semPar = [];
for (const referencia of [...referencias].sort()) {
  const nome = referencia.split("/").pop();
  const extensao = (nome.match(/\.[^.]+$/) || [""])[0].toLowerCase();
  const candidatos = porChave.get(chave(nome)) || [];
  const escolhido =
    candidatos.find(c => c.extensao === extensao) ||
    candidatos.find(c => [".webp", ".png", ".jpg", ".jpeg"].includes(c.extensao)) ||
    candidatos[0];
  if (escolhido) mapa[referencia] = escolhido.url;
  else semPar.push(referencia);
}

writeFileSync("wordpress/midias.json", JSON.stringify(mapa, null, 2) + "\n");
console.log("biblioteca do WordPress:", midias.length, "mídias");
console.log("referenciadas no site:", referencias.size, "| com endereço:", Object.keys(mapa).length);
if (semPar.length) console.log("sem correspondência:\n  " + semPar.join("\n  "));
