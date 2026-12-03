// Converte para WebP as imagens raster usadas pelo index.html, no tamanho em que
// aparecem na tela, e atualiza as referências da página.
// Uso: bun scripts/otimizar-imagens.mjs
import sharp from "sharp";
import { readFileSync, writeFileSync, statSync, unlinkSync, existsSync } from "node:fs";

const html = readFileSync("index.html", "utf8");
const referencias = new Set();
for (const m of html.matchAll(/images\/[^"'()\s]+?\.(?:png|jpe?g|PNG|JPEG)/g)) {
  referencias.add(m[0]);
}

// largura alvo = 2x a largura em que a imagem aparece (telas retina), sem ampliar
function alvo(arquivo) {
  if (/Monograma/i.test(arquivo)) return 320;
  if (/^(resultado|labios|rosto|gluteos)[_-]\d+/i.test(arquivo.split("/").pop())) return 640;
  return 1100;
}

const kb = n => Math.round(n / 1024);
let antes = 0, depois = 0, convertidas = 0;
let pagina = html;

for (const referencia of referencias) {
  const arquivo = decodeURI(referencia);
  const destino = arquivo.replace(/\.[^.]+$/, "") + ".webp";
  const largura = alvo(arquivo);
  if (existsSync(arquivo) && !existsSync(destino)) {
    const out = await sharp(arquivo)
      .rotate()
      .resize({ width: largura, withoutEnlargement: true })
      .webp({ quality: 82, effort: 5 })
      .toFile(destino);
    const tamanho = statSync(arquivo).size;
    const novo = statSync(destino).size;
    antes += tamanho; depois += novo; convertidas++;
    console.log(String(kb(tamanho)).padStart(6) + " KB → " + String(kb(novo)).padStart(4) + " KB  " + out.width + "x" + out.height + "  " + destino);
    unlinkSync(arquivo);
  }
  // sem o WebP correspondente, a referência original continua valendo
  if (!existsSync(destino)) continue;
  // mantém a mesma forma de escrita usada na página (crua ou com %C3%B3)
  for (const forma of new Set([referencia, encodeURI(arquivo), arquivo])) {
    pagina = pagina.split(forma).join(forma.replace(/\.[^.]+$/, ".webp"));
  }
}

if (pagina !== html) {
  writeFileSync("index.html", pagina);
  console.log("referências atualizadas no index.html");
}
if (convertidas) console.log("\n" + convertidas + " imagens: " + kb(antes) + " KB → " + kb(depois) + " KB");
else console.log("nada a converter: todas as imagens já estão em WebP");
