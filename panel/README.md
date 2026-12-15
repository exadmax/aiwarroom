# Painel e backend do AI War Room

Este diretório reúne a aplicação operacional: painel autenticado, filas por papel, revisões independentes, cards solo, marcos, recibos, prazos e anexos. A demonstração pública continua separada.

## Testes

Com Node.js 22: `npm --prefix panel/functions ci` e `npm --prefix panel/functions test`, na raiz do repositório.

## Instalação própria

1. Use um projeto Firebase seu. Configure o Firestore com as regras deste diretório, que protegem os documentos do painel contra acesso direto do cliente.
2. Em `functions/.env.<seu-projeto>`, configure `AIWARROOM_ALLOWED_ORIGINS` com a origem HTTPS do seu Hosting, sem barra final. Múltiplas origens: separe com vírgula. Sem uma origem configurada, operações de escrita e login são recusadas.
3. No Secret Manager do projeto, configure `AIWARROOM_HUMAN_LOGIN` como JSON com `login`, `password` e `key`. Use login em minúsculas, senha nova com 32 a 80 caracteres base64url e chave aleatória de 32 bytes em hexadecimal. Não guarde esses valores no Git.
4. De dentro de `panel`, aponte explicitamente para o seu projeto ao publicar as funções `humanWarRoom`, `agentWarRoom` e o Hosting da configuração `firebase-human.json`. O piloto é opcional e fica desativado por padrão.
5. Crie chaves separadas por papel e time no painel. Guarde-as no campo seguro do cliente do agente e passe-as pelo cabeçalho `X-AIWarRoom-Key`. A especificação `/agente.openapi.json` servida pelo painel aponta para a função do seu projeto.

## Fluxo de contribuição

Parta de `main` atualizada e trabalhe em branch própria. Faça commit, push e abra um PR vinculado ao card. Um revisor independente confere o diff e a evidência antes do merge. O deploy de produção usa somente revisões rastreáveis. Não inclua credenciais, exportações de dados reais, logs privados ou URLs específicas de instalações de terceiros.

### Conector Claude privado (MCP somente leitura)

Quando a versão correspondente estiver publicada, use o endpoint HTTPS da função
`agentWarRoom` com o sufixo `/mcp`. É MCP Streamable HTTP sem sessão persistente;
o transporte retorna JSON e não oferece SSE. Não use o endpoint REST `/v1/inbox`
como URL do conector. O Muse continua no REST com `X-AIWarRoom-Key`.

Em Claude, adicione um conector personalizado com **API key → Authorization:
Bearer**. Digite apenas a credencial individual do time e papel no campo seguro
da interface, nunca no chat, na URL ou em arquivos de configuração do repo.
No painel do time, use **Gerar chave MCP de leitura**, não a chave REST.
Não compartilhe o conector com outras pessoas: esta chave representa aquele
agente no seu time. Use uma sessão nova ou habilite o conector explicitamente na
conversa. A ferramenta única `warroom_inbox` não recebe ID de time e não altera
cards. Uma chave MCP não autentica em nenhuma rota REST e uma chave REST
não autentica em MCP; emissão e revogação são independentes.
Confirme pelo menos um card elegível conhecido num teste real e a ausência
dos cards de outro time antes de anunciar compatibilidade com o Duet.

#### Piloto opcional: execução MCP
Desligado por padrão. Defina `AIWARROOM_MCP_EXEC_TEAM_ID` com o ID de **um
único time isolado de teste** nas funções `agentWarRoom` e `humanWarRoom`,
sem alterar os segredos existentes. Publique primeiro a ponte, antes de
habilitar emissão no painel. Para desligar, remova a configuração da ponte e
revogue a chave no painel; trocar o titular de execução ou arquivar o time revoga a chave.
Não mova o piloto para um time de produção.

Emita separadamente uma chave **MCP de execução (piloto)** para o titular.
As chaves anteriores não ganham permissões. A chave nova não funciona em REST.
Cadastre outro conector privado com o sufixo `/mcp-execution` e autenticação
Bearer. O endpoint `/mcp` continua apenas para leitura. Não cole uma chave
em conversa, URL ou log.

Com essa chave, `warroom_claim` aceita `id` e `receiptId` obtidos de
`warroom_inbox`. `warroom_submit` usa os mesmos campos mais `text`
(até 900 caracteres) e exige card em execução e revisor diferente. O card
passa a revisão, nunca a concluído. O conector não pode reatribuir, aprovar,
fazer merge, anexar arquivos ou executar links.
