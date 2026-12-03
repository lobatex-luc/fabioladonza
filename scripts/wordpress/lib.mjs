// Monta o HTML da página do WordPress a partir do index.html do site,
// mantendo a página organizada nos mesmos blocos nomeados que já existem.
import { readFile, access } from "node:fs/promises";
import { join, basename } from "node:path";

export const BASE_URL = "https://drafabioladonza.com.br";
export const PASTA_NOVAS = "/wp-content/uploads/2026/12";
export const PASTA_ANTIGAS = "/wp-content/uploads/2026/11";

// O tema Hello Elementor limita .site-header e .site-footer a 1140px; no site estatico
// essas faixas ocupam a tela toda, entao a versao do WordPress desfaz a limitacao.
const CSS_WORDPRESS = `
/* Ajustes exclusivos do WordPress: largura total do cabeçalho e do rodapé. */
body .site-header:not(.dynamic-header),
body .site-footer:not(.dynamic-footer){max-width:none;margin-inline:0;padding-left:0;padding-right:0}`;

const NOMES_SECOES = {
  inicio: "Apresentação",
  sobre: "Sobre nós",
  galeria: "Nosso espaço",
  tratamentos: "Tratamentos",
  resultados: "Nossos resultados",
  mentoria: "Mentoria VIP",
  diferenciais: "Diferenciais",
  depoimentos: "Depoimentos",
  duvidas: "Dúvidas frequentes",
  localizacao: "Localização",
  agendar: "Agendar avaliação",
};

export async function carregarMapaMidias(raiz = process.cwd()) {
  const backup = JSON.parse(
    await readFile(join(raiz, "backups/2026-11-26/agendamento-wordpress.json"), "utf8")
  );
  const mapa = new Map();
  for (const midia of backup.midias || []) {
    if (midia?.arquivo && midia?.url) mapa.set(midia.arquivo, midia.url);
  }
  // Endereços atuais da biblioteca (scripts/wordpress/mapa-midias.mjs).
  try {
    const atuais = JSON.parse(await readFile(join(raiz, "wordpress/midias.json"), "utf8"));
    for (const [arquivo, url] of Object.entries(atuais)) mapa.set(arquivo, url);
  } catch {
    // Sem o arquivo, ficam só os endereços do backup.
  }
  return mapa;
}

// Divide o corpo do site nos blocos da página.
function montarBlocos(html) {
  const estilo = [...html.matchAll(/<style[\s\S]*?<\/style>/gi)].map(m => m[0]).join("\n");
  const dados = [...html.matchAll(/<script type="application\/ld\+json"[\s\S]*?<\/script>/gi)].map(m => m[0]).join("\n");
  const corpo = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)[1];

  const secoes = [...corpo.matchAll(/<section[\s\S]*?<\/section>/gi)].map(m => m[0]);
  const corte = corpo.search(/<section[\s\S]*?<\/section>/i);
  const cabecalho = corpo.slice(0, corte).trim();
  const cauda = corpo.slice(corpo.lastIndexOf("</main>") + "</main>".length).trim();
  const scripts = [...cauda.matchAll(/<script[\s\S]*?<\/script>/gi)].map(m => m[0]).join("\n");
  const rodape = cauda.replace(/<script[\s\S]*?<\/script>/gi, "").trim();

  const blocos = [
    { nome: "Estilos da página", html: [estilo, `<style>${CSS_WORDPRESS}\n</style>`, dados].filter(Boolean).join("\n") },
    { nome: "Cabeçalho e navegação", html: cabecalho },
  ];
  for (const secao of secoes) {
    const id = secao.match(/<section[^>]*id="([^"]+)"/i)?.[1];
    blocos.push({ nome: NOMES_SECOES[id] || id || "Seção", html: secao });
  }
  if (rodape) blocos.push({ nome: "Rodapé e WhatsApp", html: "</main>\n" + rodape });
  if (scripts) blocos.push({ nome: "Interações e dados da clínica", html: scripts });
  return blocos;
}

export async function gerarConteudo(mapaExtra = new Map(), raiz = process.cwd()) {
  const mapa = await carregarMapaMidias(raiz);
  for (const [caminho, url] of mapaExtra) mapa.set(caminho, url);

  const html = await readFile(join(raiz, "index.html"), "utf8");
  const midiasParaEnviar = new Set();
  const ignoradas = [];

  // caminho relativo a images/ -> URL publicada no WordPress
  const nomes = new Map();
  for (const [arquivo, url] of mapa) {
    if (arquivo.startsWith("images/")) nomes.set(arquivo.slice("images/".length), url);
  }

  const resolver = caminho => {
    if (mapa.has(caminho)) return mapa.get(caminho);
    // A mesma mídia já publicada com outro formato (antes das imagens em WebP) continua valendo.
    const semExtensao = caminho.replace(/\.[^.]+$/, "");
    for (const extensao of [".webp", ".png", ".jpg", ".jpeg", ".MOV", ".mp4"]) {
      const alternativa = semExtensao + extensao;
      if (alternativa !== caminho && mapa.has(alternativa)) return mapa.get(alternativa);
    }
    midiasParaEnviar.add(caminho);
    return `${BASE_URL}${PASTA_NOVAS}/${basename(caminho)}`;
  };

  const mapaJS = JSON.stringify(Object.fromEntries(nomes));

  const reescrever = texto =>
    texto
      .replace(/\b(src|poster|href)="([^"]*)"/g, (todo, atributo, valor) => {
        if (!valor || /^(https?:|#|tel:|mailto:|data:|\/\/)/i.test(valor)) return todo;
        return `${atributo}="${resolver(decodeURIComponent(valor.split("?")[0]))}"`;
      })
      .replace(/url\(\s*(["']?)([^"'()]+)\1\s*\)/g, (todo, aspas, valor) => {
        if (/^(https?:|data:|\/\/)/i.test(valor)) return todo;
        return `url("${resolver(decodeURIComponent(valor.split("?")[0]))}")`;
      })
      // Os scripts montam caminhos com 'images/...', que não existem no WordPress.
      .replace(
        "const srcFor = path => 'images/' + encodeURIComponent(path);",
        `const WP_MEDIA = ${mapaJS};\n    const srcFor = path => WP_MEDIA[path] || '${BASE_URL}${PASTA_ANTIGAS}/' + encodeURIComponent(path);`
      )
      .replace(
        "url: 'images/mentoria/' + encodeURIComponent(name)",
        `url: (${mapaJS})['mentoria/' + name] || '${BASE_URL}${PASTA_NOVAS}/' + encodeURIComponent(name)`
      );

  const blocos = montarBlocos(html).map(bloco => ({
    nome: bloco.nome,
    html: reescrever(bloco.html.replace(/\r\n/g, "\n")),
  }));

  for (const caminho of [...midiasParaEnviar]) {
    try {
      await access(join(raiz, caminho));
    } catch {
      ignoradas.push(caminho);
      midiasParaEnviar.delete(caminho);
    }
  }

  const conteudo = blocos
    .map(b => `<!-- wp:html {"metadata":{"name":"${b.nome}"}} -->\n${b.html}\n<!-- /wp:html -->`)
    .join("\n\n");

  return {
    conteudo,
    blocos: blocos.map(b => b.nome),
    midiasParaEnviar: [...midiasParaEnviar].sort(),
    ignoradas,
  };
}
