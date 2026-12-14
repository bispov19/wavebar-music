<p align="center"><img src="icons/wavebar-music-mark.svg" width="128" alt="Wavebar Music icon"></p>

# Wavebar Music

**A media control for the GNOME Shell panel, with a progress ring colored by the album cover, synchronized lyrics and a waveform seek bar.**

![Expanded pill with the progress ring](store/screenshots/02-panel-pill.png)

| Card | Light theme | Preferences |
| --- | --- | --- |
| ![Card with lyrics and waveform](store/screenshots/01-card.png) | ![Light theme](store/screenshots/03-card-light.png) | ![Preferences](store/screenshots/04-preferences.png) |

## Description

Wavebar Music is a native GNOME Shell extension that shows what is playing in the top bar. It works with any MPRIS player, such as Spotify, Deezer, VLC and web browsers, and only appears while a player is active.

The panel indicator is a small pill with animated bars, or a wider one with the album cover, title and artist. Long titles glide slowly with faded edges. The compact pill can also expand when you hover over it or when the track changes. Around the pill, a thin ring follows the song's progress in the main color of the album cover; it is hidden for live streams.

Left-click the pill to pause or resume. Right-click it to open a card with the cover, lyrics that scroll along with the song, a waveform you can click or drag to seek, playback controls, shuffle, repeat and the volume of the app that is playing. With more than one player, switch between them in the card.

The card has light and dark themes and can follow Blur my Shell. Every setting applies instantly, and the GNOME animation setting is respected.

Lyrics come from lrclib.net: the title, artist, album and duration of the current track are sent to that service to find them when the card is open. Covers given as web addresses are downloaded from the address provided by the player.

The settings window is in Portuguese.

---

## Em português

Controle de mídia universal para o painel do GNOME Shell 51.

- Funciona com **qualquer player MPRIS**. Foi testada com Spotify, Deezer, YouTube Music Desktop, Firefox, Brave, Vivaldi (e outros navegadores Chromium) e VLC.
- Ícone em forma de **pílula com 3 barrinhas** que animam enquanto algo toca. Ele só aparece quando há um player ativo.
- Dois **modos de exibição** do ícone: **compacto** (só as barrinhas) e **expandido** (capa redonda + título e artista + barrinhas; fundo neutro, com a cor de destaque só nas barrinhas e no anel da capa). Títulos longos deslizam devagar e suavemente, com pausa no início e no fim e esmaecimento nas bordas. Pausado, capa e título ficam apagados. No compacto, a pílula pode expandir ao passar o mouse ou por alguns segundos ao trocar de faixa.
- **Contorno de progresso** em volta da pílula: começa no topo e dá a volta acompanhando o tempo da música, na **cor dominante da capa**, que muda a cada faixa com transição suave, e um brilho discreto. Sem capa, usa a cor de destaque (a mesma das barrinhas). Some em transmissões ao vivo.
- Opção de **ocultar o ícone do painel superior** (para quem usa o wavebar-music-pill na Orla Dock).
- **Clique esquerdo** no ícone: pausa o que estiver tocando, em qualquer player (se houver vários tocando, pausa todos). O clique seguinte retoma exatamente os que ele pausou; se não houver nenhum, retoma o último player usado.
- **Clique direito** no ícone (ou Enter/Espaço com o ícone focado): abre o card com a capa, o título, o artista, o player, a **letra com rolagem automática**, a **onda de progresso** (clique ou arraste para pular) e os controles.
- **Card compacto** (cerca de 300 × 310 px): miniatura da capa com título, artista e player ao lado, letra, onda com os tempos nas pontas, controles e volume. O tamanho nunca muda, e textos longos deslizam até o fim em vez de serem cortados.
- Botões **Aleatório** (à esquerda) e **Repetir** (à direita) no card. O Repetir alterna entre não repetir, repetir a lista e repetir a música. Ligados, ficam na cor de destaque. Aparecem quando o player oferece a opção: Spotify, Deezer e VLC têm; navegadores não. Se o player só oferece um dos dois, o outro lado fica vazio para o play/pause continuar centralizado.
- **Volume do app** logo abaixo dos controles: ajusta só o volume do player mostrado no card (o mesmo de Configurações › Som › Níveis de volume). O volume geral continua no painel do GNOME e nas teclas de volume. Clique no ícone para silenciar/ativar o app; a porcentagem aparece enquanto você ajusta. Se o app não tiver áudio aberto no momento (ex.: navegador pausado), o slider fica apagado.
- **Tema claro e escuro**, com integração ao **Blur my Shell**.
- Com vários players, use as setas ao lado do nome do player para alternar. Clicar no nome traz a janela do player para a frente.

As letras vêm do [LRCLIB](https://lrclib.net).

## Instalação

```bash
./scripts/install.sh
```

Isso empacota a extensão com `gnome-extensions pack` e a instala em `~/.local/share/gnome-shell/extensions/wavebar-music@vinicius/`.

No **Wayland** o Shell só carrega código novo de extensão depois de um **logout/login**. Depois do login, ative a extensão:

```bash
gnome-extensions enable wavebar-music@vinicius
```

Preferências: app **Extensões** → Wavebar Music → ⚙. A janela tem duas páginas: **Geral** (ícone no painel, tema, Blur my Shell, cache) e **Sobre** (versão, licença, repositório e créditos). Também abre com:

```bash
gnome-extensions prefs wavebar-music@vinicius
```

## Ícone no painel

| Opção | O que faz |
|---|---|
| **Mostrar indicador no painel superior** | Desligado, a pílula sai do painel com uma transição (o indicador é destruído; volta ao mesmo lugar quando religada). O card abre pelo ícone, então ele também fica inacessível enquanto a opção estiver desligada. |
| **Modo de exibição** | Compacto (só as barrinhas) ou Expandido (capa + título/artista + barrinhas). Sem faixa para mostrar, a pílula volta ao compacto. |
| **Largura máxima da pílula expandida** | 140 a 320 px (padrão 220). O que passar disso rola ou é esmaecido na borda. |
| **Expandir ao passar o mouse** | Só no compacto: expande enquanto o mouse estiver no ícone. |
| **Expandir ao trocar de faixa** / **Duração** | Só no compacto: expande por 2 a 10 s (padrão 4) quando a música muda, com ela tocando. Trocas rápidas renovam o tempo. |
| **Mostrar capa do álbum** | Capa redonda de 20 px. Sem capa, mostra um ícone de música neutro. |
| **Rolagem automática do título longo** | Rola o texto que não cabe (só com a música tocando). Desligada, só esmaece a borda. |

Tudo vale na hora, sem desativar a extensão. A rolagem e as transições respeitam a opção "Animações" da acessibilidade.

## Contorno de progresso

| Opção | O que faz |
|---|---|
| **Mostrar contorno de progresso** | Traço em volta da pílula (compacta ou expandida) que começa no topo, no centro, e fecha no mesmo ponto quando a música termina. Por baixo, um trilho translúcido mostra o caminho inteiro. Sem duração (rádio/ao vivo) ou se o player não informa a posição, o contorno some. |
| **Cor pela capa do álbum** | Ligada por padrão: o traço e o brilho usam a cor dominante da capa, que muda a cada faixa com uma transição suave (calculada uma vez por faixa, sem travar o Shell, e ajustada para ter contraste com o painel). A cor muda por faixa, não no ritmo do som: o MPRIS não entrega o áudio. Desligada, sem capa ou capa em preto e branco: a cor de destaque do sistema, exatamente a mesma das barrinhas e do anel da capa. |
| **Espessura** | Fina (2 px) ou média (3 px). |

O avanço é contínuo: a posição é amostrada a cada 0,5 s só enquanto toca (e relida do player a cada ~3 s) e o traço é extrapolado entre amostras, redesenhando só quando anda ¼ de pixel (≈8 vezes por segundo numa música de 4 min). Seek e troca de faixa animam o traço até a nova posição; pausado, nada roda.

## Aparência

| Opção | O que faz |
|---|---|
| **Tema do card: Automático** | Segue o Blur my Shell, se ele estiver desfocando menus. Senão, segue o tema claro/escuro do GNOME. |
| **Tema do card: Escuro / Claro** | Força o tema. Com o Blur my Shell ativo, o desfoque continua por trás e o card ganha um "vidro" na cor escolhida. |
| **Integrar com o Blur my Shell** | Usa o fundo desfocado, o estilo de popups (claro, escuro ou transparente) e o raio dos cantos configurados nele. A capa acompanha o raio, para os cantos ficarem concêntricos. |

O ícone do painel herda a cor do texto do painel, então funciona também com o painel transparente do Blur my Shell.

## Letras

- **Uma linha por vez:** com letra sincronizada (com tempos, formato LRC), só a linha cantada agora fica acesa, em **azul** (a cor de destaque, a mesma da onda e dos botões) e negrito, com transição suave; todas as outras ficam apagadas e a linha atual fica centralizada. Linhas em branco entre estrofes são só espaço: durante a pausa nenhuma linha acende. O destaque entra ~0,3 s antes do tempo da linha, para chegar junto com a voz. Se você rolar com o mouse, a rolagem automática pausa e volta sozinha depois de ~3 s.
- **A versão sincronizada vem primeiro:** a busca no LRCLIB tenta a busca exata (com álbum, com o álbum sem "(Deluxe)/(… Edition)" e sem álbum) e a busca por título e artista em variações do título (sem "feat.", "- From … Soundtrack", "(Ao Vivo)/(Live)", "- Remastered"…), e só aceita uma letra sem tempos quando não existe a sincronizada da versão que está tocando (mesma duração, com até 3 s de diferença, já descontado o crossfade).
- **Tempos conferidos:** o LRCLIB é colaborativo e tem letras mal cronometradas. Entre os registros da mesma música, vence o que tem outros independentes concordando com os tempos dele. Se só existir versão com outra duração (até 20 s), ela é usada com o aviso "Tempos de outra versão: pode haver diferença".
- **Crossfade:** com crossfade ligado (ex.: no Spotify), o player informa toda música até 12 s mais curta. A Wavebar deduz esse valor sozinha, por player, pelas últimas músicas, e procura a letra pela duração verdadeira.
- **Vários players:** cada player tem a própria posição, conferida com ele a cada 1 s enquanto o card está aberto; a letra é sempre a do player mostrado.
- **Letra sem sincronia:** aparece parada, linha a linha, toda no mesmo tom apagado (sem azul), com o aviso "Letra não sincronizada". A opção **Destaque aproximado para letras sem sincronia** (Preferências › Letras, desligada por padrão) distribui as linhas pela duração da faixa e mostra "Sincronização aproximada".
- **Player sem posição** (não informa `Position` no MPRIS): a letra aparece parada, sem destaque, com um aviso, e volta a destacar assim que ele informar.
- **Vídeos de navegador** como "Artista - Música (Official Video)", "Vídeo oficial" ou canais "VEVO"/"- Topic" são limpos antes da busca e na exibição.
- **Cache:** letras sincronizadas ficam guardadas; sem sincronia, a busca é refeita depois de 7 dias; "não encontrada", depois de 1 dia.
- **Fonte:** só o LRCLIB. Outras fontes gratuitas com tempos (como a API não oficial do NetEase) foram avaliadas e não trouxeram as letras que faltam no LRCLIB.

## Particularidades dos players (tratadas)

| Player | Comportamento | Como a Wavebar Music lida |
|---|---|---|
| Spotify | Demora 1–2 s para atualizar status e posição. Às vezes manda `Metadata` vazio entre faixas. Não avisa (`Seeked`) quando "anterior" reinicia a faixa. | Play/pause e seek otimistas, o `Metadata` vazio é ignorado e a posição é relida após ⏮/⏭. |
| Navegadores Chromium (Brave, Vivaldi, Chrome) | Sem `DesktopEntry`. Capa em arquivo temporário sem extensão. | O app é achado pelo processo (PID) ou pelo `StartupWMClass`. A capa carrega normalmente. |
| Apps Electron (YouTube Music, Deezer…) | Registram-se como `chromium.instanceN`. | O app é identificado pela `Identity` (e não pelo nome "chromium"). |
| Deezer (Flatpak) | Informa `DesktopEntry=deezer-desktop`, mas o app é `dev.aunetx.deezer`. | Busca por ID do app instalado. |
| Firefox | `Identity` = "Mozilla org.mozilla.firefox". | Usa o `DesktopEntry`. |

## Testar sem sair da sessão

A sessão aninhada roda um segundo GNOME Shell numa janela, com D-Bus e dconf próprios: nada do que você muda lá dentro vaza para a sua sessão.

```bash
./scripts/dev-nested.sh                 # abre a janela do devkit (Ctrl+C encerra)
HEADLESS=1 ./scripts/dev-nested.sh      # sem janela, para testes automáticos
```

**Players de verdade na sessão de teste.** A ponte MPRIS espelha os seus players (Spotify, navegadores…) dentro da sessão aninhada. Comandos dados lá controlam os players reais.

```bash
HEADLESS=1 BRIDGE=1 ./scripts/nested-restart.sh   # reinicia a sessão de teste já com a ponte
gjs -m scripts/mpris-bridge.js                    # ou só a ponte, com a sessão já aberta
```

**Diagnóstico direto na sua sessão.** Só leitura: mostra metadados, se a posição estimada bate com a real, a capa e a letra de cada player aberto.

```bash
gjs -m scripts/probe-players.js
```

**Player falso.** Útil para reproduzir um caso exato:

```bash
./scripts/nested-run.sh gjs -m scripts/fake-player.js
./scripts/nested-run.sh gjs -m scripts/fake-player.js --name deezer --identity Deezer \
    --desktop-entry deezer-desktop --title 'No Role Modelz' --artist 'J. Cole' --length 292
```

Outras ferramentas, todas com a sessão aninhada rodando:

| Script | Para quê |
|---|---|
| `scripts/nested-eval.sh 'código'` | Roda JavaScript dentro do Shell aninhado |
| `scripts/nested-screenshot.sh [png]` | Tira um print do Shell aninhado |
| `scripts/nested-sync-test.sh` | Regressão com seis players ao mesmo tempo, cada um com um mau comportamento real: linha da letra certa, nada de misturar players e nenhuma pausa sem clique |
| `scripts/nested-test.sh [ciclos]` | Testa robustez e vazamentos: ativar/desativar com o card aberto, timers, bloqueio de tela |
| `scripts/nested-stop.sh` | Encerra a sessão aninhada e a ponte |

`Eval` e `Screenshot` funcionam porque a extensão auxiliar `dev/wavebar-music-devtools@vinicius` liga o *unsafe mode*. Ela faz isso **só** quando `WAVEBAR_MUSIC_DEV=1`, variável que apenas o `dev-nested.sh` define, e nunca é publicada.

Testes da lógica pura (parser LRC, limpeza de títulos, onda, cache), sem precisar do Shell:

```bash
gjs -m tests/run.js
```

## Estrutura

```
extension.js          monta/desmonta tudo (enable/disable)
prefs.js              preferências: páginas "Geral" e "Sobre" (GTK 4 + libadwaita)
prefs/aboutPage.js    aba "Sobre"; prefs.css tem o visual do cartão
icons/                logo da Wavebar Music (marca, com fundo e simbólico)
lib/mpris.js          players MPRIS via D-Bus (sem dependência do Shell), repetição (LoopStatus) e aleatório (Shuffle)
lib/appLookup.js      descobre o app (.desktop) de cada player
lib/appearance.js     tema claro/escuro + integração com o Blur my Shell
lib/panelIndicator.js botão do painel: pílula compacta/expandida + ícone de equalizador (Cairo + Clutter.Timeline)
lib/pillDetails.js    capa redonda + título da pílula expandida
lib/marqueeLabel.js   texto que desliza sozinho quando não cabe (pílula e card)
lib/progressRing.js   contorno de progresso em volta da pílula (Cairo, interpolado por quadro)
lib/coverColor.js     cor dominante da capa (GdkPixbuf assíncrono, 24×24, com cache)
lib/color.js          funções puras de cor: dominante, contraste, mistura (testáveis com gjs)
lib/playerCard.js     card vertical (capa, info, letra, onda, controles)
lib/waveform.js       onda de progresso com seek (Cairo + Clutter.PanGesture)
lib/volumeControl.js  linha de volume do app (Slider do Shell + Gvc, mixer compartilhado)
lib/appStreams.js     acha os fluxos de áudio do player (PID via pactl + árvore de processos)
lib/coverArt.js       capas file:// / data: / http(s) → arquivo local
lib/lyrics.js         cliente LRCLIB (Soup 3) com cache
lib/lrc.js, util.js   funções puras (testáveis com gjs)
lib/cache.js          cache LRU em memória e pasta de cache com limite
schemas/              configurações (GSettings)
store/                ficha de publicação: descrição, legendas, ícone e capturas
scripts/screenshots.sh  refaz as imagens de store/ num GNOME Shell de teste isolado
```

## Solução de problemas

### A música pausou e eu não pedi

A Wavebar só envia Play/Pause por um clique (no ícone ou no botão do card), e cada envio fica registrado com o motivo. Quando um player pausa por outro caminho (ele mesmo, tecla de mídia, fone, outro app), ela registra que não foi ela:

```bash
journalctl -b -o short /usr/bin/gnome-shell | grep "Wavebar Music"
# [Wavebar Music] Pause em spotify: clique no ícone do painel
# [Wavebar Music] spotify pausou por conta própria (não foi a Wavebar).
```

**Ver os logs**

```bash
journalctl -f -o cat /usr/bin/gnome-shell | grep -i wavebar-music
```

**O ícone não aparece.** Ele só aparece com um player *ativo*, ou seja, tocando, pausado ou com faixa carregada. Apps Electron (Deezer, YouTube Music) só publicam MPRIS depois que algo começa a tocar. Para ver o que está no D-Bus:

```bash
gdbus call --session -d org.freedesktop.DBus -o /org/freedesktop/DBus \
    -m org.freedesktop.DBus.ListNames | tr ',' '\n' | grep mpris
```

**Apps Flatpak não abrem ("Can't find source path /run/user/1000/doc").** O portal de documentos perdeu a montagem. Reinicie o serviço:

```bash
systemctl --user restart xdg-document-portal.service
```

**O player aparece duas vezes.** O `playerctld` já é ignorado. Se outro "espelho" de MPRIS aparecer duplicado, abra uma issue com o nome que ele usa no barramento.

**O mpv não aparece.** O mpv não tem MPRIS nativo. Instale o plugin `mpv-mpris`.

**A letra não aparece.** Nem toda música está no LRCLIB (é um banco colaborativo). Para forçar uma nova busca, use **Preferências → Limpar** ou:

```bash
rm -rf ~/.cache/wavebar-music/lyrics
```

**A barra de progresso não deixa pular.** O player informou `CanSeek = false`, ou não informou a duração da faixa. Isso é comum em transmissões ao vivo.

## Privacidade

- Para buscar letras, a Wavebar Music envia ao `lrclib.net` o **título, o artista, o álbum e a duração** da faixa que está tocando. Nada mais: o User-Agent é genérico (`WavebarMusic/0.5`).
- As capas vindas de `http(s)` são baixadas do endereço que o próprio player informou.
- O cache fica em `~/.cache/wavebar-music/`, com no máximo 300 capas e 1000 letras.

## Publicação (extensions.gnome.org)

1. `./scripts/build.sh` gera o pacote `.zip` em `build/`.
2. Envie o pacote e, na página da extensão, use o ícone e as capturas da pasta `store/`, as legendas de `store/captions.json` e o texto de `store/description.md`.
3. Para refazer as imagens: `./scripts/screenshots.sh` (precisa do ImageMagick).

A licença é personalizada: o extensions.gnome.org exige compatibilidade com GPL-2.0-or-later e o revisor pode questioná-la.

## Créditos / Credits

Criada por **Vinícius de Souza Bispo** — [github.com/bispov19](https://github.com/bispov19).

Repositório original: <https://github.com/bispov19/wavebar-music>

## Licença

Copyright (c) 2026 Vinícius de Souza Bispo.

A Wavebar Music usa uma licença baseada na MIT, **com atribuição obrigatória** (`LicenseRef-MIT-Attribution`). O texto que vale é o do arquivo [LICENSE](LICENSE); em resumo, quem **distribui ou disponibiliza** uma cópia, um fork, uma versão modificada ou um projeto com partes substanciais deste código deve:

1. **Manter o copyright**: o aviso `Copyright (c) 2026 Vinícius de Souza Bispo`, os cabeçalhos dos arquivos e o texto da licença.
2. **Mostrar o crédito** no README e, se houver, na tela "Sobre", com este texto exato e o link:

   ```
   Based on Wavebar Music by Vinícius de Souza Bispo
   https://github.com/bispov19/wavebar-music
   ```

3. **Avisar que modificou** o código, se for o caso, e não se passar pelo projeto original.

Quem não cumprir essas condições não tem permissão para usar o código. Quem só usa a extensão no próprio computador não precisa fazer nada.

> **Nota:** esta não é a licença MIT pura. Por ser personalizada, o GitHub pode mostrá-la como "Other". As versões publicadas antes desta mudança eram GPL-3.0-or-later e continuam assim para quem as obteve.
