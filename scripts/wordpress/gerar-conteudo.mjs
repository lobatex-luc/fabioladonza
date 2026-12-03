// Gera o conteúdo da página do WordPress a partir do index.html do site.
// Uso: bun scripts/wordpress/gerar-conteudo.mjs [arquivo-de-saida]
// As mídias que já existem na biblioteca vêm do backup de 2026-11-26; as novas
// (Mentoria VIP) apontam para /wp-content/uploads/2026/12/ — ajuste se subir em outro mês.
import { writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { gerarConteudo } from "./lib.mjs";

const raiz = process.cwd();
const saida = process.argv[2] || "wordpress/agendamento-conteudo.html";

const { conteudo, blocos, midiasParaEnviar, ignoradas } = await gerarConteudo(new Map(), raiz);

await mkdir(dirname(join(raiz, saida)), { recursive: true });
await writeFile(join(raiz, saida), conteudo, "utf8");

console.log(`conteúdo gerado: ${saida} (${conteudo.length} caracteres)`);
console.log(`blocos (${blocos.length}): ${blocos.join(" | ")}`);
console.log(`seções: ${(conteudo.match(/<section[^>]*id="/g) || []).length}`);
console.log(`cards de tratamento: ${(conteudo.match(/class="treatment-card/g) || []).length}`);
console.log(`links relativos que sobraram: ${(conteudo.match(/(?:src|poster)="(?!https?:|data:)/g) || []).length}`);
console.log(`mídias a enviar (${midiasParaEnviar.length}):`);
for (const caminho of midiasParaEnviar) console.log("  -", caminho);
if (ignoradas.length) console.log("ignoradas por não existirem no repositório:", ignoradas.join(", "));
