# RevolutX 13.11 | Revisão de segurança e privacidade

Os 20 tópicos do [vídeo de segurança](https://www.instagram.com/reel/DfnZbHdB4X9/) foram comparados com o código do site, do aplicativo Android e da API. Esta lista registra o que foi verificado e os limites da revisão.

| # | Controle | Resultado da revisão |
|---|---|---|
| 1 | Segredos de API | Os provedores usam credenciais no servidor. Um novo teste verifica padrões conhecidos de chaves privadas e tokens no código distribuído, sem imprimir valores. O identificador público de login do Google é necessário no cliente. |
| 2 | Histórico de segredos | A distribuição já exclui arquivos de credenciais. O teste cobre a versão atual. O histórico completo do Git e os segredos externos não foram auditados. Em caso de exposição, revogar e substituir a credencial antes de tratar o histórico. |
| 3 | Chave pública de banco | Não se aplica. O cliente chama a API e não recebe acesso ao banco. |
| 4 | Permissões por linha | Cada conta usa armazenamento isolado no servidor. A autorização antecede a escolha da conta. Não há tabelas SQL abertas ao cliente. |
| 5 | Dados sensíveis | Conexões HTTPS e cofre nativo de sessão no Android. No navegador há dados locais. A IA precisa processar o conteúdo enviado. Não há promessa de criptografia de ponta a ponta. |
| 6 | Autenticação no servidor | Mantidas as verificações da sessão, dos códigos, das chaves de acesso e da identidade Google. Só a saída da conta precisa enviar a sessão atual entre as rotas de autenticação. |
| 7 | Acesso a registros | O evento de proteção contém categoria e status. Permissões de administradores, retenção e alertas no provedor dependem de revisão no painel. |
| 8 | Campos protegidos | O servidor determina a conta e o plano. O novo cabeçalho de chat temporário só desliga a recuperação de conteúdo e não concede permissões. |
| 9 | Sessões | Há expiração e revogação. O aplicativo web usa token local de autorização. Uma mudança para cookies HttpOnly exigiria rever os domínios do site e da API, as proteções contra requisições indevidas e o fluxo do app. |
| 10 | Senhas | O servidor usa PBKDF2 com sal individual. A revisão manteve a compatibilidade com as contas atuais. |
| 11 | Tentativas repetidas | Mantidos os limites de autenticação, de envio de códigos e da API. |
| 12 | Automação abusiva | Mantidos os limites de requisições e as cotas por conta. Não foi imposto CAPTCHA em todos os acessos. |
| 13 | Consultas SQL | Valores de usuário são vinculados por parâmetros nos fluxos revisados. |
| 14 | Validação | A API exige identificador de mensagem do tipo texto no formato esperado, valida as funções das mensagens e limita o corpo dos pedidos. |
| 15 | Conteúdo e URLs | Mantidos o escape de texto e os filtros de links. O site limita alteração da URL-base e a inclusão de objetos. Nomes de arquivos perdem caracteres de controle e de inversão visual. |
| 16 | Arquivos | O servidor verifica formato, assinatura e tamanho das partes binárias do chat. Até quatro arquivos e 6 MB combinados após o preparo. A validação não equivale a uma varredura antivírus. |
| 17 | Respostas da API | Mantidas as respostas de erro limitadas. A nova informação pública de disponibilidade do chat temporário é booleana. Conteúdo temporário fica fora do registro de recuperação de respostas, imagens e áudio. |
| 18 | Cabeçalhos | Reforçadas as respostas da API com HSTS, bloqueio de políticas antigas entre domínios e restrição de recursos do dispositivo. A API já restringe origens, cache, inclusão em quadros e interpretação de tipos. |
| 19 | HTTPS | Site, API e instalação usam HTTPS. A política HSTS adicionada vale para a API. O host estático é administrado pelo GitHub Pages. |
| 20 | Dependências | A auditoria npm de produção não apontou vulnerabilidades conhecidas nesta revisão. Os testes conferem a integridade dos arquivos locais de terceiros. A auditoria npm não inclui todo o ecossistema Android. |

## Conferência a cada atualização

- Rodar `npm ci --ignore-scripts`, `npm audit --omit=dev` e `npm test` na pasta `revolutx`, com Node compatível com `node:sqlite`.
- Conferir a lista pública de arquivos e as credenciais configuradas apenas no servidor. Revisar acessos aos registros e alertas no provedor.
- Verificar login, recuperação, revogação, separação entre contas, limites de upload e proteção de campos de plano.
- Enviar texto e foto em ambiente de teste, verificar o contexto do segundo pedido e encerrar durante uma resposta. Conferir a ausência do conteúdo no histórico, na sincronização e no armazenamento local. Repetir após recarga e após 30 minutos sem atividade.
- Conferir o contador de uso sem conteúdo recuperável para mensagens e mídia temporárias. Conferir a recuperação de uma conversa comum.
- Conferir as versões em texto e HTML dos dois códigos, sem imagem, anexo ou rastreamento. A foto do remetente é exibida pelo cliente de e-mail. Para verificar a entrega, usar uma caixa de teste autorizada e conferir a pasta de destino e os resultados de autenticação do original.
- Depois de compilar, executar `python3 android/stage.py --check`, conferir assinatura e alinhamento do APK e comparar o arquivo publicado. Validar o site e o estado da API após a publicação.

## Limites do chat temporário

A conversa fica em memória na página. Sair, recarregar ou ficar 30 minutos sem interagir descarta esse estado. Se o sistema suspender a aba, o prazo é verificado na retomada. A pesquisa externa, as memórias e a recuperação de respostas ficam desativadas. Os provedores de IA processam os pedidos e podem ter políticas próprias de retenção. Permanecem os registros técnicos de uso e as cópias que a pessoa escolher salvar ou compartilhar.

## Referências técnicas

- [OWASP, proteção de APIs REST](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html)
- [OWASP, envio de arquivos](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
- [Google, envio de mensagens pelo Gmail](https://developers.google.com/workspace/gmail/api/guides/sending?hl=pt-BR)
