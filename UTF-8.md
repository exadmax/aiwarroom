# UTF-8 no AI War Room

O texto do projeto usa UTF-8 de ponta a ponta. Acentos e cedilha do português fazem parte do conteúdo e não devem ser removidos para contornar problema de codificação.

## Arquivos

- Salve código, Markdown, HTML, CSS e demais arquivos de texto em UTF-8, sem BOM.
- Em HTML, declare `<meta charset="utf-8">`.
- Configure o editor para UTF-8 antes de abrir e salvar arquivos existentes.

## JSON

- Gere e leia JSON como UTF-8.
- Ao enviar JSON por HTTP, use `Content-Type: application/json; charset=utf-8` quando o cliente ou servidor permitir declarar o charset.
- Não transforme texto acentuado em entidades ou remova acentos só para transportar o conteúdo.

## Terminal

- Configure o terminal e o shell para UTF-8 ao executar comandos e ler logs.
- Se a saída aparecer com caracteres trocados, corrija a codificação do terminal ou da ferramenta; não altere o conteúdo para ASCII.

## Teste de ida e volta

`functions/utf8.test.js` gera um texto em português brasileiro a partir de escapes Unicode no código-fonte. Assim, o valor esperado não depende de como o arquivo de teste foi interpretado ao ser aberto.

O teste compara os caracteres exatos depois de:

1. codificar o texto em bytes UTF-8 e decodificá-lo de volta;
2. serializar o texto em JSON e fazer o parse do resultado.

Rode com:

```sh
npm --prefix functions test
```

## Limites do teste

O teste cobre a ida e volta local em Node.js e JSON. Ele não cobre configuração de terminal ou editor de cada pessoa, fontes e renderização, normalização Unicode entre formas equivalentes, nem o comportamento de serviços externos.
