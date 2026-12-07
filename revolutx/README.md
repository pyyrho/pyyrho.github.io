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

## Hospedar a IA na sua própria conta

O site público já pode conversar com a IA do Puter e executar o Qwen no aparelho. Para oferecer um motor compartilhado que possa responder a visitantes sem login, a pasta inclui um Worker da Cloudflare com Llama 3.3 70B, respostas em streaming e limite de dez solicitações por minuto por endereço IP, aplicado por localidade do Worker.

1. Escolha Workers Free na sua conta Cloudflare. O serviço Workers AI inclui uma franquia diária de 10.000 neurônios. A capacidade em mensagens depende da extensão das entradas e respostas. Consulte a [documentação de preços](https://developers.cloudflare.com/workers-ai/platform/pricing/).
2. Na pasta `revolutx`, execute `npx wrangler@4 login` e depois `npx wrangler@4 deploy`. O arquivo `wrangler.jsonc` declara as conexões com Workers AI, o limitador de uso e os arquivos do aplicativo. O Worker publica o site e responde em `/api/chat`.
3. O aplicativo encontra o motor automaticamente em seu endereço `workers.dev`. Para acessá-lo pelo GitHub Pages ou Netlify, defina `workerOrigin` em `js/hosting.js` com o endereço HTTPS do Worker. Para o Netlify, acrescente também a origem pública exata de seu site em `ALLOWED_ORIGINS`, separada por vírgula. Publique as alterações.
4. Confira em Configurações se a opção Nuvem do estúdio aparece. A hospedagem compartilhada usa a franquia da sua conta Cloudflare. O limite por IP reduz rajadas de solicitações e a franquia é compartilhada por todos os visitantes. Nenhum segredo precisa estar no código do navegador.

## Créditos

O emblema foi fornecido pela pessoa responsável pelo Revolutx. A abertura e a escultura metálica seguem seu contorno. Manrope está disponível sob a SIL Open Font License em `fonts/OFL.txt`.
