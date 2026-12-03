// Publica a página "agendamento" no WordPress pela API REST.
//
// Antes de rodar, crie wordpress/.env (veja .env.exemplo) com:
//   WP_URL=https://drafabioladonza.com.br
//   WP_USER=seu-login
//   WP_APP_PASSWORD=xxxx xxxx xxxx xxxx xxxx xxxx
//
// Uso: bun scripts/wordpress/publicar.mjs [--teste]
//   --teste  só confere o acesso, sem enviar mídia nem alterar a página.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join, basename, extname } from "node:path";
import { gerarConteudo, BASE_URL } from "./lib.mjs";

const raiz = process.cwd();
const teste = process.argv.includes("--teste");

// --- credenciais -----------------------------------------------------------
const env = { ...process.env };
try {
  const texto = await readFile(join(raiz, "wordpress/.env"), "utf8");
  for (const linha of texto.split(/\r?\n/)) {
    const m = linha.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/i);
    if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch {}

const WP_URL = (env.WP_URL || BASE_URL).replace(/\/+$/, "");
const auth = env.WP_USER && env.WP_APP_PASSWORD
  ? "Basic " + Buffer.from(`${env.WP_USER}:${env.WP_APP_PASSWORD}`).toString("base64")
  : null;

if (!auth) {
  console.error("Faltam credenciais. Crie wordpress/.env com WP_USER e WP_APP_PASSWORD (veja .env.exemplo).");
  process.exit(1);
}

const api = async (rota, init = {}) => {
  const resposta = await fetch(`${WP_URL}/wp-json${rota}`, {
    ...init,
    headers: { Authorization: auth, ...(init.headers || {}) },
  });
  const corpo = await resposta.text();
  let dados;
  try { dados = JSON.parse(corpo); } catch { dados = corpo; }
  if (!resposta.ok) {
    const erro = new Error(`${rota} -> HTTP ${resposta.status}: ${typeof dados === "string" ? dados.slice(0, 300) : dados.message || JSON.stringify(dados).slice(0, 300)}`);
    erro.status = resposta.status;
    throw erro;
  }
  return dados;
};

// --- página ----------------------------------------------------------------
const paginas = await api("/wp/v2/pages?slug=agendamento&context=edit&status=any");
if (!Array.isArray(paginas) || !paginas.length) {
  console.error("Página com slug 'agendamento' não encontrada (ou a API REST está bloqueada).");
  process.exit(1);
}
const pagina = paginas[0];
console.log(`página encontrada: #${pagina.id} "${pagina.title?.raw ?? ""}" (${pagina.status}, modelo ${pagina.template || "-"})`);

if (teste) {
  const { conteudo } = await gerarConteudo(new Map(), raiz);
  console.log(`acesso OK. Conteúdo pronto com ${conteudo.length} caracteres. Nada foi alterado.`);
  process.exit(0);
}

// --- backup do que está no ar ---------------------------------------------
const anterior = pagina.content?.raw ?? "";
const carimbo = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
const arquivoBackup = join(raiz, "backups", carimbo, "agendamento-wordpress-antes.json");
await mkdir(join(raiz, "backups", carimbo), { recursive: true });
await writeFile(arquivoBackup, JSON.stringify({ ...pagina, content: anterior }, null, 2), "utf8");
console.log(`backup do conteúdo atual: ${arquivoBackup}`);

// --- mídias ----------------------------------------------------------------
const tipos = { ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".mp4": "video/mp4", ".mov": "video/quicktime" };

const buscarNaBiblioteca = async nome => {
  const achados = await api(`/wp/v2/media?search=${encodeURIComponent(nome)}&per_page=100&_fields=id,source_url`);
  return achados.find(m => decodeURIComponent(basename(m.source_url)) === nome)?.source_url || null;
};

const { midiasParaEnviar, ignoradas, conteudo: previsto } = await gerarConteudo(new Map(), raiz);
const mapaEnviadas = new Map();

for (const caminho of midiasParaEnviar) {
  const nome = basename(caminho);
  const existente = await buscarNaBiblioteca(nome);
  if (existente) {
    console.log(`já está na biblioteca: ${nome}`);
    mapaEnviadas.set(caminho, existente);
    continue;
  }
  const bytes = await readFile(join(raiz, caminho));
  try {
    const enviada = await api("/wp/v2/media", {
      method: "POST",
      headers: {
        "Content-Type": tipos[extname(nome).toLowerCase()] || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${nome}"`,
      },
      body: bytes,
    });
    console.log(`enviada: ${nome} -> ${enviada.source_url}`);
    mapaEnviadas.set(caminho, enviada.source_url);
  } catch (erro) {
    console.error(`falhou ao enviar ${nome}: ${erro.message}`);
    process.exit(1);
  }
}

const { conteudo } = await gerarConteudo(mapaEnviadas, raiz);
if (conteudo.length < previsto.length * 0.9) {
  console.error("Conteúdo gerado ficou menor que o esperado; abortando para não publicar página quebrada.");
  process.exit(1);
}

// --- publicação ------------------------------------------------------------
const atualizada = await api(`/wp/v2/pages/${pagina.id}`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    content: conteudo,
    template: pagina.template || "elementor_canvas",
    status: "publish",
  }),
});
console.log(`publicado: ${atualizada.link} (modificado em ${atualizada.modified})`);
if (ignoradas.length) console.log("referências ignoradas:", ignoradas.join(", "));
