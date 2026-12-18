# Protótipo: análise de agachamento livre

Página web estática para testar a análise de movimento do agachamento livre.

- Detecção de pose no próprio aparelho (MediaPipe Pose Landmarker, arquivos em `vendor/`).
- Duas vistas por análise (lateral e frontal), nota de 0 a 100 por repetição, segmentos em verde, amarelo e vermelho.
- Modo professor: grava ou importa, revisa, responde às pendências, corrige pontos e aprova.
- Modo aluno: grava com guia e checklist, envia o arquivo ao professor e importa o relatório aprovado.
- Os dados ficam no navegador de cada aparelho; a troca entre aluno e professor é por arquivo (por exemplo, pelo WhatsApp, como documento).

Critérios, faixas e pesos seguem a especificação do agachamento livre. As faixas são de partida e devem ser calibradas no teste.
