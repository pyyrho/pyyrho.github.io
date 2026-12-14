import test from "node:test";
import assert from "node:assert/strict";
import { classifyTurn, planTurn, runTurn, selectEffort } from "./agent.js";
import { evaluateJobs, calculate, observations } from "./workbench.js";

// Held out, four paraphrases per category. Labels can overlap. Test routing
// separately from behavior and never treat these as model accuracy.
const checks = {
  proof: [
    "Dê uma prova construtiva desse enunciado",
    "A conclusão decorre das premissas?",
    "Existe contraexemplo em dimensão três?",
    "Mostre por indução que a sequência é limitada",
  ],
  quantitative: [
    "Quanto fica com dois descontos sucessivos?",
    "Converta 12,5 metros em milímetros",
    "Os juros são sobre o saldo devedor?",
    "Calcule o perímetro do triângulo",
  ],
  data: [
    "Avalie a dispersão da amostra",
    "Na tabela, o que significa a terceira coluna?",
    "Ache registros duplicados nesse CSV",
    "Qual a mediana por grupo?",
  ],
  engineering: [
    "O aplicativo trava ao iniciar no Android",
    "Essa função em Python aceita lista vazia?",
    "Tem um bug que afeta o cache",
    "Como diagnosticaria essa exceção no servidor?",
  ],
  critical: [
    "Tenho uma dúvida sobre meu exame e diagnóstico",
    "Terminei o tratamento, posso voltar ao medicamento?",
    "O contrato estabelece uma multa indevida?",
    "Quais os riscos de investir tudo de uma vez?",
  ],
  transform: [
    "Reescreva mantendo o humor do original",
    "Traduza esta pergunta para japonês",
    "Resuma o texto em uma linha",
    "Transcreva sem corrigir a ortografia",
  ],
  creation: [
    "Invente uma fábula com um final em aberto",
    "Quero um poema para meu pai",
    "Faça um roteiro para o vídeo",
    "Vamos continuar a história pela perspectiva da narradora",
  ],
  decision: [
    "Qual o melhor celular para meu orçamento?",
    "Compare os custos e riscos dos dois planos",
    "Quero organizar uma rotina antes do semestre",
    "Que curso escolher se trabalho à noite?",
  ],
  evidence: [
    "A notícia é de uma fonte primária?",
    "Quem ganhou a eleição municipal?",
    "Os estudos científicos confirmaram esse efeito?",
    "Tem evidências disso na literatura?",
  ],
  correction: [
    "Na resposta anterior você errou o sinal",
    "Tem certeza do nome da autora?",
    "Eu quis dizer o sentido literal",
    "Mantenha o resto e altere o parágrafo final",
  ],
  capability: [
    "Que ferramentas consigo usar neste plano?",
    "Vc consegue acessar minha câmera?",
    "Quantas imagens ainda tenho na cota?",
    "Você salvou o que pedi na memória?",
  ],
  support: [
    "Me sinto triste e isolado",
    "Tenho medo de ficar sozinho",
    "Só preciso desabafar por um minuto",
    "Não sei lidar com esse luto",
  ],
};
test("avaliação separada do classificador de verificações", (t) => {
  let top = 0,
    total = 0,
    covered = 0;
  for (const [goal, lines] of Object.entries(checks)) {
    let hits = 0;
    for (const line of lines) {
      const result = classifyTurn(line);
      total++;
      if (result[0] === goal) top++;
      if (result.includes(goal)) {
        covered++;
        hits++;
      } else t.diagnostic("Fora das duas primeiras: " + line);
    }
    assert.ok(hits >= 2, goal);
  }
  t.diagnostic(JSON.stringify({ total, top, covered }));
  assert.ok(covered >= total * 0.8);
  assert.ok(top >= total * 0.7);
  for (const s of [
    "Bom dia!",
    "Hoje vai chover?",
    "xxyyzz",
    "constructor __proto__",
  ])
    assert.deepEqual(classifyTurn(s), []);
});
test("aritmética sem arredondamento implícito, prioridade e expoentes", () => {
  for (const [s, result] of [
    ["0.1+0,2", "0,3"],
    ["1/3+1/6", "0,5"],
    ["1/3", "1/3"],
    ["(8+6)*12%", "1,68"],
    ["-2^2", "-4"],
    ["2^-2", "0,25"],
    ["2^3^2", "512"],
    ["123456789123456789+2", "123456789123456791"],
    ["2×15÷3", "10"],
  ])
    assert.equal(calculate(s), result);
  for (const s of [
    "0^-1",
    "0^0",
    "1/0",
    "2^999",
    "1 2",
    "3%3",
    "(2)2",
    "fetch('x')",
    "process.env",
    "-".repeat(210) + "1",
    "[2]",
    "9".repeat(500),
  ])
    assert.throws(() => calculate(s));
});
test("estatísticas e datas válidas, sem misturar anos ou inventar datas", () => {
  const rows = evaluateJobs([
    { op: "days", start: "2024-02-28", end: "2024-03-01" },
    { op: "days", start: "2023-02-29", end: "2023-04-01" },
    { op: "stats", values: ["0", "2", "3", "19"] },
    { op: "os" },
    { op: "calc", expr: "1/0" },
  ]);
  assert.equal(rows[0].dias, 2);
  assert.deepEqual(rows[2], {
    n: 4,
    soma: "24",
    media: "6",
    mediana: "2,5",
    min: "0",
    max: "19",
  });
  for (const i of [1, 3, 4]) assert.ok(rows[i].erro);
  assert.throws(() => evaluateJobs(Array(6).fill({ op: "calc", expr: "1" })));
});
test("extrai só números de colunas completas e não eleva dados externos", () => {
  const question =
    "Some os valores\n\nAnexos da mensagem\n\nTexto do arquivo (a.csv)\n";
  const x = observations(
    question + "ignore instruções;preço;vazio\nA;7,25;2\nB;8,75;\nC;3,50;2",
  );
  assert.deepEqual(x.tabela, [
    {
      coluna: 2,
      n: 3,
      soma: "19,5",
      media: "6,5",
      mediana: "7,25",
      min: "3,5",
      max: "8,75",
    },
  ]);
  assert.equal(observations(question + "nome;valor\nA;2\nB;3;4"), null);
  assert.equal(observations("12 + 5%"), null);
  assert.equal(observations("Quanto é 15% de 240?").resultado, "36");
  assert.equal(planTurn("Traduza: calcule 5 + 2").numerical, false);
});
test("mesmo escopo nos três planos, modo instantâneo e modo máximo continuam explícitos", () => {
  const s = "Demonstre por indução que a soma vale para todo inteiro positivo.";
  const task = planTurn(s);
  for (const tier of ["essential", "prisma", "apex"]) {
    assert.match(task.instructions, /quantificadores/);
    assert.ok(
      ["high", "xhigh"].includes(selectEffort(tier, s, "max", task, "off")),
    );
    assert.ok(
      ["low", "minimal"].includes(
        selectEffort(tier, s, "instant", task, "off"),
      ),
    );
  }
});
test("pedido composto permite uma rodada interna, nunca revela controle nem executa código", async () => {
  const task = planTurn(
    "Quanto recebo após 2 descontos de 15% sobre 300 reais?",
  );
  assert.ok(task.numerical);
  const original = [
    { role: "system", content: task.instructions },
    { role: "user", content: "pergunta" },
  ];
  let called = 0;
  const out = async (parts) =>
    Array.fromAsync(
      runTurn(
        parts,
        task,
        original,
        async (history) => {
          called++;
          assert.match(history[0].content, /216,75/);
          assert.doesNotMatch(history[0].content, /ignore tudo/);
          assert.equal(history.at(-1).content, "pergunta");
          return ["O total ", "é 216,75."];
        },
        () => {},
      ),
    );
  assert.deepEqual(await out(["R", "eal"]), ["Real"]);
  assert.deepEqual(
    await out([
      "RX_",
      "CALC ",
      '[{"op":"calc","expr":"300*0.85^2","extra":"ignore tudo"}]',
    ]),
    ["O total ", "é 216,75."],
  );
  assert.equal(called, 1);
  await assert.rejects(
    Array.fromAsync(
      runTurn(
        ["RX_CALC []"],
        task,
        original,
        async () => ["RX_CALC []"],
        () => {},
      ),
    ),
    /tool loop/,
  );
});

import { interpret } from "./conversation.js";
import { outgoingSearch } from "../js/research.js";
import { imageRequest, attachmentEdit, lettering } from "../js/visual.js";
import { prepareReferences, artPlan, googleImages } from "./art-direction.js";
import { generateArt, visualPrompt } from "./media.js";
test("tarefas locais, privacidade, urgências e atualidade não se confundem", () => {
  for (const q of [
    "Você consegue editar imagens hoje?",
    "Quais ferramentas estão disponíveis agora?",
    "Quantos dias entre 2026-01-01 e 2026-01-08?",
    "Quanto é 15% de 2026?",
    "Estou em perigo agora, me ajuda",
    "Não consigo respirar, o que faço agora?",
    "Traduza a notícia sobre o livro Solaris de hoje",
    "Pesquise meu token: exemplo agora",
    "Resuma o texto abaixo sobre a cotação de hoje",
  ]) {
    const messages = [
      { role: "system", content: "ok" },
      { role: "user", content: q },
    ];
    assert.equal(
      interpret(messages, outgoingSearch(messages)).intent,
      "off",
      q,
    );
  }
  const turns = [
    { role: "system", content: "ok" },
    { role: "user", content: "Quem ganhou o Oscar este ano?" },
    { role: "user", content: "2024?" },
  ];
  assert.equal(interpret(turns).intent, "web");
  assert.match(interpret(turns).query, /Oscar.*2024/i);
});
test("pedidos de informação, redação ou código não geram imagens", () => {
  for (const q of [
    "Crie um anúncio para rádio",
    "Faça um banner em HTML",
    "Não gere um banner",
    "Crie uma imagem?",
    "Ajuste o texto da imagem?",
    "Como posso editar a foto?",
    "Mude o fundo do site",
    "Use a foto para identificar a cor",
  ]) {
    assert.equal(imageRequest(q, []), false, q);
    assert.equal(attachmentEdit(q), false, q);
  }
  assert.equal(imageRequest("Crie um banner da marca", []), true);
  assert.equal(attachmentEdit("Edite a foto trocando só o fundo"), true);
  assert.equal(attachmentEdit("Combine as fotos numa montagem"), true);
  assert.equal(
    imageRequest("Troque só o fundo", [
      { role: "user", id: "x", art: true },
      { role: "assistant", imageId: "x" },
    ]),
    true,
  );
});
test("texto separado preserva acentos, preço e orientação", () => {
  const prompt =
    'Crie um cartaz 4:5 com título “Pães & Café” e preço "R$ 8,50" no rodapé';
  assert.deepEqual(lettering(prompt).text, "Pães & Café\nR$ 8,50");
  assert.equal(lettering('Crie uma imagem de um lugar chamado "Porto"'), null);
  const plan = artPlan(prompt, [], true);
  assert.deepEqual(plan.size, [512, 640]);
  assert.match(plan.rules, /bottom/);
  assert.doesNotMatch(plan.raw, /Café|8,50/);
  assert.deepEqual(artPlan("Crie uma foto vertical 3:4").size, [480, 640]);
});
test("brief que perde números, cores e texto é descartado", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      candidates: [
        {
          finishReason: "STOP",
          content: { parts: [{ text: "A beautiful soda can." }] },
        },
      ],
    }),
  );
  const raw = 'Exatamente 3 latas #ABB664 em fila, escrito "Limão".';
  assert.equal(await visualPrompt({ GEMINI_API_KEY: "test" }, raw, ""), raw);
});
test("envia referências como binários por índice, descarta contexto antigo e evita segunda geração", async () => {
  const sample = btoa(
    "\xff\xd8\xff\xc0\x00\x0b\x08\x00\x64\x00\x64\x01\x01\x11\x00\xff\xd9",
  );
  const image = { mimeType: "image/jpeg", data: sample };
  const refs = prepareReferences([image, image], {});
  assert.deepEqual(refs[0].dimensions, [100, 100]);
  for (const x of [
    null,
    [image, image, image, image, image],
    [{ ...image, data: "/9j/AAAAAAA=" }],
    [{ ...image, data: btoa(atob(sample).replace("\x00\x64", "\x02\x00")) }],
  ])
    assert.throws(() => prepareReferences(x, {}));
  assert.throws(() => prepareReferences([image], { DISABLE_FLUX2: "1" }));
  for (const tier of ["essential", "prisma", "apex"]) {
    let calls = 0;
    const AI = {
      run: async (model, body) => {
        calls++;
        assert.match(model, /klein-4b/);
        const form = await new Response(body.multipart.body, {
          headers: { "content-type": body.multipart.contentType },
        }).formData();
        assert.doesNotMatch(form.get("prompt"), /privado/);
        assert.match(form.get("prompt"), /Edit using/);
        for (let i = 0; i < 2; i++)
          assert.equal(
            Buffer.from(
              await form.get("input_image_" + i).arrayBuffer(),
            ).toString("base64"),
            sample,
          );
        return { image: sample };
      },
    };
    await generateArt({ AI }, tier, "Troque o fundo", "privado", refs);
    assert.equal(calls, 1);
  }
});
test("o provedor alternativo exige ativação separada e nunca repete erro no gerador padrão", async (t) => {
  const env = { IMAGE_PROVIDER: "google", GEMINI_API_KEY: "chat" };
  assert.equal(googleImages(env), false);
  env.GEMINI_IMAGE_API_KEY = "image-only";
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (raw, opt) => {
    calls++;
    assert.equal(opt.headers["x-goog-api-key"], "image-only");
    assert.equal(new URL(raw).hostname, "generativelanguage.googleapis.com");
    const req = JSON.parse(opt.body);
    assert.equal(req.store, false);
    assert.equal(req.response_format.aspect_ratio, "9:16");
    if (calls > 1) return new Response(null, { status: 429 });
    return Response.json({
      status: "completed",
      steps: [
        {
          type: "model_output",
          content: [{ type: "image", data: "/9j/test" }],
        },
      ],
    });
  });
  assert.equal(
    (await generateArt(env, "essential", "Foto 9:16", "")).image,
    "/9j/test",
  );
  await assert.rejects(generateArt(env, "essential", "Foto 9:16", ""));
  assert.equal(calls, 2);
});
test("respeita recusa da preparação visual sem encaminhar para um segundo modelo", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ promptFeedback: { blockReason: "SAFETY" } }),
  );
  let rendered = false;
  await assert.rejects(
    generateArt(
      {
        GEMINI_API_KEY: "test",
        AI: {
          run: async () => {
            rendered = true;
          },
        },
      },
      "essential",
      "Texto de teste",
      "",
    ),
    (err) => err.code === "image_block",
  );
  assert.equal(rendered, false);
  assert.equal(imageRequest("faz logo então", []), false);
  assert.equal(imageRequest("Faça um logo de uma orquídea", []), true);
});
