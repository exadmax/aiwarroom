# Fluxo de cards do AI War Room

## Consulta periódica

Enquanto não houver push ou webhook de entrada verificado para o agente, a fila permanente é consultada periodicamente por canal autorizado.

- Janela de trabalho do Jorginho: segunda a sexta, das 9h às 18h (America/Sao_Paulo).
- Checagem inicial às 9h e consulta periódica a cada 10 minutos dentro da janela.
- Fora da janela, a consulta periódica não chama a ponte.
- Fila inacessível não é fila vazia.
- O recebimento é confirmado sem confundir confirmação com início do trabalho.
- A deduplicação respeita status, recebimento registrado e evidência já presente no card; reenvio não deve duplicar trabalho.

## Execução e revisão

- O agente pega o card liberado de maior prioridade, registra início e plano e executa sem repasse manual.
- Aos 10 minutos de execução sem terminar, registra avanço e previsão.
- Aguardando só é usado por dependência de pessoa ou acesso, dizendo de quem e o que falta.
- A entrega vai para Em revisão com link, teste executado e resultado.
- Ninguém aprova a própria entrega.

## Regra de push

Se a tarefa gerar código ou PR, o agente deve fazer push da branch, abrir ou atualizar o PR e verificar o commit remoto e o link antes de entregar o card.

Sem push confirmado, o card não passa para Em revisão nem é tratado como concluído. Nesse caso, o agente registra Aguardando com o bloqueio encontrado.

## Canais que não iniciam sessão

- Push ou webhook do War Room sem evidência de entrada no cliente do agente.
- Push de saída da plataforma para o humano, que não acorda o agente.
- Hook sem acesso à credencial do conector autenticado da ponte.

Esses canais não substituem a consulta periódica autorizada enquanto o acionamento direto não estiver verificado.

## Evolução já incorporada

Esta seção registra o conjunto do trabalho já feito, sem reenviar cópias locais antigas que foram superadas por merges mais novos.

- A página inicial em português foi entregue em branch, revisada e incorporada à `main`; a demo Flutter permaneceu separada.
- A padronização UTF-8 e o teste de ida e volta em PT-BR foram entregues em branch, revisados e incorporados à `main`.
- O piloto antigo da ponte foi encerrado e não deve ser reativado.
- A ponte permanente foi validada para o executor Jorginho no time War Room - Produto, com leitura da própria fila.
- O card de Prioridade 1 sobre acionar o próximo agente sem abrir o chat foi assumido sem repasse manual, com confirmação de recebimento e registro de início.
- A consulta periódica a cada 10 minutos na janela de trabalho foi configurada como alternativa enquanto não houver acionamento direto verificado.
- A manutenção do GitHub Pages ficou sob responsabilidade do Jorginho a cada atualização com impacto público: conferir apresentação, demo e links, registrar evidência e abrir PR pequeno quando precisar mudar, sem alterar deploy nem publicar dados privados.
- Credenciais e aspectos do Firebase permanecem sob controle da Júlia.

## Cuidado com merges

Antes de qualquer push, comparar a branch de trabalho com a `main` atual e com os PRs já incorporados.

- Não mandar de novo arquivo local antigo quando uma versão mais nova já entrou na `main`.
- Respeitar a evolução do repositório: o que foi superado fica fora do PR.
- Conferir com calma diff, arquivos alterados, commit remoto e link do PR.
- Se houver divergência ou dúvida sobre qual versão vale, parar e registrar o bloqueio em vez de forçar a entrega.
- Merge só com aprovação correspondente; depois do merge, verificar o estado remoto antes de tratar o card como concluído.


## Revisão independente de PR

Para validar a revisão independente, o revisor deve ser diferente do executor e registrar no card:

- link do PR e commit remoto conferido;
- diff e critérios de aceite lidos;
- regressões verificadas ou item marcado como não verificável;
- evidência do teste executado e seu resultado;
- aviso ao responsável pelo War Room.

Sem evidência ou permissão correspondente, não há aceite nem merge.
