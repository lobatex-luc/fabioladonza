// Monta o HTML da página do WordPress a partir do index.html do site,
// mantendo a página organizada nos mesmos blocos nomeados que já existem.
import { readFile, access } from "node:fs/promises";
import { join, basename } from "node:path";

export const BASE_URL = "https://drafabioladonza.com.br";
export const PASTA_NOVAS = "/wp-content/uploads/2026/12";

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
  return mapa;
}

// Divide o corpo do site nos blocos da página.
function montarBlocos(html) {
  const estilo = [...html.matchAll(/<style[\s\S]*?<\/style>/gi)].map(m => m[0]).join("\n");
  const dados = [...html.matchAll(/<script type="application\/ld\+json"[\s\S]*?<\/script>/gi)].map(m => m[0]).join("\n");
  const corpo = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)[1];

  const secoes = [...corpo.matchAll(/<section[\s\S]*?<\/section>/gi)].map(m => m[0]);
  const cabecalho = corpo.slice(0, corpo.search(/<section[\s\S]*?<\/section>/i)).trim();
  const restoFinal = corpo.slice(corpo.lastIndexOf("</main>") + "</main>".length).trim();
  const scripts = [...restoFinal.matchAll(/<script[\s\S]*?<\/script>/gi)].map(m => m[0]).join("\n");
  const rodape = restoFinal.replace(/<script[\s\S]*?<\/script>/gi, "").trim();

  const blocos = [
    { nome: "Estilos da página", html: [estilo, dados].filter(Boolean).join("\n") },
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

  const reescrever = texto =>
    texto.replace(/\b(src|poster|href)="([^"]*)"/g, (todo, atributo, valor) => {
      if (!valor || /^(https?:|#|tel:|mailto:|data:|\/\/)/i.test(valor)) return todo;
      const caminho = decodeURIComponent(valor.split("?")[0]);
      if (mapa.has(caminho)) return `${atributo}="${mapa.get(caminho)}"`;
      midiasParaEnviar.add(caminho);
      return `${atributo}="${BASE_URL}${PASTA_NOVAS}/${basename(caminho)}"`;
    });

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
