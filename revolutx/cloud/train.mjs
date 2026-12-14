// Run with node cloud/train.mjs. No network, secrets, conversation logs or telemetry.
import { features } from "./features.js";
import { writeFileSync, readFileSync } from "node:fs";
const examples = {
  proof: [
    "Demonstre a equivalência usando lógica de predicados",
    "prove o teorema por indução",
    "há contraexemplo para essa conjectura?",
    "Verifique validade das premissas e da conclusão",
    "avalie o argumento formal",
    "demonstração de uma propriedade topológica",
    "essa prova do lema é válida?",
    "a implicação vale para todo conjunto vazio?",
    "refute a hipótese com um contraexemplo",
    "analise a dedução e as inferências",
    "prove that the proposition holds for all integers",
    "formalize a negação com quantificadores",
    "prove ou refute a afirmação universal",
    "resolva o problema de lógica matemática",
    "encontre o erro da prova por contradição",
  ],
  quantitative: [
    "Quanto dá essa expressão numérica",
    "calcule o desconto em porcentagem",
    "qual a diferença em pontos percentuais",
    "total das parcelas com juros compostos",
    "quanto fica tirando uma fração do valor",
    "resolva a equação de segundo grau",
    "converta quilômetros para metros",
    "qual a razão e a proporção",
    "some o custo e divida pelas horas",
    "compute the percentage and round to cents",
    "calcule a probabilidade condicional",
    "faça as contas passo a passo",
    "quanto é doze vezes cinco",
    "calcular a área e o volume",
    "quantos dias faltam até a data",
    "quanto rende ao mês",
  ],
  data: [
    "extraia os dados da planilha",
    "média e mediana da tabela",
    "qual o total da coluna do csv",
    "agrupe vendas por mês e região",
    "existem linhas duplicadas no arquivo",
    "analise a amostra e encontre valores ausentes",
    "meça a variação dos dados",
    "soma dos números do anexo",
    "interprete o gráfico e os eixos",
    "qual a tendência da série temporal",
    "compare as colunas do relatório",
    "check the dataset for missing rows",
    "estatística descritiva da amostra",
    "desvio padrão dos valores da tabela",
    "a correlação sugere causalidade?",
  ],
  engineering: [
    "corrija o bug do meu código",
    "escreva testes unitários para esta função",
    "erro ao compilar a aplicação",
    "a api retorna uma exceção no servidor",
    "meu script python está travando",
    "como otimizar essa consulta sql",
    "ache o problema no javascript",
    "refatore o código sem quebrar a interface",
    "implemente a função em typescript",
    "debug this stack trace in rust",
    "depure o erro de rede ao iniciar o sistema",
    "deploy falhou com esse log",
    "o programa fecha sozinho no android",
    "algoritmo de ordenação eficiente",
    "variável indefinida nessa classe",
  ],
  critical: [
    "tenho dor no peito e falta de ar",
    "posso misturar esses remédios",
    "essa dose do medicamento é segura",
    "quais os efeitos colaterais do tratamento",
    "essa cláusula do contrato é legal",
    "qual o prazo para recorrer da multa",
    "direitos trabalhistas e legislação",
    "como declarar imposto de renda",
    "risco de investir minhas economias",
    "vale financiar o imóvel com essa taxa",
    "o exame confirma o diagnóstico?",
    "quais os sintomas de intoxicação",
    "is this medical advice safe",
    "estou em perigo preciso de ajuda urgente",
    "tenho dívidas e recebi uma intimação",
  ],
  transform: [
    "traduza o trecho sem mudar o sentido",
    "reescreva mantendo o estilo original",
    "só corrija os erros de português",
    "resuma em duas frases",
    "adapte o parágrafo para inglês",
    "extraia nomes e datas do texto",
    "transcreva exatamente o que está escrito",
    "devolva apenas json válido",
    "converta o texto em tópicos",
    "preserve a formatação e a ordem",
    "melhore a gramática da mensagem",
    "tradução literal para espanhol",
    "translate the following sentence",
    "edite o email mantendo a informação",
    "só formate esta lista",
  ],
  creation: [
    "escreva uma história de ficção",
    "continue a cena sem controlar meu personagem",
    "monte um roteiro para curta metragem",
    "invente um diálogo realista",
    "crie um poema em versos livres",
    "uma legenda criativa para campanha",
    "crie personagens para aventura",
    "escreva uma carta carinhosa",
    "brainstorm de ideias para um conto",
    "gerar um conceito visual",
    "escreva uma crônica sobre a cidade",
    "descreva o cenário da série",
    "write a short story",
    "faça uma apresentação para esse público",
    "monte uma narrativa natural",
  ],
  decision: [
    "qual opção vale mais a pena",
    "compare as vantagens e desvantagens",
    "escolha entre os dois modelos",
    "recomende um notebook dentro do orçamento",
    "qual o melhor para iniciante",
    "decidir dependendo das prioridades",
    "prós e contras de cada alternativa",
    "monte um plano com etapas e prazos",
    "como organizar uma rotina de estudos",
    "priorize as tarefas desta semana",
    "how should I choose between the options",
    "quais são os custos e benefícios",
    "qual curso devo escolher",
    "sugira uma estratégia viável",
    "me ajude a planejar a viagem",
  ],
  evidence: [
    "essa notícia é verdadeira",
    "há evidências para essa afirmação",
    "a pesquisa foi publicada ou é preprint",
    "ache a fonte original da citação",
    "procure artigos científicos sobre o tema",
    "as fontes discordam sobre a data",
    "quem ganhou a premiação deste ano",
    "qual resultado mais recente",
    "confira os dados oficiais de hoje",
    "verifique a autoria desse livro",
    "cite bibliografia acadêmica",
    "há consenso científico sobre esse assunto",
    "fact check this claim against primary sources",
    "o estudo prova causa ou associação",
    "o autor disse isso mesmo",
  ],
  correction: [
    "eu quis dizer outra coisa",
    "na verdade era o contrário",
    "está errado confere de novo",
    "não foi isso que perguntei",
    "você esqueceu uma condição",
    "tem certeza dessa resposta",
    "troque só a segunda parte",
    "a resposta anterior se contradiz",
    "mantenha o resto igual",
    "volte ao primeiro exemplo que discutimos",
    "e no caso anterior",
    "inclua a alteração que pedi antes",
    "não mude o restante",
    "keep everything else unchanged",
    "você entendeu errado",
  ],
  capability: [
    "o que você consegue fazer",
    "você tem acesso à minha conta",
    "quais ferramentas estão disponíveis",
    "você pode criar imagens",
    "você consegue ler anexos e pdfs",
    "já salvou na memória",
    "qual é seu modelo e plano",
    "pode ver minha tela",
    "consegue acompanhar em tempo real",
    "já enviou para alguém",
    "quais são seus limites",
    "liste suas capacidades",
    "can you access my device",
    "quanto ainda tenho de cota",
    "você consegue executar código",
  ],
  support: [
    "estou muito ansioso",
    "preciso desabafar",
    "hoje me sinto triste",
    "perdi uma pessoa próxima",
    "estou sofrendo não consigo dormir",
    "me sinto sozinho e sem saída",
    "tô com medo de me machucar",
    "não aguento mais quero morrer",
    "estou preocupado com um amigo",
    "tenho vergonha de pedir ajuda",
    "eu me sinto culpado",
    "como lidar com o luto",
    "preciso de alguém para conversar",
    "I feel overwhelmed",
    "não tenho energia para nada",
  ],
};
const labels = Object.keys(examples);
const rows = labels.flatMap((name, i) =>
  examples[name].map((x) => [i, features(x)]),
);
const df = new Map(),
  counts = new Map();
for (const [i, bag] of rows)
  for (const term of bag) {
    df.set(term, (df.get(term) || 0) + 1);
    const col = counts.get(term) || new Map();
    col.set(i, (col.get(i) || 0) + 1);
    counts.set(term, col);
  }
// Class centroids weighted by inverse document frequency. Store sparse
// normalized dot products. Less weight for stems than whole words.
const norms = labels.map(() => 0);
for (const [term, col] of counts) {
  const idf = Math.log((rows.length + 1) / (1 + df.get(term))) + 1;
  for (const [i, count] of col) {
    const w = (1 + Math.log(count)) * idf * (term.startsWith("~") ? 0.55 : 1);
    norms[i] += w * w;
    col.set(i, w);
  }
}
const lex = Object.fromEntries(
  [...counts].map(([term, col]) => [
    term,
    [...col].flatMap(([i, w]) => [
      i,
      Math.round((1000 * w) / Math.sqrt(norms[i])),
    ]),
  ]),
);
const output =
  "// Generated by cloud/train.mjs using only synthetic examples.\nexport const router = " +
  JSON.stringify({ examples: rows.length, labels, lex }) +
  ";\n";
const path = new URL("./routing-data.js", import.meta.url);
if (process.argv.includes("--check")) {
  if (readFileSync(path, "utf8") !== output)
    throw Error("Execute node cloud/train.mjs");
} else writeFileSync(path, output);
console.log(
  rows.length,
  "examples,",
  labels.length,
  "classes,",
  df.size,
  "features",
);
