[x] fazer uma conexão direta com o spotify via api, para adicionar musica a call em tempo real, com queue, repeat queue e tudo mais.
    → "Rádio da sala" (botão ♪ no dock da call): busca, fila, tocar a seguir, repetir fila/faixa, pular, voltar,
      arrastar a posição, tirar da fila. Cada um ouve no próprio Spotify, sincronizado. Setup no DEPLOY.md, seção 2.
[x] criação de conta
[x] criacao de servidores
[x] funcao de atualizar aplicativo: se eu atualizar o aplicativo, aparecer pro meu amigo que o app precisa ser atualizado ai ele clica em atualizar e todas as alterações sejam instaladas, para que ele nao tenha que instalar de novo o app atualizado.
    → npm run release:win + subir server/updates/ pro servidor. Aparece "Atualizar para x.y.z" na hora pra quem está com o app aberto.
[~] deploy do projeto
    → pronto pra subir: Dockerfile + deploy/docker-compose.yml (com HTTPS automático) + DEPLOY.md.
      Falta: alugar a VPS, apontar o domínio e rodar `docker compose up -d --build`.
[ ] postar esse projeto no linkedin
    → rascunho do post está na conversa com o Claude; falta gravar um vídeo curto da call/rádio e postar.
[x] mudar o nome do app se ja tiver um app com esse nome
    → "Elo" já existia (elo.now, app de chat com voz; e a bandeira de cartão). Agora é **Sintonia**.
[x] melhorar a forma de call, sem ser por codigo, tipo o discord, so cria a chamada e liga, ou cria um canal de voz no servidor
[x] em uma ligacao, quando a pessoa falar, nao vai ficar uma bordinha verde, que nem do discord, faça algo mais criativo e unico, um balaozinho de fala pequenininho, sei la
    → balãozinho na cor da pessoa, com barrinhas que seguem o volume da voz.
[ ] importar um servidor do Discord (ex.: o Wakanda) pra não ter que recriar do zero na Sintonia
    → ideia principal: no Discord, Configurações do servidor → Modelo de servidor → "Gerar modelo" dá um link
      discord.new/XXXX. Na Sintonia, "Criar servidor → Importar do Discord", cola o link e o servidor da Sintonia
      lê o modelo pela API do Discord (GET /guilds/templates/{código}) e recria: nome, canais de texto e de voz na
      mesma ordem, tópicos dos canais. As categorias do Discord viram só ordem (aqui é "texto" e "voz").
      Conferir antes: se esse endpoint responde sem token de bot.
    → plano B (traz mais coisa): um bot do Discord (token no .env do servidor) convidado pro Wakanda lê o servidor
      direto: ícone, canais e, se quiser, as últimas mensagens de cada canal (precisa ligar o intent de conteúdo de
      mensagem no painel do Discord). Mensagens de quem ainda não tem conta aparecem como "importado do Discord".
    → o que NÃO dá pra trazer: as contas e os cargos personalizados (aqui só tem dono/admin/membro). Cada amigo
      cria a conta e entra pelo convite da Sintonia, que dá pra mandar no próprio Discord.
