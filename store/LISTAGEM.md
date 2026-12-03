# Sintonia na Microsoft Store: o que colar em cada campo

Primeira fase: **pública, mas só por link**. Aparece para quem tem o endereço,
não aparece na busca. O que está entre `< >` só você pode preencher.

## Antes de enviar

1. ~~`store/identity.json` preenchido~~ (feito em 02/12/2026). O nome fica reservado
   por 3 meses: envie o app até o fim de fevereiro de 2027. Gere o pacote com
   `npm run dist:store`.
2. Servidor novo no ar (`fly deploy --ha=false`): `/termos` e `/privacidade`
   precisam abrir. Com `CONTACT_EMAIL`, `OPERATOR_NAME` e `ADMIN_USERS` definidos.
3. Duas contas de demonstração criadas por você no servidor de verdade, num
   servidor da Sintonia só delas, com algumas mensagens.

## Preço e disponibilidade

| Campo | Valor |
|---|---|
| Mercados | Brasil (dá para ampliar depois) |
| Público | Público |
| Detectabilidade | Disponível, mas **não detectável** na Store → **somente link direto** |
| Preço | Gratuito |
| Avaliação gratuita, compras no app | Não |

## Propriedades

| Campo | Valor |
|---|---|
| Categoria | Social |
| Coleta ou transmite informação pessoal | **Sim** |
| Política de privacidade | `https://sintonia-b8a44a.fly.dev/privacidade` |
| Site | `https://sintonia-b8a44a.fly.dev` |
| Contato de suporte | `<e-mail público de suporte>` |
| Requisitos mínimos | Microfone (recomendado), Windows 10 2004 ou mais novo, x64 |

## Classificação etária (questionário IARC)

Responda pelo que o app é, não pela nota que você quer:

- Tipo: **comunicação / rede social**.
- Violência, sexo, drogas, jogo, linguagem **produzidos pelo app**: não.
- As pessoas interagem ou trocam conteúdo: **sim** (texto, imagem, voz, vídeo, tela).
- Há denúncia, bloqueio e moderação: **sim**.
- Compartilha a localização com outras pessoas: não.
- Compras digitais: não.
- Navegador de internet sem restrição: não (links abrem no navegador da pessoa).

## Página da Store (português do Brasil)

**Nome:** Sintonia Voz ("Sintonia" já é de outra pessoa na Store). ID da Store: `9NWJS2B5NJKR`

**Descrição curta**

> Voz, texto e tela para o seu grupo, com cancelamento de ruído e quem está falando por cima do jogo.

**Descrição**

> A Sintonia é o lugar do seu grupo: servidores com canais de texto e salas de voz, mensagem privada e transmissão de tela.
>
> Entre numa sala e fale. O cancelamento de ruído tira ventilador e teclado, e a sobreposição mostra no canto da tela quem está falando, sem roubar clique nem foco do jogo.
>
> Transmita um programa com o som só dele: quem assiste ouve o jogo, e não a própria voz de volta.
>
> Você decide quem chega perto: bloqueie, denuncie, bana do servidor. E pode baixar tudo que a Sintonia guarda sobre você ou apagar a conta, direto no app.

**Recursos (um por linha)**

- Salas de voz com cancelamento de ruído
- Transmissão de tela com o som só do programa
- Sobreposição com quem está falando
- Canais de texto, chat na sala de voz e mensagem privada
- Imagens direto da área de transferência
- Bloqueio, denúncia e banimento
- Conta sem e-mail nem telefone

**Palavras-chave:** voz, chat, call, jogos, transmissão, amigos, servidor

**Imagens:** `store/prints/*.png` (1600×900) e `store/logo-300.png`.

**Não use** marcas de terceiros (nome de jogo, de outro app ou de serviço de
música) no nome, nas palavras-chave ou nas imagens.

## Notas para certificação (em inglês, é o que o revisor lê)

> Sintonia is a voice/text chat app for small groups. Sign-in is required.
>
> Demo accounts: `<user 1>` / `<password 1>` and `<user 2>` / `<password 2>`. Both are members of the same demo server. To test a call, sign in on two devices and open the voice room "Partida".
>
> User-generated content: terms must be accepted at sign-up (also at https://sintonia-b8a44a.fly.dev/termos). Right-click any message, person or server → "Denunciar" (report) or, for a person, "Bloquear" (block). Server admins can remove and ban. Reports go to the operator's queue, who can remove content or suspend accounts. Account deletion and data export: Settings → "Conta e segurança".
>
> The in-game overlay is a regular always-on-top, click-through window. The app does not inject code into other processes, hook input or read other processes' memory.
>
> Updates come only from the Store; the Store build has no self-updater.

**Por que `runFullTrust`** (o Partner Center pergunta)

> Sintonia is an Electron (Win32) desktop app. Full trust is required to run the packaged Win32 executable and two small bundled helpers: one captures the audio of the program the user chose to stream (WASAPI process loopback API), the other checks whether the foreground window is full screen, to show the in-game overlay. Nothing is installed outside the package, and no elevation is requested.

## Depois de aprovado

- O link da página vai em `VITE_STORE_URL` no `.env.production`, e o aviso de
  atualização bloqueada pelo Smart App Control passa a mandar para lá.
- Versão nova: aumente `version` no `package.json`, `npm run dist:store`, envie
  o pacote. Publique o **servidor antes** do app.

## Antes de abrir para todo mundo (fase 2)

- TURN próprio ou pago: hoje voz e vídeo vão de PC para PC, então quem está na
  mesma sala consegue descobrir o IP dos outros.
- Servidor maior que a máquina de 256 MB e backup automático do banco.
- Alguém olhando as denúncias todos os dias.
