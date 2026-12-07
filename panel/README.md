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
