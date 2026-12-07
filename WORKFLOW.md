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
