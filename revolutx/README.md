# Revolutx Studio

Estúdio de IA em português, independente do bot do Discord. Inclui conversa com streaming, histórico pesquisável, roteiros de escrita, programação e análise, memória explícita, anexos de texto e instalação como aplicativo web.

## Publicação

O site é estático. O diretório `revolutx/` deste repositório já é o conteúdo publicável. O workflow de GitHub Pages da conta publica a pasta junto com o restante do site.

Para importar no Netlify, escolha este repositório e a branch `main`. Use `revolutx` como **Base directory**, deixe **Build command** vazio e defina **Publish directory** como `.` (relativo à base). Também é possível enviar diretamente a pasta que contém `index.html`. O arquivo `netlify.toml` inclui os cabeçalhos e a política de atualização do service worker. As rotas usam fragmentos, inclusive ao reabrir uma conversa.

Para desenvolvimento, abra um servidor HTTP dentro da pasta, por exemplo com `python -m http.server 8000`. A instalação e o carregamento offline exigem HTTPS ou localhost.

## Conta e motores

- **Nuvem** usa a autenticação do Puter e GPT-4.1 mini, com streaming. A franquia e a cobrança pertencem à conta do visitante. A integração não requer uma chave da proprietária do site. A janela de login abre após o visitante selecionar “Continuar com Puter”.
- **No dispositivo** usa Qwen2.5-0.5B-Instruct quantizado com Transformers.js em WebAssembly. O primeiro uso precisa de conexão e aproximadamente 520 MB de download, além de memória livre para executar o modelo. O visitante escolhe quando baixar. Navegadores podem remover arquivos do cache para liberar espaço.
- A lógica de geração, o modelo e as instruções da assistente estão em `js/engine.js`. O fluxo local está em `js/local-model.js`. A configuração inicial usa Puter e Qwen. Para adicionar um provedor que exija uma chave da proprietária, implemente a chamada em uma função de servidor com autenticação e limites de uso. Guarde a chave nas variáveis privadas do serviço de hospedagem.
- A conta e o armazenamento em nuvem são específicos da origem. Mantenha o mesmo endereço para sincronizar entre dispositivos. O acesso pelo GitHub Pages e pelo Netlify pode criar espaços separados.

## Histórico, privacidade e instalação

Cada mensagem, memória e favorito é um registro independente no IndexedDB. Ao entrar, os registros da conta também são sincronizados no armazenamento KV do Puter. O histórico de visitante permanece separado. A sincronização recupera alterações pendentes quando o serviço volta. A busca percorre as mensagens, além dos títulos.

Só entram no contexto as lembranças ativas com a opção geral ligada. Salvar uma resposta como memória exige confirmação do texto. Anexos suportados são arquivos de texto de até 48 KB. A seleção do modelo determina quanto do histórico e do anexo cabe na entrada.

O manifesto inclui ícones e atalhos. No Android e no computador, use a opção de instalação do navegador. No Safari do iPhone, use Compartilhar e Adicionar à Tela de Início. Esta distribuição é uma PWA. A abertura do aplicativo e a consulta aos dados locais podem funcionar sem conexão após a primeira visita.

## Créditos

Marca, interface e esculturas desenvolvidas para o Revolutx. Manrope está disponível sob a SIL Open Font License em `fonts/OFL.txt`.
