# Revolutx Studio

Estúdio de IA em português, independente do bot do Discord. Inclui conversa com streaming, histórico pesquisável, roteiros de escrita, programação e análise, memória explícita, anexos de texto e instalação como aplicativo web.

## Publicação

O site é estático. O diretório `revolutx/` deste repositório já é o conteúdo publicável. O workflow de GitHub Pages da conta publica a pasta junto com o restante do site.

Para importar no Netlify, escolha este repositório e a branch `main`. Use `revolutx` como **Base directory**, deixe **Build command** vazio e defina **Publish directory** como `.` (relativo à base). Também é possível enviar diretamente a pasta que contém `index.html`. O arquivo `netlify.toml` inclui os cabeçalhos e a política de atualização do service worker. As rotas usam fragmentos, inclusive ao reabrir uma conversa.

Para desenvolvimento, abra um servidor HTTP dentro da pasta, por exemplo com `python -m http.server 8000`. A instalação e o carregamento offline exigem HTTPS ou localhost.

## Conta e motores

**Nuvem gratuita** usa a conta Puter do visitante. Antes de enviar uma mensagem, o Revolutx consulta o catálogo e escolhe uma variante de conversa com preço zero confirmado para entrada e saída. A primeira opção é Gemma 4 31B. Se não houver um modelo gratuito disponível ou se o provedor atingir a cota, o estúdio informa o motivo e permite escolher o motor local. A área Configurações contém a consulta de disponibilidade.

- **No dispositivo** usa Qwen2.5-0.5B-Instruct quantizado com Transformers.js em WebAssembly. O primeiro uso precisa de conexão e aproximadamente 520 MB de download, além de memória livre para executar o modelo. O visitante escolhe quando baixar. Navegadores podem remover arquivos do cache para liberar espaço.
- A conta e o armazenamento em nuvem são específicos da origem. Mantenha o mesmo endereço para sincronizar entre dispositivos. O acesso pelo GitHub Pages e pelo Netlify pode criar espaços separados.

## Histórico, privacidade e instalação

Cada mensagem, memória e favorito é um registro independente no IndexedDB. Ao entrar, os registros da conta também são sincronizados no armazenamento KV do Puter. O histórico de visitante permanece separado. A sincronização recupera alterações pendentes quando o serviço volta. A busca percorre as mensagens, além dos títulos.

Só entram no contexto as lembranças ativas com a opção geral ligada. Salvar uma resposta como memória exige confirmação do texto. Anexos suportados são arquivos de texto de até 48 KB. A seleção do modelo determina quanto do histórico e do anexo cabe na entrada.

O manifesto inclui ícones e atalhos. No Android e no computador, use a opção de instalação do navegador. No Safari do iPhone, use Compartilhar e Adicionar à Tela de Início. Esta distribuição é uma PWA. A abertura do aplicativo e a consulta aos dados locais podem funcionar sem conexão após a primeira visita.

## Personalização

Em Personalização, a área Aparência reúne os temas claro, escuro e automático, o acabamento, a tipografia, o espaçamento e a largura da conversa. Conversa permite escolher tom, nível de detalhe, nome preferido, instruções e modo inicial. Comportamento controla página inicial, abertura 3D, animações, tecla de envio, rolagem e títulos recentes. As preferências pertencem ao perfil ativo. A configuração de movimento reduzido do sistema tem prioridade.

## Ativar os planos Revolutx

O site continua no GitHub Pages ou no Netlify. O backend roda em um Cloudflare Worker com um Durable Object SQLite por conta Puter verificada. A Groq processa as mensagens da nuvem do estúdio por padrão. O Prisma também pode usar a API do Gemini. A Stripe cuida da assinatura mensal. As chaves são usadas apenas no servidor.

| Plano | Uso diário por conta | Motor no servidor | Preço |
| --- | ---: | --- | --- |
| Revolutx Essencial | 10 mensagens | GPT OSS 20B, raciocínio baixo | Grátis |
| Revolutx Prisma | 60 mensagens no total | GPT OSS 120B ou Gemini 3.8 Flash, raciocínio alto | R$ 20 por mês |

### Ligar a IA

1. Crie uma chave em [Groq Console](https://console.groq.com/keys). A cota da organização Groq é compartilhada entre os visitantes. Confira a capacidade em [Limits](https://console.groq.com/settings/limits) antes de abrir assinaturas.
2. Na pasta `revolutx`, execute `npx wrangler@4 login` e `npx wrangler@4 deploy`. O arquivo `wrangler.jsonc` já declara o armazenamento persistente. Copie o endereço HTTPS terminado em `workers.dev`.
3. No painel da Cloudflare, abra **Workers & Pages → revolutx-studio → Settings → Variables and Secrets → Add**. Escolha **Secret**, use o nome exato `GROQ_API_KEY`, cole a chave no campo de valor e clique em **Deploy**. No terminal, a alternativa é executar `npx wrangler@4 secret put GROQ_API_KEY` e colar a chave no prompt.
4. Em `js/service-config.js`, coloque somente o endereço público do Worker em `workerOrigin`, por exemplo `https://revolutx-studio.SEUSUBDOMINIO.workers.dev`. Publique esse arquivo no GitHub. O site no próprio endereço do Worker detecta o servidor automaticamente.
5. Abra `/api/status` no endereço do Worker. O campo `ready` indica que a chave e o armazenamento estão configurados. Faça login no estúdio, escolha **Nuvem do estúdio** em **Configurações → Motor de IA** e envie uma mensagem para verificar a chave e a cota da Groq.

Para publicar a interface no Netlify, acrescente sua origem HTTPS exata a `ALLOWED_ORIGINS` no Wrangler. Em `APP_URL`, use o endereço público completo em que os clientes entram, com a barra final. Rode `npx wrangler@4 deploy` após editar essas variáveis. Mantenha o mesmo endereço para entrar e voltar do pagamento.

### Usar Gemini no Prisma

Com apenas `GROQ_API_KEY`, os dois planos já estão configurados para a Groq. Para oferecer Gemini 3.8 Flash aos assinantes, crie uma [chave no Google AI Studio](https://aistudio.google.com/apikey) e adicione o segredo `PRISMA_GEMINI_API_KEY` ao mesmo Worker. Depois de publicar o segredo, o servidor envia os novos pedidos do Prisma para o Gemini com raciocínio alto. O Essencial continua na Groq. A interface mantém os nomes Revolutx e a contagem da conta continua a mesma. Cada pedido segue para um único provedor. Confira as cotas e os custos do projeto escolhido antes de abrir as vendas.

### Ligar a assinatura de R$ 20

1. Na [Stripe](https://dashboard.stripe.com/products), crie o produto **Revolutx Prisma** com um único preço recorrente fixo de **BRL 20,00 a cada mês**. Copie o identificador do preço, que começa com `price_`.
2. Nas mesmas configurações do Worker, adicione `STRIPE_SECRET_KEY` com a chave de servidor da Stripe e `STRIPE_PRICE_ID` com o identificador do preço. O ambiente público exige credenciais de produção. O Worker confere moeda, valor, periodicidade e quantidade. Salve e publique os segredos.
3. Ative o [portal do cliente](https://dashboard.stripe.com/settings/billing/portal). Habilite o gerenciamento de pagamento e o cancelamento ao final do período. Mantenha mudanças de produto, descontos e quantidade desativados para esse plano único.
4. Abra **Planos e uso** no site. O botão Prisma direciona o cliente ao checkout hospedado pela Stripe. A assinatura fica ativa depois que o servidor verifica o pagamento. O portal permite consultar cobranças e cancelar a renovação.

Para ensaiar o fluxo antes de vender, use uma cópia local com `npx wrangler@4 dev`, preços e chaves de teste e o portal Stripe em modo de teste. Em um arquivo local `.dev.vars`, defina `STRIPE_MODE=test`, `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, `GROQ_API_KEY` e `APP_URL=http://localhost:8787/`. Acesse o site em `localhost:8787`. Faça o teste no mesmo domínio desde o login e use um [cartão de teste da Stripe](https://docs.stripe.com/testing). Os identificadores de clientes e sessões de teste ficam separados dos de produção. Guarde os segredos somente no painel do servidor ou no arquivo local ignorado pelo Git.

### Contagem e confirmação de acesso

A cota renova à meia-noite de Brasília. A mesma conta compartilha o contador entre aparelhos, abas e sessões. Assinar no meio do dia aumenta o teto para 60 e preserva o que já foi usado. A cota se aplica à nuvem do estúdio. Os modos Puter gratuito e local têm condições próprias.

Cada envio reserva uma vaga em uma transação no SQLite. O servidor libera a reserva se a geração falhar e conta uma resposta concluída mesmo se o cliente fechar a aba. Uma nova tentativa com o mesmo identificador pode recuperar a resposta por 15 minutos. O servidor guarda temporariamente essa resposta para recuperação, além dos dados de consumo. O histórico sincronizado escolhido pelo usuário continua disponível pela conta Puter.

A página de planos e cada solicitação à IA consultam o estado da assinatura no servidor. Para clientes com cobrança, o Worker verifica na Stripe a assinatura, o preço e a cobrança quitada do período. Essa implementação dispensa webhook. Voltar do checkout ou alterar o armazenamento do navegador não libera acesso. Uma falha de verificação interrompe a operação e permite tentar de novo. Uma falha no provedor de IA preserva a cota da conta. Os limites do estúdio são tetos por conta e dependem também da disponibilidade dos provedores.

Para executar os testes de quota, pagamentos e integração com respostas simuladas, use Node.js 24 e rode `node --test cloud/plans.test.mjs` dentro de `revolutx`.

## Créditos

O emblema foi fornecido pela pessoa responsável pelo Revolutx. A abertura e a escultura metálica seguem seu contorno. Manrope está disponível sob a SIL Open Font License em `fonts/OFL.txt`.
