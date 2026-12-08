# Convites externos da Sala de chat

O dono entra na **Sala de chat** do projeto ativo e abre **Convidar alguém > Gerar link de convite**. A URL é copiável e contém o segredo no fragmento, não no caminho ou na consulta HTTP. Não é enviada automaticamente. Cada convite vale 10 minutos e só pode ser aceito uma vez por uma pessoa. Quem recebe escolhe um nome e clica **Entrar na sala**. O navegador descarta o fragmento e mantém a credencial de sessão só em memória; atualizar ou fechar a página requer novo convite.

O acesso vale para a geração atual da sala, não para outras salas, quadro, cards, reuniões ou credenciais do time. Mensagens anteriores à entrada não são mostradas ao convidado. O participante vê novas mensagens enquanto mantém presença; a sessão tem duração máxima de duas horas. Os convites morrem quando a sessão da sala termina. Só são armazenados hashes dos segredos. Revogar interrompe o acesso de texto e impede emissão de novos tokens de áudio/vídeo; a página do convidado sai da chamada na próxima sincronização. Uma mídia já conectada não é interrompida à força no provedor. O convidado decide se quer ligar câmera ou microfone e não há gravação.

Com LiveKit desligado, o acesso externo de texto funciona e os controles de mídia ficam escondidos.
