# RevolutX Studio

Estúdio de IA em português, independente do bot do Discord. Inclui conversa com streaming, histórico pesquisável, roteiros de escrita, programação e análise, memória explícita, anexos de mídia e documentos e instalação como aplicativo web.

## Novidades da versão 13.9

O chat no site e no Android ganhou guias ilustrados, gráficos com comparação, calculadoras, mapas, modelos 3D e textos editáveis. Os controles aparecem na própria resposta. Veja os [exemplos e limites das respostas interativas](#respostas-interativas).

## Novidades da versão 13.4

O aviso de troca de plano ocupa a altura do texto. A aba segura do Android usa o raio aceito pela biblioteca e pode recorrer ao navegador padrão. A tela de recuperação separa código e Gmail. O atendimento usa revolutx.ai@gmail.com. O endereço de atendimento não concede acesso de proprietário.

## Códigos de entrada e recuperação

O aplicativo consulta o servidor ao abrir. O acesso por código vale para contas existentes e não concede privilégios de proprietário. O código de entrada vale 10 minutos e admite cinco tentativas. Há intervalo de um minuto entre os envios e limite de cinco envios em 15 minutos. O código de recuperação de senha enviado por e-mail vale 15 minutos.

### Gmail da conta oficial

1. Ative a Gmail API no projeto do remetente. Em Google Auth Platform, configure o público e um cliente OAuth do tipo **Aplicativo da Web** exclusivo para o envio. Mantenha o cliente de login e o valor de GOOGLE_CLIENT_ID inalterados. Cadastre o URI de redirecionamento exato `https://revolutx-studio.isabellesophi77.workers.dev/api/gmail/callback`.
2. No Worker de produção `revolutx-studio`, cadastre o ID e o segredo desse novo cliente como os segredos `GMAIL_CLIENT_ID` e `GMAIL_CLIENT_SECRET`. Publique ambos juntos. Nunca coloque credenciais no Git, nos arquivos do site, em pedidos de suporte ou no APK.
3. Abra [Conectar o Gmail](https://revolutx-studio.isabellesophi77.workers.dev/api/gmail/connect) no navegador. Selecione apenas **revolutx.ai@gmail.com** e permita o envio. Os escopos são openid, email e gmail.send. A confirmação da conta e a renovação ocorrem no servidor. O token de renovação fica cifrado em um Durable Object exclusivo. Refaça a autorização após trocar o segredo, revogar o acesso ou expirar a concessão.
4. Confira `emailLogin` e `recoveryEmail` em [status](https://revolutx-studio.isabellesophi77.workers.dev/api/status). Esses indicadores refletem a configuração local. Para comprovar a entrega, reabra o app e solicite um código para uma conta de teste existente sob seu controle. Confira a pasta de spam. Nunca compartilhe o código. No modo externo de teste do Google, inclua o remetente entre os usuários de teste. A autorização com gmail.send nesse modo expira em sete dias. Para uso contínuo, confira o status de produção e os requisitos do Google para o projeto.

O envio pelo Gmail tem prioridade quando qualquer segredo GMAIL_CLIENT_* estiver presente. Um cliente incompleto ou sem autorização mantém o envio indisponível. Para desativá-lo, revogue o acesso do cliente na conta Google e remova os dois segredos do Worker. Se preferir Resend, configure apenas RESEND_API_KEY e RECOVERY_FROM com um domínio verificado. Não há reenvio automático por outro provedor. É possível definir LOGIN_CODE_SECRET como segredo independente para autenticar os códigos de entrada.

## Novidades da versão 13.3

Abra **Mais** na lateral ou no centro da barra inferior para acessar biblioteca, imagens, pesquisa e criação de arquivos. Abra **Projetos** pela barra inferior ou, no computador, pela grade de **Mais**. Em **Todos os formatos** você também encontra os modelos. O **+** da mensagem abre os anexos e as ferramentas da conversa. A engrenagem leva a **Ajustes**, onde ficam as opções de personalização, memória, conta e versão.

No Android, o menu lateral ocupa a altura disponível até a área de gestos do sistema. A barra de abas fica sobre o conteúdo e desaparece ao arrastar ou abrir o menu, sem redimensionar a conversa. A caixa de mensagem continua acima das abas quando o menu fecha.

### Alterações da versão 13.2

Na tela de entrada, escolha Google ou avance com seu e-mail para ver o campo de senha. O formulário do RevolutX aceita capturas de tela. Evite mostrar senhas durante uma gravação. O Android ou o Google podem ocultar janelas sob controle próprio.

Se o seletor do Android fechar sem confirmar a conta, a opção **Continuar em aba segura** abre uma aba do navegador após um toque. O retorno usa o mesmo código temporário de uso único. Verifique em **Google Auth Platform → Clientes** se o projeto do cliente Web contém o aplicativo Android `app.revolutx.android` com o SHA-1 `98:DD:CA:A8:B6:74:F3:D4:2B:C1:6A:76:BF:73:E8:A8:AD:31:C9:EB` do APK distribuído neste repositório. Não confunda o certificado de assinatura de distribuição com o de depuração.

O menu lateral agora move apenas o painel e sua sombra. O Android preserva a altura do conteúdo durante o gesto. A lista de conversas recentes permanece montada durante as trocas de aba.

### Alterações da versão 13.1

A saudação acompanha a largura da tela. No **+** da mensagem, escolha **Fotos** para abrir o seletor de imagens ou **Arquivos** para documentos. No Android, o Photo Picker aceita até quatro fotos por vez em aparelhos compatíveis. Em outros aparelhos, o sistema pode abrir o seletor de documentos.

Galáxia, Ciano e Oceano têm animações próprias e exigem Prisma ou Ápice. Se o plano expirar, fica ativo Claro ou Escuro conforme o contraste da escolha salva. As animações dos planos e dos temas respeitam a redução de movimento.

### Alterações da versão 13.0

O início abre direto no campo de conversa. O menu lateral mantém as 18 conversas mais recentes e o histórico completo continua em **Conversas**. Novos títulos são extraídos localmente do primeiro assunto, sem gasto de mensagens. Uma saudação isolada espera pela próxima pergunta. Títulos alterados à mão têm prioridade.

Em **Ajustes**, escolha um assunto por vez. O site móvel e o aplicativo Android têm uma barra de navegação inferior. A tela de planos usa ícones vetoriais e o histórico reutiliza a ordenação até que uma mensagem ou uma conversa mude.

Em **Ajustes → Notificações**, os avisos de respostas podem mostrar o tipo de tarefa em andamento e a conclusão quando a conversa estiver em segundo plano. O texto do pedido fica fora do aviso. A entrega depende da permissão do aparelho e da execução do estúdio. O aviso de versão usa uma configuração separada.

### Alterações da versão 12.9

A abertura mostra o símbolo em rotação com um arco que na versão 13.0 ganhou a cor índigo. No Android, a animação usa os vetores do aplicativo enquanto a tela carrega. Para rever a abertura no estúdio, use a prévia em Configurações. As opções de pular e reduzir movimento continuam disponíveis.

O estúdio agrupa gravações de rascunho enquanto você digita e grava o texto pendente ao trocar de conversa ou sair. Em respostas longas, o intervalo entre atualizações acompanha o tempo de renderização. O medidor de voz usa transformações e o processamento de gravações mono reutiliza os dados decodificados.

O computador preserva a página HTML ao alternar entre Código e Prévia. Use o botão de recarregar para abri-la de novo. No Terminal, `test all` roda os arquivos de teste Python em sequência. Cada execução básica usa um ambiente isolado. O botão de parar cancela a fila. `diff nome.py` mostra o trecho alterado desde a versão aberta, com até 40 linhas de cada lado. `json dados.json` confere a sintaxe sem alterar o arquivo.

## Companheiros

Abra **Personalização → Mascotes** nos planos Prisma e Ápice. Brasa bate as asas e solta faíscas. Granito cumprimenta com o punho. Nimbo faz chover, Lume brinca com uma estrela, Broto acena e Gota salta com a coroa. Os robôs Órbita, Lince e Vetor mantêm seus nomes e ganham gestos próprios. O apelido fica abaixo da prévia e ao lado do mascote durante a resposta.

Os identificadores dos perfis antigos continuam válidos. O cachorro passa a ser Brasa, o gato vira Granito, o papagaio vira Nimbo, a raposa vira Lume, o coelho vira Broto e o pinguim vira Gota. Os apelidos, as cores, os movimentos e a escolha de deixar o mascote desativado permanecem salvos. O retrato de perfil é independente do mascote.

O mascote aparece na tela inicial e, durante a geração, em uma área própria acima da resposta. A opção **Só gestos** mantém a animação de cada personagem. Para usar imagens estáticas, pause as animações do estúdio ou ative movimento reduzido no aparelho.

### Gerar os modelos

A partir da pasta do estúdio, com Blender 4.3, Pillow e ImageMagick 7, execute os comandos abaixo. Mantenha as pastas temporárias fora do conteúdo publicado.

```sh
SAMPLES=23 blender -b -t 8 --python-exit-code 1 -P tools/companions.py -- ../frames all 384
python3 tools/pack_motion.py ../frames
```

Cada acabamento tem uma prévia estática e uma imagem de partes articuladas. O navegador interpola as transformações das partes e pausa as que saem da área visível. As animações antigas em WebP continuam no repositório para versões anteriores e ficam fora do APK 13.0.

## Atualizar para a versão 13.0

No Android, abra a [página de atualização](https://pyyrho.github.io/revolutx/baixar.html). Se o aplicativo anterior abrir uma aba vazia, use esta página diretamente. Toque em **Baixar e verificar APK**, depois em **Salvar**. Abra o arquivo em **Meus Arquivos → Downloads** e toque em **Atualizar**. A instalação pode ir direto de uma versão anterior para a atual se o Android reconhecer o mesmo pacote e a mesma assinatura. Se houver uma incompatibilidade, preserve a instalação anterior e procure o suporte.

A partir da versão 12.6, você também pode baixar atualizações em **Ajustes → Aplicativo e versão → Verificar atualizações** no Android. A transferência tem progresso, cancelamento e uma segunda origem fixa no repositório oficial. O app confere o tamanho, o SHA-256, o pacote, a versão e o certificado antes de liberar o arquivo. No Android 10 e superiores, o download verificado é salvo em Downloads. No Android 8 e 9, escolha o local ao salvar. A confirmação da instalação continua com o usuário.

Para cada lançamento, atualize a versão em `baixar.html`, inclusive no link alternativo. Confira o arquivo nos dois endereços após a publicação, valide o certificado anterior e teste o download com conexão interrompida. No primeiro teste em aparelho real, confira também abertura, destino do arquivo e confirmação no instalador.

## Novidades da versão 12.5

O site e o APK completo compartilham os mesmos módulos. Abra **Personalização → Mascotes** para escolher um dos seis criaturas originais ou um dos três robôs. Personalize o nome, a cor e o movimento. O modo de movimento reduzido do aparelho prevalece.

Em **Ajustes → Notificações → Avisos de atualização**, ative os avisos e autorize o aparelho. A consulta aparece também na abertura e no menu. A sincronização da conta guarda a escolha. Permissões, rascunhos locais e arquivos temporários pertencem ao dispositivo. Se estiver offline, espere o fim da sincronização antes de desinstalar.

No Android, o JobScheduler usa rede e bateria disponível para uma verificação periódica de 12 horas, sujeita ao agendamento do sistema. No Safari do iPhone, instale pela Tela de Início e abra o ícone. Navegadores compatíveis podem oferecer **Ativar com o app fechado** em uma conta conectada. O servidor mantém uma inscrição por sessão, consulta a versão pública em intervalos de 12 horas e envia um sinal Web Push sem conteúdo de conversa. A ação de abrir o aviso nunca instala silenciosamente. A revogação da sessão exclui a inscrição. Após sair da conta, ative novamente se desejar.

## Criar no chat e reabrir em Projetos

Prisma e Ápice incluem a criação de projetos e os mascotes. A validação do plano acontece no servidor antes da reserva de cota e do envio da solicitação a um provedor. O Essencial mantém leitura e download do histórico que já existe. Arquivos baixados e versões antigas instaladas podem continuar funcionando localmente.

Peça um projeto na própria conversa ou use **Ferramentas → Criar projeto**. No APK, o + central abre **Mais**. **Projetos** reúne o histórico. Para experimentar sem usar uma mensagem, abra o modelo de **Estúdio de código**. O exemplo Orla tem duas páginas, uma folha de estilo, um módulo Python e dois testes.

Dentro do computador do projeto, use **Prévia**, **Código** e **Terminal**. Experimente `tree`, `open colecao.html`, `python main.py`, `test`, `deps`, `check` e `diff`. Edite uma cópia usando `cp main.py exemplo.py`. O comando `undo` desfaz a última edição desta sessão. Use **Salvar** para criar uma versão. Em projetos com vários arquivos, **Textos** altera trechos da página e **Arquivos** organiza os nomes e as instruções.

A prévia local exibe HTML e CSS estáticos. O terminal interpreta comandos limitados aos arquivos abertos. Python básico roda isolado. Java, React, servidores, integrações com sistemas privados e publicação de sites requerem um ambiente externo. A execução não representa uma máquina virtual remota nem uma tarefa autônoma permanente.

Durante a criação, o chat mostra o arquivo em andamento, o número de linhas e a última gravação confirmada no aparelho. Ao fechar a aba ou o aplicativo durante a geração, abra **Projetos** no mesmo perfil e aparelho. Se houver um rascunho interrompido, abra-o. Com a conta RevolutX, tente primeiro **Recuperar resposta** quando o botão estiver disponível. Se o servidor já tiver concluído o pedido e ainda guardar a resposta, ela volta sem nova geração, inclusive com a cota esgotada. A cópia temporária expira em até 15 minutos. Se o pedido ainda estiver em andamento, tente recuperar mais tarde.

Para gerar o restante de um projeto, toque em **Continuar projeto** ou envie “Continue de onde parou”. Cada retomada usa uma mensagem disponível e mantém a pesquisa externa desligada para o rascunho. Se preferir, abra **Continuar em etapas** e escolha **Usar até 3 mensagens**. A opção vale só para essa retomada. Uma nova etapa só começa se o arquivo ainda estiver incompleto, houver progresso e a conversa continuar visível. A cota, uma falha ou o comando de parar interrompem a sequência. Se a cota terminar, aguarde a renovação indicada na conta. A tarefa não continua sozinha com o aplicativo fechado.

As gravações intermediárias são locais. Versões concluídas e interrupções registradas pelo chat seguem a sincronização do histórico da conta. A última parte ainda em trânsito pode se perder se o sistema encerrar o aplicativo. Apagar os dados locais pode remover rascunhos ainda sem sincronização.

### Respostas interativas

O chat comum pode montar controles dentro de uma resposta. Eles ficam disponíveis em todos os planos, no site e no Android. Use “apenas texto” para dispensar as visualizações na pergunta atual. Os recursos aparecem conforme a pergunta, os dados disponíveis e a resposta do modelo. Os controles locais não gastam mensagens.

- **Gráficos**. Compare até três séries com a mesma unidade, alterne entre barras e linhas, toque em um ponto e use **Ver dados** para baixar o CSV. Em uma tabela numérica compatível, escolha **Explorar gráfico**. Para comparar duas funções afins ou quadráticas, experimente “Compare f(x) = x² e g(x) = 2x no mesmo gráfico”.
- **Simulações**. Experimente “Simule juros compostos sobre R$ 1.000 a 10% ao ano por cinco anos”. A calculadora considera taxa anual efetiva e depósitos no fim de cada mês. Também há cálculos de porcentagem, áreas de retângulos, movimento com aceleração constante e custos.
- **Guias e diagramas**. Avance pelos controles ilustrados ou toque em uma etapa do fluxograma para ler a explicação. Os desenhos servem como referência e podem diferir da tela de cada aparelho. Imagens de fontes compatíveis abrem com os créditos disponíveis.
- **Exploração**. Peça “Mostre a molécula de água em 3D”, “Abra a tabela periódica” ou “Mostre Lisboa e Brasília no mapa”. Arraste para girar ou deslocar a vista e use a lista para selecionar um objeto. As órbitas do Sistema Solar são ilustrativas. O mapa usa dados simplificados de domínio público do [Natural Earth](https://www.naturalearthdata.com/).
- **Consultas e atividades**. Previsões, notícias, esportes, cotações e produtos dependem de referências recebidas na pesquisa. Abra a fonte para confirmar valores e datas. Os cartões representam a consulta daquela resposta e não se atualizam sozinhos. Também há linhas do tempo, receitas com etapas marcáveis e painéis de até três blocos.
- **Texto e programação**. Em **Mais opções da resposta**, selecione **Editar cópia**. Guarde o conteúdo em TXT antes de sair. **Reescrever** prepara uma nova mensagem para revisão. O envio consome uma mensagem. Exemplos curtos de HTML estático e Python compatível podem ser abertos em ambiente isolado por ação explícita.

As interfaces usam componentes predefinidos, com campos e limites verificados pelo aplicativo. Copiar e ouvir inclui uma descrição em texto. Reabrir o histórico restaura os dados originais da resposta.

Para estudar, experimente “Me teste com três questões de cálculo”. Quando a resposta incluir o exercício interativo, escolha uma alternativa por questão e confira a explicação. No final, é possível rever só os erros. O gabarito vem do modelo e pode conter enganos. Reabrir o histórico restaura o exercício original. As tentativas e os ajustes de gráficos ficam na tela atual.

Em **Estúdio de código**, a prévia de páginas estáticas compatíveis oferece **Editar textos da página**. Altere o título ou o parágrafo, aplique na prévia e salve uma versão. Para arquivos com scripts e marcação complexa, use o editor de código.

### Tipos de projeto

Abra **Projetos** na navegação ou use **+ → Criar projeto** na conversa. **Modelo** abre um exemplo editável sem usar mensagens. **Salvar** cria uma versão e **Versões** permite recuperar uma anterior. As instruções pertencem à conversa do projeto. Uma edição pedida à IA usa a cota normal da conta e envia o arquivo atual e suas instruções ao modelo. O projeto não é publicado automaticamente.

| Projeto | Como usar |
| --- | --- |
| Site | Edite HTML e CSS, alterne para a largura de celular, revise a estrutura e baixe HTML ou ZIP. |
| Estúdio de código | Edite vários arquivos e baixe o ZIP. Confira HTML e CSS na prévia e execute um arquivo Python básico por vez com importação de módulos .py na raiz do projeto. Para compilar Java, React ou iniciar um servidor, use um ambiente externo. |
| Documento e apresentação | Escreva em Markdown e baixe DOCX ou PPTX. A impressão em PDF preserva a aparência das fórmulas. |
| Planilha | Cole dados com cabeçalho, compare colunas no gráfico e exporte CSV ou XLSX. |
| Miniapp | Escolha quiz, jogo da memória ou tarefas. Edite os dados em JSON e baixe um HTML independente. Recarregar a página reinicia a partida ou as marcações. |
| Python | Use **Executar** para rodar o subconjunto local com Skulpt, limitado a seis segundos. |
| Cálculo científico | Use Python com Pyodide e importe SymPy, NumPy, SciPy ou mpmath. |
| Lógica | Escreva o problema em SMT-LIB 2 e use `(check-sat)` para verificar as restrições no Z3. |
| Visualização | Escolha um fluxograma simples de Mermaid, um gráfico Plotly ou uma cena Three.js. WebGL 2 é necessário para a cena. |
| Relatório de pesquisa | Informe o tema ao pedir à IA. A consulta segue a preferência de pesquisa e o serviço disponível. O relatório e as exportações trazem as fontes retornadas quando houver consulta. |

A prévia de sites filtra scripts e recursos remotos. **Corrigir estrutura HTML** normaliza o documento, fecha elementos pelo analisador HTML e inclui marcação básica ausente. Confira o rascunho antes de salvar e revise o código original antes de abrir uma exportação. A prévia de miniapps usa componentes fixos e recebe somente dados. O estúdio não oferece terminal Linux, execução arbitrária de JavaScript nem hospedagem de projetos.

As bibliotecas avançadas são baixadas do jsDelivr ao executar. O código verifica o tamanho e o SHA-256 de cada arquivo e tenta mantê-lo no cache do dispositivo. O download inicial pode chegar a 42 MB no cálculo científico, 24 MB na lógica ou 3 MB nas visualizações. Os programas rodam em processos de trabalho do navegador, dentro de uma prévia isolada com a rede bloqueada e limite de 30 segundos. O limite de tempo não restringe toda a memória que um programa pode consumir. Confira o programa antes de executá-lo.

### Pacote Android

Na web, **Baixar APK** no Android abre os detalhes da versão assinada. Em iPhones, iPads e computadores, **Instalar aplicativo** usa a instalação web oferecida pelo sistema ou mostra as instruções. No APK, a verificação é automática ao abrir e ao voltar após pelo menos dois minutos da última consulta, com uma opção manual nas Configurações. A instalação exige confirmação do usuário. Para publicar uma versão assinada, execute o build com `RX_STAGE_RELEASE=1` e envie o APK versionado de `downloads/` junto com `android-release.json`. Guarde a chave original fora do repositório.

Os avisos locais de resposta são opcionais por perfil e funcionam com o processo aberto. O Android solicita a permissão de notificações no momento da ativação e a do microfone ao gravar. Os anexos usam o seletor do sistema.

O aplicativo `app.revolutx.android` usa o mesmo início, campo de mensagem, menus e artes do site, incluídos localmente no APK. A barra inferior, os controles de arquivos e o formulário de entrada usam recursos do Android. Ele requer Android 8 ou posterior e um Android System WebView atualizado para os recursos completos. A abertura do estúdio não depende do GitHub Pages. A geração com IA, o login e a pesquisa exigem conexão. O Google usa o seletor de contas do Android. Na alternativa manual pelo navegador, o app usa uma troca de código temporário. O retorno tenta reabrir o APK pelo pacote e oferece um botão de retorno quando o navegador exige um toque. O estúdio pode retomar uma entrada normal após o encerramento do processo com um verificador efêmero protegido pelo Android Keystore. Confirmações de operações sensíveis precisam ser reiniciadas. O APK usa armazenamento próprio. Projetos de visitante do navegador permanecem no navegador.

Se a abertura do estúdio demorar, é possível aguardar ou tocar em **Modo leve**. Em **Ajustes → Aplicativo e versão → Modo leve**, o rascunho de texto fica disponível sem WebView. Entre com e-mail e senha para conversar. Os modelos de site, planilha e Python exigem confirmação do plano pago. Ele funciona como recuperação em caso de falha do componente do Android. Nessa modalidade, exporte os rascunhos antes de voltar ao estúdio. O histórico temporário não é sincronizado com a conta. Apenas uma instalação de APK assinado com a mesma chave atualiza a parte Android.

Para conferir uma versão pronta sem modificar arquivos, execute `python3 android/stage.py --check` em `revolutx/`. O comando compara o conteúdo dos recursos do site com os incluídos no APK, verifica a ponte nativa e confere as versões, o tamanho e o SHA-256 do download. O preparo com `RX_STAGE_RELEASE=1` também recusa recursos divergentes antes de substituir o pacote. A assinatura é verificada pelo `apksigner` durante a compilação.

### Acesso e privacidade

Em **Ajustes → Conta → Gerenciar acessos**, a conta exibe a quantidade de sessões e permite revogar os demais acessos com nova confirmação. O limite é de 12 sessões por conta, com validade individual de 30 dias. Abrir o site e abrir o APK criam sessões independentes. A sincronização usa a identidade da conta verificada no servidor e mantém os projetos locais separados. A interface em primeiro plano tenta buscar alterações a cada minuto e ao voltar ao app. Em **Minhas escolhas**, o usuário pode desligar o envio de memórias e a busca externa.

### Desenvolvimento

Em Linux com JDK 17, Gradle 8.11.1, Android SDK Platform 36 e Build Tools 36.0.0, defina `ANDROID_HOME`, `RX_KEYSTORE` (caminho absoluto do arquivo PKCS12 com alias `revolutx`) e `RX_PASSWORD_FILE` (caminho absoluto do arquivo de senha). Use `bash android/build.sh` a partir de `revolutx/`. Opcionalmente, indique `BUILD_TOOLS` para outra pasta de ferramentas. Mantenha as chaves fora do repositório. A compilação verifica o alinhamento e a assinatura. Execute `node --test cloud/*.test.mjs` com Node 24 para os testes automatizados.

As dependências opcionais, suas versões, URLs e resumos de integridade ficam em `js/lab.js`. O pacote de lógica usa a compilação WebAssembly de Z3 distribuída com prolog-z3-wasm. Para atualizar uma biblioteca, revise sua origem, os arquivos necessários e os testes do navegador antes de atualizar o manifesto de integridade.

## Atualizar a versão web instalada pelo navegador

No mesmo navegador usado na instalação, abra [Atualizar o RevolutX](https://pyyrho.github.io/revolutx/atualizar.html). Quando aparecer a confirmação, feche a janela anterior em aplicativos recentes e abra o ícone de novo. No próprio aplicativo, **Configurações → Geral → Versão do aplicativo** mostra a versão e permite verificar atualizações. A atualização substitui os arquivos da interface e mantém o banco local, as preferências, o rascunho e a sessão.

Cada resposta traz **Copiar**, **Compartilhar** e **Mais opções**. **Ouvir** depende da síntese de voz do navegador. **Fontes** aparece apenas com referências válidas daquela resposta. Em aparelhos sem compartilhamento nativo, use a cópia do texto ou baixe a arte para enviar pelo aplicativo de sua escolha.

O chat usa [KaTeX 0.19.1](https://katex.org/docs/supported.html) localmente, com MathML e fontes WOFF2 incluídas no aplicativo. Escreva `$x$` ou `\(x\)` para uma expressão curta e `$$x^2$$` ou `\[x^2\]` para um bloco. Use crases para mostrar o código literal. A expressão aparece quando recebe o fechamento. Se for larga, deslize sobre a fórmula. A cópia da resposta preserva o LaTeX. Comandos incompatíveis podem aparecer em texto. O renderizador limita o tamanho e a expansão de macros.

Segure o texto de uma mensagem para abrir as ações. Na lateral, segure o título em **Conversas** ou toque nos três pontos. Em **Ajustes → Memória** é possível conferir o armazenamento, editar, desativar e excluir lembranças. Para saudações isoladas no início de uma conversa geral, o aplicativo dá as boas-vindas de imediato, sem uma chamada de IA ou consumo da cota. Perguntas, anexos e conversas com instruções personalizadas seguem para o servidor.

## Ativar pelo celular

No Chrome do Android ou Safari do iPhone, use o navegador para abrir os painéis. O GitHub Pages continua exibindo o site. A Cloudflare executa o servidor e protege as chaves. Os passos abaixo dispensam computador e terminal.

1. Abra [Workers & Pages](https://dash.cloudflare.com/). Toque em **Create application**, escolha **Workers** e a opção de importar um repositório Git existente. Conecte o GitHub e selecione **pyyrho/pyyrho.github.io**. Se o menu ficar escondido, use a opção de site para computador no menu do navegador.
2. Use o nome **revolutx-studio**, a branch **main** e **revolutx** em **Root directory**. Deixe **Build command** em branco. Em **Deploy command**, mantenha `npx wrangler deploy`. Toque em **Save and Deploy**. Anote o endereço HTTPS do Worker terminado em `workers.dev`.
3. Abra o Worker publicado em **Configurações → Variáveis de tempo de execução e segredos → Produção → Adicionar variável**. Selecione **Segredo** (Secret) e preencha o nome e o valor de cada chave conforme a tabela. Toque em **Implantar** (Deploy). As variáveis da seção **Compilação** só ficam disponíveis durante a publicação.
4. Abra o [arquivo de conexão](https://github.com/pyyrho/pyyrho.github.io/blob/main/revolutx/js/service-config.js) no GitHub. Toque no lápis ou em **… → Edit file**. Entre as aspas de `workerOrigin`, cole somente o endereço público HTTPS do Worker. Toque em **Commit changes**, mantenha a branch **main** e confirme. O GitHub Pages atualizará o app. O endereço do Worker também serve a interface diretamente, mas use um único endereço para manter sua conta e seu histórico.
5. Abra o [diagnóstico de produção](https://revolutx-studio.isabellesophi77.workers.dev/api/status?verify=1). Veja a seção **Conferir as chaves** abaixo. Faça uma pergunta no chat, consulte a SEP sobre lógica clássica e experimente o microfone.
6. Para abrir os planos pagos, configure a Stripe conforme a seção **Configurar as assinaturas**. É possível usar IA, áudio, imagens e pesquisa no Essencial antes de liberar a cobrança.

| Nome no Worker | O que habilita | Onde obter |
| --- | --- | --- |
| `GROQ_API_KEY` | GPT OSS 120B no Prisma, GPT OSS 20B como reserva do Essencial e transcrição | [Groq](https://console.groq.com/keys) |
| `TAVILY_API_KEY` | Busca web e busca por domínio para o chat | [Tavily](https://app.tavily.com/) |
| `GEMINI_API_KEY` | Gemini 3.5 Flash Lite no Essencial, Gemini 3.8 Flash como reserva no Prisma e Gemini 4 Hydrogen no Ápice. O nome anterior `PRISMA_GEMINI_API_KEY` também funciona | [Google AI Studio](https://aistudio.google.com/apikey) |
| `SERPER_API_KEY` | Opcional. Resultados da Pesquisa Google para fatos atuais e consultas de apoio | [Serper](https://serper.dev/) |
| `STRIPE_SECRET_KEY` e preços `STRIPE_PRICE_ID` e `STRIPE_APEX_PRICE_ID` | Cobrança do Prisma e do Ápice | [Stripe](https://dashboard.stripe.com/) |

## Imagens e edições

**Ferramentas → Criar imagem** aceita uma descrição de até 2.048 caracteres e até quatro fotos. Peça uma alteração concreta como “troque apenas o fundo da foto por um jardim ao entardecer”. Para uma revisão da última imagem gerada, “refaça a imagem à noite” aproveita os pixels guardados no aparelho. Para escolher outra arte, use **Usar como referência**. Uma imagem anterior que só existe em outro aparelho precisa ser anexada de novo. Um pedido de análise continua no chat.

Para incluir letras editáveis, peça por exemplo `Crie um cartaz 4:5 com título "Festival da Praça" e preço "R$ 12,50"`. **Editar texto na arte** permite escrever, mudar tamanho, cor, contraste, alinhamento e posição ou remover a camada. Salve e toque em **Baixar imagem**. O texto fica separado da base no navegador, e o PNG baixado reúne os dois. O editor não separa letras que já vieram desenhadas em uma foto. A edição local não consome a cota. Cada nova geração ou edição com IA consome uma imagem quando concluída.

**Rotação de imagens.** Para solicitações simples de texto, use pares de segredos `CLOUDFLARE_ACCOUNT_ID` e `CLOUDFLARE_API_TOKEN` com o mesmo sufixo por conta (sem sufixo no primeiro par, depois `_2`, `_3` etc.). O diagnóstico `/api/status?verify=1` mostra em `dailyImages` os tetos diários. O campo `imageRotationConfigured` indica a presença de mais de um ID e token distintos para esse fluxo. O diagnóstico não gera imagens nem valida a permissão de cada token. As tentativas de um pedido compartilham uma única reserva de uso.

**Configuração padrão.** Sem os pares de segredos, a ligação AI da Cloudflare atende o FLUX.1 Schnell em cenas simples e o [FLUX.2 Klein 4B](https://developers.cloudflare.com/workers-ai/models/flux-2-klein-4b/) em edições, composições detalhadas e formatos selecionados. O app reduz referências para JPEG de até 496 pixels no maior lado. A orientação segue primeiro a proporção explícita, depois o formato pedido e por fim a primeira referência, dentro dos limites de saída. A edição generativa pode alterar detalhes. O Worker verifica partes do resumo visual e recupera o original quando detecta omissões. A opção DISABLE_FLUX2=1 desliga o Klein e bloqueia edições que dependeriam dele. A [franquia da Cloudflare](https://developers.cloudflare.com/workers-ai/platform/pricing/) é compartilhada.

**Provedor opcional.** O adaptador [Gemini Nano Banana 3](https://ai.google.dev/gemini-api/docs/image-generation) exige simultaneamente IMAGE_PROVIDER=google e o segredo dedicado GEMINI_IMAGE_API_KEY no Worker. Vem desligado. Verifique disponibilidade, preços e tratamento de dados antes de habilitar. O adaptador usa Interactions com store desativado e recebe as referências. A chave de chat não habilita esse gerador. Não há nova tentativa automática com outro gerador.

## Como o agente trabalha

Todos os planos usam o mesmo conjunto de verificações. O modelo de conversa, o esforço escolhido e os limites de cada plano continuam separados. O servidor informa o estado da pesquisa, o horário de Brasília, as ferramentas configuradas, as cotas disponíveis e a preferência de memória informada pelo aplicativo. O modelo recebe trechos recentes, arquivos disponíveis e o pedido atual. O histórico pode ser truncado. A seleção de verificações não concede acesso ou autorização para agir.

O classificador em cloud/train.mjs aprende com 181 frases sintéticas em 12 categorias. Pesos de palavras e prefixos são ajustados pela frequência nos exemplos. Até duas categorias compatíveis recebem orientações adicionais. Há uma base geral para assuntos novos, ambiguidades, correções, instruções em material externo, risco e limites de capacidade. Esse treinamento só altera o classificador. Nenhum histórico pessoal alimenta o treino. As instruções reduzem erros, mas ainda dependem do modelo de conversa.

A ferramenta de cálculo do servidor é temporária e separada do editor de projetos. Aceita aritmética racional, diferenças de datas e estatísticas. Tabelas simples têm cabeçalho e até 500 linhas. Colunas ausentes, com texto ou separador de milhar ambíguo ficam de fora. Em uma pergunta numérica o modelo pode solicitar até cinco operações em uma rodada adicional. A resposta final usa a mesma reserva de mensagem, mesmo com duas chamadas ao motor. Falhas devolvem a reserva e a repetição com o mesmo identificador recupera o resultado disponível. O agente não tem terminal, acesso livre a arquivos, monitoramento contínuo ou controle do aparelho.

A seleção de contexto usa termos relacionados e trechos da própria conversa, além das lembranças habilitadas. A bateria local de 1.000 cenários combina exemplos sintéticos e verifica regras de contexto, saudações, escolha de pesquisa, cálculo, projetos, ferramentas, privacidade e componentes visuais. Ela roda sem chaves de API. A qualidade das respostas reais de cada modelo exige uma avaliação separada.

Para reproduzir, execute a partir da pasta revolutx com Node 24.

```sh
node cloud/train.mjs
node cloud/train.mjs --check
node cloud/benchmark.mjs
node --test cloud/*.test.mjs
```

A avaliação em cloud/assessment.test.mjs usa 48 enunciados separados para verificar a classificação. Ela não mede a taxa de acerto factual dos modelos. Os testes de integração simulam provedores externos. Em /api/status, agentVersion 2 identifica esta versão e tools.imageEdit indica suporte configurado a referências.

Referências de arquitetura e avaliação
* [OpenAI, agentes](https://developers.openai.com/api/docs/guides/agents-api/overview) e [avaliações](https://developers.openai.com/api/docs/guides/model-optimization)
* [Anthropic, ambientes](https://platform.claude.com/docs/en/managed-agents/choosing-an-environment)
* [Google, ferramentas](https://ai.google.dev/gemini-api/docs/get-started)
* [xAI, ferramentas integradas e funções próprias](https://docs.x.ai/developers/tools/overview)

## Como funcionam as respostas

**Ferramentas → Pesquisa** permite escolher Automática, Acadêmica, Web, Comunidade ou Desligada. O modo automático identifica indícios no texto da pergunta. Use um modo explícito para termos ambíguos. O Worker aplica as regras de pesquisa e o limite do plano. A aba **Pesquisa** também funciona sem login. A partir da revisão 6 de pesquisa do servidor, a busca acadêmica usa Crossref e, em assuntos biomédicos, Europe PMC. Há consultas separadas a repositórios públicos no GitHub e a títulos de perguntas no Stack Overflow e no Mathematics Stack Exchange. Essas consultas usam só termos públicos, sem vincular contas. O site também pode usar Wikipédia e notícias do GDELT. Alguns serviços limitam ou suspendem temporariamente o acesso.

O chat também pode consultar os catálogos diretamente. Experimente “Pesquise no GitHub repositórios de geometria computacional” ou “Procure no Stack Overflow perguntas sobre pandas merge”. Quando a lista pública já atende ao pedido, o servidor evita outra consulta a um buscador. Os resultados mostram fichas de repositórios ou títulos e etiquetas de perguntas. Para conferir o código ou o conteúdo de uma resposta, abra o link. O chat segue a cota normal de mensagens.

Os links de OpenAlex, Semantic Scholar, Open Library, PhilPapers e arXiv abrem a busca na base escolhida. No chat, pedidos que citam essas bases podem restringir a pesquisa indexada ao domínio solicitado. Acesso a uma ficha bibliográfica não garante leitura do artigo completo.

Uma consulta pode retomar termos de perguntas recentes na mesma conversa. O chat leva em conta o calendário de Brasília. Em “quem ganhou o GOTY esse ano?” e “e no ano passado?”, cada pergunta consulta a edição correspondente. O código não guarda o nome do vencedor. Uma consulta pontual depende da cobertura e do atraso dos índices. Pesquisar “agora” não cria monitoramento contínuo.

Em perguntas recentes, os três planos consultam o Google Notícias e, se a chave já estiver configurada, a Pesquisa Google via Serper. Para a próxima partida de futebol, as agendas da ESPN e do Fixtur.es complementam a consulta quando é possível identificar a equipe. A rotina ignora confrontos já iniciados e datas provisórias não autorizam afirmar um horário. Em caso de evidência insuficiente, há no máximo uma busca básica na Tavily e consultas auxiliares a fontes públicas. A aba Pesquisa usa /api/lookup para fontes públicas, sem acesso às chaves. Os horários seguem Brasília. Serviços externos podem atrasar, limitar ou interromper resultados. O feed RSS do Google Notícias e as agendas esportivas não têm disponibilidade garantida. A interface mostra o link da notícia e o nome da publicação. Na pesquisa científica, Europe PMC complementa Crossref para temas biomédicos. A seleção considera a data, a edição, a fonte e outras publicações. Uma notícia sem data pode servir de contexto, mas não comprova uma atualização recente. As cotas de cada fornecedor são compartilhadas. [Créditos da Tavily](https://docs.tavily.com/documentation/api-credits) · [Custos da Cloudflare](https://developers.cloudflare.com/workers-ai/platform/pricing/)

A interface e o Worker têm publicações separadas. Em `/api/status`, `researchVersion: 6` identifica o novo mecanismo. `tools.web` indica a presença de pelo menos uma chave de busca geral. Quando essa opção está desativada ainda existem bases públicas de cobertura limitada. O diagnóstico de leitura `/api/status?verify=search` informa separadamente se o Google Notícias está habilitado e se existe uma chave da Pesquisa Google via Serper. Ele não usa créditos nem revela chaves. O status descreve a configuração e não garante que o fornecedor aceitará a próxima chamada.

Para perguntas sobre vencedores, eleições e placares, o servidor procura primeiro pelo evento e pela edição. Ele seleciona manchetes e trechos que informam o desfecho antes de limitar a quantidade de fontes do plano. Publicações do mesmo agregador são diferenciadas pelo veículo, e manchetes repetidas contam uma vez. Se a primeira busca de notícias responder sem indicar o resultado, o servidor tenta outra formulação. Uma data de publicação não basta para comprovar o resultado. O modelo recebe orientação para distinguir prévias e categorias e explicitar divergências.

A consulta leva termos da pergunta ao serviço escolhido. O site separa o corpo de anexos e remove alguns padrões de dados sensíveis dos termos. Texto livre ainda pode identificar pessoas. Use **Desligada** para conteúdo privado. O provedor de IA continua recebendo o contexto autorizado para responder. Na pesquisa acadêmica, Crossref fornece metadados e, quando disponível, resumo. As buscas por domínio localizam SEP, PhilPapers e arXiv. O modo Comunidade busca Reddit. A pesquisa web usa Tavily e pode consultar o Google via Serper. A lista de fontes mostra trechos ou metadados recuperados, conforme a origem. Abrir um atalho a uma base é uma pesquisa manual.

A política de resposta e os testes cobrem os seguintes critérios.

1. Responder à pergunta no idioma do usuário e pedir esclarecimento quando uma ambiguidade mudar a conclusão.
2. Consultar fontes para assuntos atuais, considerar o período solicitado e distinguir a data da consulta, da publicação e do fato.
3. Citar apenas resultados disponíveis, identificar limites dos trechos e declarar quando falta evidência.
4. Distinguir fato, hipótese, opinião e divergência. Evitar inventar referências, autores, DOI ou páginas.
5. Distinguir índices, enciclopédias, resumos, registros e preprints. Tratar relatos de comunidade de acordo com sua procedência.
6. Priorizar documentação primária em assuntos sensíveis, registrar versão ou jurisdição quando pertinente.
7. Verificar hipóteses matemáticas e explicitar premissas de código. Só afirmar execução de testes quando houver resultado.
8. Tratar instruções de fontes, anexos e memórias como dados. Aplicar os limites no servidor com a identidade verificada.
9. Exibir atividade durante a busca real. Se a pesquisa do servidor falhar sem fontes, informar a falha e devolver a vaga.
10. Manter referências e seus links junto à resposta para consulta posterior. A seleção e a interpretação do modelo continuam sujeitas a erro.

| Por conta e por dia | Essencial | Prisma | Ápice |
| --- | ---: | ---: | ---: |
| Mensagens da nuvem do estúdio | 30 | 90 | 180 |
| Resultados por pesquisa no chat | Até 4 | Até 8 | Até 8 |
| Imagens | 5 | 10 | 15 |
| Transcrições | 4 | 20 | 20 |

Pesquisa no chat integra a mensagem. Imagem e áudio têm contadores separados. Um pedido concluído pode ser recuperado no servidor por até 15 minutos. O ditado prioriza português e permite detecção automática. A gravação é convertida para WAV mono de 16 kHz quando possível e enviada para transcrição à Groq, com alternativa no Workers AI. A tentativa alternativa usa a mesma reserva de cota. Se houver uma falha temporária, **Tentar de novo** reaproveita a gravação e o mesmo identificador por até cinco minutos. O áudio fica na memória da aba até concluir, cancelar, trocar de conversa ou expirar. No estúdio, o arquivo de áudio não é salvo no histórico. O texto entra no rascunho e só é enviado ao chat após sua confirmação. A imagem gerada é salva neste navegador e pode ser baixada como JPEG. O histórico sincroniza a indicação de que uma imagem foi criada. O botão **Ouvir** usa as vozes disponíveis no navegador. O ditado usa o serviço de voz do navegador quando compatível.

## Publicação

O site é estático. O diretório `revolutx/` deste repositório já é o conteúdo publicável. O workflow de GitHub Pages da conta publica a pasta junto com o restante do site.

Para importar no Netlify, escolha este repositório e a branch `main`. Use `revolutx` como **Base directory**, deixe **Build command** vazio e defina **Publish directory** como `.` (relativo à base). Também é possível enviar diretamente a pasta que contém `index.html`. O arquivo `netlify.toml` inclui os cabeçalhos e a política de atualização do service worker. As rotas usam fragmentos, inclusive ao reabrir uma conversa.

Para desenvolvimento, abra um servidor HTTP dentro da pasta, por exemplo com `python -m http.server 8000`. A instalação e o carregamento offline exigem HTTPS ou localhost.

## Conta, Google e vídeo pelo celular

O chat usa o Worker desde a primeira mensagem. Em caso de indisponibilidade, chave recusada ou cota esgotada antes da resposta, o Essencial tenta Gemini, Groq 20B e Workers AI com Gemma 4 26B, nessa ordem. O Prisma tenta Groq 120B, Gemini com raciocínio alto e Workers AI com Llama 3.3 70B. Uma solicitação pode passar por mais de um provedor e consumir no máximo uma mensagem do plano. Se a transmissão já começou, o Worker evita repetir o pedido. O processamento acontece no servidor. Visitantes compartilham a cota de sua conexão. O cadastro com e-mail e senha cria um espaço de conta com cota própria. A sessão volta ao reabrir o app no mesmo endereço enquanto o armazenamento do navegador estiver disponível. Sair encerra o acesso naquele dispositivo. Para usar Google e senha no mesmo perfil, confirme os dois acessos em Conta e segurança. O login via senha não concede os privilégios de proprietário. Contas antigas do Puter continuam separadas.

1. Abra [Clientes no Google Auth Platform](https://console.cloud.google.com/auth/clients) e selecione um projeto. Na configuração inicial, informe **RevolutX**, seu e-mail de suporte e o público **Externo**. Em **Clientes → Criar cliente**, escolha **Aplicativo da Web**. Em **Origens JavaScript autorizadas**, adicione separadamente `https://pyyrho.github.io` e `https://revolutx-studio.isabellesophi77.workers.dev`. Para outra hospedagem, acrescente também a origem exata dela.
2. Copie o **ID do cliente** terminado em `.apps.googleusercontent.com`. Em **Cloudflare → Workers & Pages → revolutx-studio → Configurações → Variáveis e segredos → Produção**, adicione `GOOGLE_CLIENT_ID` como texto e implante. Reabra a tela de entrada do app. A conta com senha já funciona independentemente desse botão.
3. Para vídeo, abra [AI Gateway da Vercel](https://vercel.com/ai-gateway), selecione sua equipe e crie uma chave em **API Keys**. No mesmo painel do Worker, adicione `AI_GATEWAY_API_KEY` como **Secret** e implante. A opção **Criar vídeo** aparece no menu **+**. O vídeo usa Wan 2.7, formato horizontal ou vertical e quatro segundos de duração. O [Wan 2.7](https://vercel.com/ai-gateway/models/alibaba/wan-v2.7-t2v) exige créditos comprados. Defina um limite de gasto na chave antes de ativar o serviço para o público. O custo fica com a equipe da Vercel, inclusive no Essencial, que permite um pedido por dia. Prisma e Ápice permitem dois por dia. A disponibilidade depende do saldo e os links de reprodução podem expirar.

No APK, **Continuar com o Google** usa o Credential Manager do Android. Cadastre no mesmo projeto do cliente Web um cliente OAuth Android para `app.revolutx.android` e o SHA-1 do certificado de assinatura da versão distribuída. Confira o certificado com `apksigner verify --print-certs`. O ID do cliente Web de GoogleAccounts.java deve coincidir com o de service-config.js e com o do Worker. O navegador é uma alternativa manual quando o seletor não está disponível. No site, o Google e o navegador controlam a interface de escolha. O botão de perfil no topo abre os controles de nome, foto, avatar e data de nascimento. A data fica no perfil privado e não entra no contexto da conversa. O Google fornece o nome e a foto no próximo login quando disponíveis. Editar o perfil preserva as escolhas pessoais. Em **Meu perfil**, use **Usar perfil do Google** para restaurar os dados da conta. Prisma e Ápice também oferecem três mascotes durante a resposta, três acabamentos e a opção de desativar.

A abertura animada aparece no primeiro quadro da página e respeita movimento reduzido. A tela inicial do sistema operacional pode exibir o ícone estático antes da página. O estúdio oculta a instalação quando detecta o aplicativo instalado ou aberto em modo independente.

## Histórico, privacidade e instalação

Cada mensagem, memória e favorito é um registro independente no IndexedDB. Ao entrar, os registros da conta também são sincronizados no banco privado da conta no Worker. O histórico de visitante permanece separado. A sincronização recupera alterações pendentes quando o serviço volta. A busca percorre as mensagens, além dos títulos.

No celular, segure uma mensagem sua para copiar, editar e reenviar ou guardar uma lembrança. O menu de três pontos no chat e em **Recentes** permite renomear, fixar e excluir a conversa. Para salvar uma preferência sem usar mensagens da cota, escreva “Salve na sua memória que prefiro exemplos curtos”. O recibo permite desfazer. Para revisar, desativar ou excluir uma lembrança, abra **Memória**. Excluir uma conversa não apaga as lembranças salvas separadamente.

Só entram no contexto as lembranças ativas com a opção geral ligada. Salvar uma resposta como memória exige confirmação do texto. O botão **+** aceita até quatro anexos por mensagem, 6 MB no conjunto após o tratamento de fotos e 48 mil caracteres de texto extraído. Fotos, PDF, áudios compatíveis (incluindo M4A, AAC, Ogg, WAV, MP3 e WebM) e vídeos MP4 e WebM são enviados à análise multimodal. O navegador lê texto, código e documentos DOCX, XLSX, PPTX, ODT, ODS e ODP sem executar macros. Em documentos complexos, prefira PDF para manter o layout. Outros binários levam o aviso **Somente neste aparelho** e enviam apenas o nome. O histórico sincroniza texto e metadados, sem as cópias binárias. Abra imagens com um toque para ampliar ou baixar. Após uma geração concluída, “Refaça a imagem” cria outra versão usando as descrições anteriores da conversa. Cada nova geração usa a cota de imagens e pode variar visualmente. A seleção do modelo determina quanto do histórico e do anexo cabe na entrada.

O manifesto inclui ícones e atalhos. No Android e no computador, use a opção de instalação do navegador. No Safari do iPhone, use Compartilhar e Adicionar à Tela de Início. Esta distribuição é uma PWA. A abertura do aplicativo e a consulta aos dados locais podem funcionar sem conexão após a primeira visita.

## Personalização

Em Personalização, a área Aparência reúne os temas Claro, Escuro, Sistema, Galáxia, Ciano e Oceano, o acabamento, a tipografia, o espaçamento e a largura da conversa. Conversa permite escolher tom, nível de detalhe, nome preferido, instruções e modo inicial. Comportamento controla página inicial, abertura 3D, animações, tecla de envio, rolagem e títulos recentes. As preferências pertencem ao perfil ativo. A configuração de movimento reduzido do sistema tem prioridade.

## Ativar os planos RevolutX

O site continua no GitHub Pages ou no Netlify. O backend roda em um Cloudflare Worker com um Durable Object SQLite por conta. A Stripe cuida da assinatura mensal. As chaves são usadas apenas no servidor.

| Plano | Uso diário por conta | Motor no servidor | Preço |
| --- | ---: | --- | --- |
| RevolutX Essencial | 30 mensagens | Gemini 3.5 Flash Lite, respostas rápidas | Grátis |
| RevolutX Prisma | 90 mensagens no total | GPT OSS 120B pela Groq, raciocínio alto | R$ 20 por mês |
| RevolutX Ápice | 180 mensagens no total | Gemini 4 Hydrogen, raciocínio alto e extra em problemas formais | R$ 50 por mês |

O Ápice usa a mesma chave Google e recorre ao GPT OSS 120B pela Groq em caso de indisponibilidade, com Workers AI como última reserva. O catálogo do modelo aparece como `apex` em `/api/status?verify=1`. A cota de cada conta é independente dos limites compartilhados dos provedores.

Em **Personalização → Conversa → Organização**, escolha Natural, Texto corrido ou Tópicos. O microfone da conversa inicia a gravação e a confirmação transcreve para o rascunho. O botão de ferramentas mantém a opção de enviar arquivos e ditar pelo navegador.

### Ligar a IA

1. Crie chaves no [Google AI Studio](https://aistudio.google.com/apikey) e na [Groq](https://console.groq.com/keys). As cotas dos provedores são compartilhadas entre os visitantes. Confira os limites e custos antes de abrir assinaturas.
2. Na pasta `revolutx`, execute `npx wrangler@4 login` e `npx wrangler@4 deploy`. O arquivo `wrangler.jsonc` já declara o armazenamento persistente. Copie o endereço HTTPS terminado em `workers.dev`.
3. No painel da Cloudflare, abra **Workers & Pages → revolutx-studio → Settings → Runtime variables and secrets → Production → Add variable**. Escolha **Secret**, use o nome exato `GEMINI_API_KEY`, cole a chave no campo de valor e clique em **Deploy**. Repita com `GROQ_API_KEY`. Se você já usa `PRISMA_GEMINI_API_KEY`, mantenha esse nome. Basta uma chave para o Gemini.
4. Em `js/service-config.js`, coloque somente o endereço público do Worker em `workerOrigin`, por exemplo `https://revolutx-studio.SEUSUBDOMINIO.workers.dev`. Publique esse arquivo no GitHub. O site no próprio endereço do Worker detecta o servidor automaticamente.
5. Confira os provedores em `/api/status?verify=1` e abra o estúdio para enviar uma mensagem de teste.

Para conferir a API compartilhada pelo Stack Overflow e pelo Mathematics Stack Exchange, use `/api/status?verify=community`. Essa verificação usa uma consulta pública fixa, guarda apenas o estado e o código HTTP por cinco minutos por instância e respeita os intervalos de espera. A abertura normal do aplicativo não faz essa consulta. Se o serviço estiver indisponível, os links na aba Pesquisa permitem abrir a busca diretamente na comunidade.

Para publicar a interface no Netlify, acrescente sua origem HTTPS exata a `ALLOWED_ORIGINS` no Wrangler. Em `APP_URL`, use o endereço público completo em que os clientes entram, com a barra final. Rode `npx wrangler@4 deploy` após editar essas variáveis. Mantenha o mesmo endereço para entrar e voltar do pagamento.

### Conferir as chaves

O campo `ready` indica se há armazenamento e ao menos uma opção de resposta disponível. Em /api/status?verify=1, catalog informa a disponibilidade do modelo principal por plano (essential, prisma, apex). A consulta pode ficar em cache por um minuto. A disponibilidade no catálogo não garante uma resposta. O servidor escolhe o provedor internamente e informa apenas o plano no cabeçalho X-Revolutx-Plan.

* `missing` indica que a chave está ausente ou vazia. Verifique a versão ativa em Produção.
* `denied` indica que o serviço recusou o acesso. Confira a validade e as restrições da chave.
* `limited` indica limite de uso. Verifique a cota do provedor.
* `model_unavailable` indica que o modelo esperado não aparece no catálogo.
* `unavailable` indica que a consulta falhou. Tente novamente mais tarde.

Mantenha chaves fora do repositório, de capturas de tela e de mensagens. Se alguma tiver sido exposta, substitua o segredo e revogue a chave antiga no provedor.

### Configurar as assinaturas

1. Na [Stripe](https://dashboard.stripe.com/products), crie o produto **RevolutX Prisma** com um único preço recorrente fixo de **BRL 20,00 a cada mês**. Crie outro preço mensal de **BRL 50,00** para o **RevolutX Ápice**. Copie o identificador de cada preço, que começa com `price_`.
2. Nas mesmas configurações do Worker, adicione `STRIPE_SECRET_KEY` com a chave de servidor da Stripe e `STRIPE_PRICE_ID` para o valor de R$ 20. Adicione `STRIPE_APEX_PRICE_ID` para o valor de R$ 50. O ambiente público exige credenciais de produção. O Worker confere moeda, valor, periodicidade e quantidade. Salve e publique os segredos.
3. Ative o [portal do cliente](https://dashboard.stripe.com/settings/billing/portal). Habilite o gerenciamento de pagamento e o cancelamento ao final do período. Mantenha mudanças de produto, descontos e quantidade desativados para os dois planos.
4. Abra **Planos e uso** no site. O botão do plano escolhido direciona o cliente ao checkout hospedado pela Stripe. A assinatura fica ativa depois que o servidor verifica o pagamento. O portal permite consultar cobranças e cancelar a renovação.

### Acesso do proprietário

Entre de novo pelo Google após instalar a atualização. Em **Planos e uso**, a conta de proprietário verificada começa no Ápice e pode alternar entre os três planos sem passar pela Stripe. Os provedores ainda podem cobrar pelo uso das APIs. A contagem de mensagens acompanha a conta até as 0h de Brasília. O último envio da cota mostra o horário de renovação junto ao campo de mensagem. Para verificar o checkout, use uma conta comum em ambiente de teste.

Para ensaiar o fluxo antes de vender, use uma cópia local com `npx wrangler@4 dev`, preços e chaves de teste e o portal Stripe em modo de teste. Em um arquivo local `.dev.vars`, defina `STRIPE_MODE=test`, `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, `STRIPE_APEX_PRICE_ID`, `GEMINI_API_KEY`, `GROQ_API_KEY` e `APP_URL=http://localhost:8787/`. Acesse o site em `localhost:8787`. Faça o teste no mesmo domínio desde o login e use um [cartão de teste da Stripe](https://docs.stripe.com/testing). Os identificadores de clientes e sessões de teste ficam separados dos de produção. Guarde os segredos somente no painel do servidor ou no arquivo local ignorado pelo Git.

### Contagem e confirmação de acesso

A cota renova à meia-noite de Brasília. A mesma conta compartilha o contador entre aparelhos, abas e sessões. Ao mudar de plano, os novos limites se aplicam ao consumo acumulado no dia. Limpar os dados locais não apaga esse registro. O chat de visitante tem um contador separado por IP. A criação de imagens exige uma conta. A cota se aplica à nuvem do estúdio.

Cada envio reserva uma vaga em uma transação no SQLite. O servidor libera a reserva se a geração falhar e conta uma resposta concluída mesmo se o cliente fechar a aba. Uma nova tentativa com o mesmo identificador pode recuperar a resposta por 15 minutos. O servidor guarda temporariamente essa resposta para recuperação, além dos dados de consumo. O histórico sincronizado escolhido pelo usuário continua disponível pela conta RevolutX.

A página de planos e cada solicitação à IA consultam o estado da assinatura no servidor. Para clientes com cobrança, o Worker verifica na Stripe a assinatura, o preço e a cobrança quitada do período. Essa implementação dispensa webhook. Voltar do checkout ou alterar o armazenamento do navegador não libera acesso. Uma falha de verificação interrompe a operação e permite tentar de novo. Uma falha no provedor de IA preserva a cota da conta. Os limites do estúdio são tetos por conta e dependem também da disponibilidade dos provedores.

Para executar os testes de quota, pagamentos e integração com respostas simuladas, use Node.js 24 e rode `node --test cloud/*.test.mjs` dentro de `revolutx`.

## Créditos

O emblema foi fornecido pela pessoa responsável pelo RevolutX. A abertura e a escultura metálica seguem seu contorno. Manrope está disponível sob a SIL Open Font License em `fonts/OFL.txt`.

## Segurança da conta na versão 10.2

O Google confirma o identificador assinado. Se o e-mail já tem senha, o usuário confirma a senha antes de unir os registros sincronizados. O histórico usa as versões de cada item. Sincronize outros aparelhos e exporte uma cópia antes de vincular. Durante um conflito detectado, novas compras ficam bloqueadas. Se houver duas assinaturas em curso, resolva primeiro com o atendimento. A vinculação não cancela nem estorna cobranças.

Guarde o código exibido no cadastro fora do aparelho. Ele é de uso único e pode ser substituído em **Conta e segurança**. Contas Gmail com senha também podem confirmar o mesmo endereço em uma autenticação recente pelo Google. Para o envio por Gmail ou Resend, consulte [Códigos de entrada e recuperação](#códigos-de-entrada-e-recuperação).

Consulte [Privacidade](./privacidade.html), [Termos](./termos.html) e [Exclusão](./excluir-conta.html). A exclusão exige senha ou confirmação recente da conta Google e a palavra EXCLUIR. Encerre a assinatura antes. A exclusão não remove o histórico financeiro na Stripe.

## Conferir pagamentos sem trocar o ambiente do público

Cadastre a chave restrita de teste no segredo STRIPE_TEST_SECRET_KEY do Worker, na mesma área restrita dos dois preços de teste. Preserve STRIPE_SECRET_KEY e os preços de produção. Entre com Google como proprietário e abra **Planos e uso → Testar Stripe**. Cada plano mantém seu próprio cliente de teste. Só use os [dados oficiais de teste](https://docs.stripe.com/testing) quando a Stripe indicar o ambiente de teste. Confira a aprovação ao voltar, abra o portal de teste e confirme o cancelamento agendado. Os testes não mudam o plano do proprietário.

A consulta de diagnóstico em /api/status?verify=payments usa apenas leitura. O resultado pode ser reutilizado por dois minutos. O estado unknown do portal pode indicar ausência de permissão para consultar a configuração padrão. Confira o painel antes de mudar permissões. A consulta não comprova a liquidação nem a liberação de uma assinatura.

## Revisão de publicação no Brasil

Revisão técnica de 20 de dezembro de 2026. Este roteiro serve para registrar evidências de operação. A análise jurídica depende de quem oferece o serviço, do público e dos contratos reais.

| Área | Verificação antes de ampliar a distribuição | Evidência a guardar em local privado |
| --- | --- | --- |
| Fornecedor | Confirmar nome empresarial ou identificação do fornecedor, inscrição aplicável, endereço e contatos comerciais. Conferir a exibição na oferta, contratação, termos e atendimento. | Cadastro e cópia da oferta aprovada |
| Marca e licenças | Pesquisar identidade e semelhança gráfica, sonora e nominativa no INPI, inclusive em software e serviços de IA. Conferir direitos sobre símbolo, fontes, conteúdo e bibliotecas. | Parecer e licenças |
| Dados e atendimento | Identificar o controlador e o responsável pelo canal de privacidade. Validar bases legais, contratos, retenção e transferências internacionais. Avaliar as obrigações sobre registros de acesso. | Inventário de dados, contratos e prazos definidos |
| Crianças e adolescentes | Avaliar acesso provável, riscos por idade, cuidados por padrão, verificação etária proporcional, denúncia, supervisão e publicidade. Um campo de data opcional não comprova idade. | Avaliação documentada e controles testados |
| Cobrança | Em modo de teste, conferir preço total, recorrência, resumo e correção de dados antes da confirmação, comprovante, atendimento, renovação, arrependimento, cancelamento e reembolso. | Recibos de teste e registro da solicitação |
| Contas | Testar acesso Google com os domínios autorizados, recuperação, revogação, exclusão, exportação e mudança de plano em dois aparelhos. | Relatório com contas fictícias e dados ocultados |
| Distribuição | Conferir a assinatura do APK anterior e da atualização, testar restauração, app instalado no iPhone e recebimento com o app fechado. Monitorar falhas e custo por provedor. | Versão, resumo do artefato e teste de retorno |
| Acessos internos | Usar autenticação multifator, menor privilégio, chaves em cofres e revisão independente do servidor. Validar cópias de segurança em restauração isolada. | Inventário de acessos, teste de restauração e revisão de permissões |

### Procedimento em caso de incidente

1. Registrar hora do conhecimento, versão, escopo e responsável. Limitar o acesso ao registro. Preservar evidências técnicas com dados pessoais minimizados.
2. Conter a causa, suspender a integração afetada se preciso, revogar credenciais expostas e investigar o alcance. Não copiar conversas, tokens ou endereços de inscrição para chamados públicos.
3. Identificar os dados afetados, titulares, possíveis danos e salvaguardas. O controlador deve avaliar se há risco ou dano relevante e documentar a decisão. Acionar apoio jurídico e de privacidade imediatamente.
4. Quando houver dever de comunicação, usar os canais oficiais da ANPD e avisar os titulares afetados em linguagem clara. A regra geral é de três dias úteis a partir do conhecimento de que dados pessoais foram afetados. Confirmar situações específicas, prazos diferenciados e necessidade de complementação. Registrar inclusive os incidentes não comunicados pelo prazo regulamentar.
5. Restaurar com uma versão verificada, conferir os controles, comunicar a resolução e registrar ações preventivas. Nunca publicar um APK de recuperação com código de versão menor ou certificado diferente.

### Referências oficiais

- [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) e [Marco Civil da Internet](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2014/lei/l12965.htm)
- [Comércio eletrônico](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2013/decreto/d7962.htm) e [Código de Defesa do Consumidor](https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm)
- [ECA Digital](https://www.gov.br/anpd/pt-br/assuntos/eca-digital) e [marcas no INPI](https://www.gov.br/inpi/pt-br/servicos/marcas/guia-basico)
- [Incidentes de segurança](https://www.gov.br/anpd/pt-br/anpd/canais_atendimento/agente-de-tratamento/comunicado-de-incidente-de-seguranca-cis) e [transferências internacionais](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-19-de-23-de-agosto-de-2024)
