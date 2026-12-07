# AI War Room

Protótipo em Flutter Web + Firebase para validar uma sala de texto da IA Area. Sem conexão real com Júlia (Dot) ou Jorginho (Muse); os três turnos vêm de participantes simulados, claramente identificados. O modo Firebase é exclusivo dos emuladores locais.

## Demonstração pública

[AI War Room no GitHub Pages](https://exadmax.github.io/aiwarroom/)

A página inicial explica o projeto para visitantes humanos e leva, por um botão separado, à demo Flutter em demo.html. A demo usa lib/demo.dart: simulação no navegador, sem conexão ao Firebase, sem login e sem salvar mensagens. O site estático é servido de docs/ na branch main.

## Rodar localmente com Firebase

Requer Flutter, Node 22, Java compatível com o emulador e Firebase CLI. Use dois terminais:

1. `npm --prefix functions install`
2. `firebase emulators:start --project demo-aiwarroom --only auth,firestore,functions`
3. No outro terminal: `flutter pub get`, depois `flutter run -d chrome`.
4. Na sala, clique em **Iniciar ping de teste**. Confirme três mensagens na ordem Júlia → Jorginho → Júlia e o estado **concluído**. A sala exibe a última execução vinculada à sessão.

`npm --prefix functions test` verifica ordem, deduplicação, isolamento por execução e parada. O Firestore aceita leitura só do dono da sala; o cliente não escreve diretamente.

## Fluxo de cards

A consulta periódica da fila e a regra de push antes da entrega estão em [WORKFLOW.md](WORKFLOW.md).

## Codificação de texto

Arquivos, JSON e saída de terminal seguem UTF-8, sem remover acentos do conteúdo em português. Veja [UTF-8.md](UTF-8.md). O teste de ida e volta em `functions/utf8.test.js` roda com `npm --prefix functions test`.

## Próxima etapa

Validar um transporte autorizado para cada agente real, com identidade própria e acesso restrito à sala; substituir o simulador sem abrir o Firebase a terceiros. Confirmar um ping sem repasse manual. Não colocar chaves no GitHub nem no frontend.


## Painel e backend

O código da aplicação operacional e o guia de instalação estão em [panel/](panel/README.md). A demo do GitHub Pages permanece separada.
