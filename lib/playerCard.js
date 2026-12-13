// Wavebar Music
// Copyright (c) 2026 Vinícius de Souza Bispo
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
// see LICENSE file
//
// Card vertical aberto pelo botão do painel:
//   capa → título/artista → player → letra → onda de progresso → controles → volume

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {isCancelled} from './coverArt.js';
import {approximateLines, findLineIndex, splitArtistTitle} from './lrc.js';
import {LyricsNetworkError} from './lyrics.js';
import {busBaseName} from './mpris.js';
import {formatTime} from './util.js';
import {VolumeControl} from './volumeControl.js';
import {WaveformBar} from './waveform.js';

const TICK_MS = 250;        // atualização da onda/tempo com o card aberto
const RESYNC_EVERY = 4;     // a cada 4 ticks (1 s) confere Position com o player
const LYRICS_DELAY_MS = 300; // espera os metadados "assentarem" antes de buscar
const LYRICS_NO_LENGTH_DELAY_MS = 2000; // sem duração ainda: navegadores a mandam depois
const LYRICS_RETRY_MS = [5000, 15000, 45000]; // falha de rede: tenta de novo
const TITLE_WIDTH = 292;        // largura do título no card (300 − respiros), em px lógicos
const LYRICS_FADE_MS = 200;
const LYRIC_GLOW_MS = 220;   // troca de cor da linha atual (crossfade)
const COVER_FADE_MS = 300;
// Acende a linha um pouco ANTES do tempo dela: o crossfade (220 ms) termina
// junto com a voz, em vez de começar quando ela já entrou.
const LYRICS_LEAD_US = 300000;
const MANUAL_SCROLL_HOLD_US = 3000000; // rolou com o mouse? a rolagem automática volta em 3 s
const LYRICS_SCROLL_MS = 350;
const DEFAULT_COVER_RADIUS = 12;

const LYRICS_MESSAGES = {
    'loading': 'Carregando letra…',
    'not-found': 'Letra não encontrada',
    'error': 'Não foi possível buscar a letra. Verifique sua conexão.',
    'instrumental': '♪  Instrumental  ♪',
};
// Aviso discreto acima de uma letra mostrada SEM destaque de linha.
const LYRICS_NOTES = {
    'unsynced': 'Letra não sincronizada',
    'approximate': 'Sincronização aproximada',
    'other-version': 'Tempos de outra versão: pode haver diferença',
    'no-position': 'O player não informa o tempo: letra sem destaque',
};

function makeLabel(styleClass, lines = 1) {
    const label = new St.Label({style_class: styleClass, x_expand: true});
    label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    if (lines > 1) {
        label.clutter_text.line_wrap = true;
        label.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
    }
    return label;
}

function iconButton(iconName, styleClass, accessibleName) {
    return new St.Button({
        style_class: `wavebar-music-icon-button ${styleClass}`,
        can_focus: true,
        accessible_name: accessibleName,
        child: new St.Icon({icon_name: iconName}),
    });
}

export const PlayerCard = GObject.registerClass({
    GTypeName: 'WavebarMusicPlayerCard',
    Signals: {'close-request': {}},
}, class PlayerCard extends St.BoxLayout {
    _init(manager, services) {
        super._init({
            style_class: 'wavebar-music-card',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });

        this._manager = manager;
        this._covers = services.covers;
        this._lyrics = services.lyrics;
        this._settings = services.settings;
        this._lyricsResult = null;   // última letra recebida (para redesenhar se a opção mudar)
        this._settings.connectObject('changed::approximate-lyrics-sync', () => {
            if (this._lyricsResult)
                this._showLyrics(this._lyricsResult);
        }, this);
        this._open = false;
        this._player = null;
        this._trackKey = null;
        this._artUrl = null;
        this._coverCancellable = null;
        this._tickId = 0;
        this._ticks = 0;
        this._lyricsCancellable = null;
        this._lyricsDelayId = 0;
        this._lyricsLaterId = 0;
        this._lyricLines = null; // [{time, text}] quando sincronizada
        this._lyricsPlain = false;   // letra sem sincronia (parada, sem destaque)
        this._glowing = null;        // linha acesa agora (cor de destaque)
        this._waitingPosition = false; // letra parada porque o player não informa a posição
        this._lyricsRetries = 0;
        this._manualScrollUntil = 0; // até quando respeitar a rolagem do usuário
        this._wasManual = false;
        this._snapLyrics = true;     // próxima rolagem sem animação (ao abrir/carregar)
        this._coverRadius = DEFAULT_COVER_RADIUS;
        this._coverPath = null;
        this._lyricLabels = [];
        this._activeLine = -1;

        this._buildCover();
        this._buildInfo();
        this._buildPlayerRow();
        this._buildLyrics();
        this._buildProgress();
        this._buildControls();
        this._buildVolume();

        this._manager.connectObject(
            'changed', () => this._sync(),
            'seeked', () => this._updateProgress(), this);
        this.connect('destroy', () => this._onDestroy());
    }

    // ---------- construção ----------

    _buildCover() {
        this._cover = new St.Bin({
            style_class: 'wavebar-music-cover wavebar-music-no-cover',
            x_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({
                style_class: 'wavebar-music-cover-placeholder',
                icon_name: 'audio-x-generic-symbolic',
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            }),
        });
        // Por cima, a capa ANTERIOR, que some aos poucos (crossfade) quando
        // a nova chega — nada de piscar o ícone genérico no meio.
        this._coverOld = new St.Bin({style_class: 'wavebar-music-cover', visible: false,
            x_align: Clutter.ActorAlign.CENTER});
        const coverBox = new St.Widget({layout_manager: new Clutter.BinLayout(), x_align: Clutter.ActorAlign.CENTER});
        coverBox.add_child(this._cover);
        coverBox.add_child(this._coverOld);
        this.add_child(coverBox);
    }

    _buildInfo() {
        const box = new St.BoxLayout({
            style_class: 'wavebar-music-info',
            orientation: Clutter.Orientation.VERTICAL,
        });
        this._title = makeLabel('wavebar-music-title', 2);
        this._artist = makeLabel('wavebar-music-artist');
        box.add_child(this._title);
        box.add_child(this._artist);
        this._info = box;
        this.add_child(box);
    }

    _buildPlayerRow() {
        const row = new St.BoxLayout({style_class: 'wavebar-music-player-row'});

        this._prevPlayer = iconButton('go-previous-symbolic', 'wavebar-music-switch',
            'Player anterior');
        this._prevPlayer.connect('clicked', () => this._manager.cyclePlayer(-1));

        this._nextPlayer = iconButton('go-next-symbolic', 'wavebar-music-switch',
            'Próximo player');
        this._nextPlayer.connect('clicked', () => this._manager.cyclePlayer(1));

        // Clicar no nome do player traz a janela dele para frente.
        this._appIcon = new St.Icon({
            style_class: 'wavebar-music-app-icon',
            fallback_icon_name: 'multimedia-player-symbolic',
        });
        this._appName = makeLabel('wavebar-music-app-name');
        const appBox = new St.BoxLayout({x_align: Clutter.ActorAlign.CENTER});
        appBox.add_child(this._appIcon);
        appBox.add_child(this._appName);
        this._appButton = new St.Button({
            style_class: 'wavebar-music-app-button',
            x_expand: true,
            can_focus: true,
            child: appBox,
        });
        this._appButton.connect('clicked', () => {
            this._player?.raise();
            this.emit('close-request');
        });

        this._playerCount = new St.Label({
            style_class: 'wavebar-music-player-count',
            y_align: Clutter.ActorAlign.CENTER,
        });

        row.add_child(this._prevPlayer);
        row.add_child(this._appButton);
        row.add_child(this._playerCount);
        row.add_child(this._nextPlayer);
        this.add_child(row);
    }

    _buildLyrics() {
        this._lyricsStatus = new St.Label({
            style_class: 'wavebar-music-lyrics-status',
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._lyricsStatus.clutter_text.line_wrap = true;
        this._lyricsStatus.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;

        this._lyricsBox = new St.BoxLayout({
            style_class: 'wavebar-music-lyrics-box',
            orientation: Clutter.Orientation.VERTICAL,
        });
        // O respiro (padding) fica na caixa INTERNA e rola com a letra. Na
        // caixa rolável o St recortaria a letra por dentro do padding: a
        // última linha aparecia cortada, com um vão embaixo.
        const lyricsScroll = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL});
        this._lyricsBox.x_expand = true;
        lyricsScroll.add_child(this._lyricsBox);
        this._lyricsView = new St.ScrollView({
            style_class: 'wavebar-music-lyrics',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.NEVER, // o fade já indica que rola
            overlay_scrollbars: true,
            child: lyricsScroll,
        });

        // Rolagem manual (roda, touchpad, arrastar): qualquer mudança no valor
        // que NÃO venha de uma animação nossa nem seja o alvo que definimos.
        // Observar o valor funciona seja qual for o jeito como o St trata o evento.
        this._scrollTarget = 0;
        this._lyricsView.vadjustment.connectObject('notify::value', adj => {
            if (adj.get_transition('value') || Math.abs(adj.value - this._scrollTarget) < 1)
                return;
            this._manualScrollUntil = GLib.get_monotonic_time() + MANUAL_SCROLL_HOLD_US;
        }, this);

        // Área de altura FIXA (CSS .wavebar-music-lyrics-area): a mensagem e
        // a letra ficam uma sobre a outra e só a opacidade muda. Letra
        // carregando, ausente ou vazia nunca muda o tamanho do card.
        this._lyricsStatus.y_align = Clutter.ActorAlign.CENTER;
        this._lyricsArea = new St.Widget({
            style_class: 'wavebar-music-lyrics-area',
            layout_manager: new Clutter.BinLayout(),
            clip_to_allocation: true,
            x_expand: true,
        });
        this._lyricsView.x_expand = this._lyricsView.y_expand = true;
        this._lyricsArea.add_child(this._lyricsView);
        this._lyricsArea.add_child(this._lyricsStatus);
        this.add_child(this._lyricsArea);
        this._pendingLyrics = null;
        this._showLyrics({kind: 'loading'});
    }

    _buildProgress() {
        const box = new St.BoxLayout({
            style_class: 'wavebar-music-progress',
            orientation: Clutter.Orientation.VERTICAL,
        });

        this._waveform = new WaveformBar();
        // Arrastando: só o rótulo de tempo acompanha. Soltou: seek de verdade.
        this._waveform.connect('scrub', (_w, fraction) => {
            this._elapsed.text = formatTime(fraction * (this._player?.metadata.length ?? 0));
        });
        this._waveform.connect('seek', (_w, fraction) => {
            const player = this._player;
            if (!player)
                return;
            player.setPosition(fraction * player.metadata.length);
            this._updateProgress();
        });

        const times = new St.BoxLayout({style_class: 'wavebar-music-times'});
        this._elapsed = new St.Label({style_class: 'wavebar-music-time', text: '0:00'});
        this._total = new St.Label({
            style_class: 'wavebar-music-time',
            text: '0:00',
            x_expand: true,
            x_align: Clutter.ActorAlign.END,
        });
        times.add_child(this._elapsed);
        times.add_child(this._total);

        box.add_child(this._waveform);
        box.add_child(times);
        this.add_child(box);
    }

    _buildControls() {
        const box = new St.BoxLayout({
            style_class: 'wavebar-music-controls',
            x_align: Clutter.ActorAlign.CENTER,
        });

        this._prevButton = iconButton('media-skip-backward-symbolic',
            'wavebar-music-control', 'Faixa anterior');
        this._prevButton.connect('clicked', () => this._player?.previous());

        this._playButton = iconButton('media-playback-start-symbolic',
            'wavebar-music-control wavebar-music-play', 'Tocar ou pausar');
        this._playButton.connect('clicked', () => this._player?.playPause('botão do card'));

        this._nextButton = iconButton('media-skip-forward-symbolic',
            'wavebar-music-control', 'Próxima faixa');
        this._nextButton.connect('clicked', () => this._player?.next());

        // Aleatório (à esquerda) e repetir (à direita), simétricos em volta
        // dos controles principais. Os dois usam a mesma classe de tamanho.
        this._shuffleButton = iconButton('media-playlist-shuffle-symbolic',
            'wavebar-music-control wavebar-music-toggle', 'Aleatório');
        this._shuffleButton.connect('clicked', () => this._player?.toggleShuffle());

        // Repetir: não repete → repete a lista → repete a música.
        this._repeatButton = iconButton('media-playlist-repeat-symbolic',
            'wavebar-music-control wavebar-music-toggle', 'Repetir');
        this._repeatButton.connect('clicked', () => this._player?.cycleLoopStatus());

        box.add_child(this._shuffleButton);
        box.add_child(this._prevButton);
        box.add_child(this._playButton);
        box.add_child(this._nextButton);
        box.add_child(this._repeatButton);
        this.add_child(box);
    }

    // Volume do app que está tocando, logo abaixo dos controles.
    _buildVolume() {
        this._volume = new VolumeControl();
        this.add_child(this._volume);
    }

    // Botão de liga/desliga: "on" = ícone na cor de destaque.
    _setToggle(button, on, label) {
        button.accessible_name = label;
        if (on)
            button.add_style_pseudo_class('checked');
        else
            button.remove_style_pseudo_class('checked');
    }

    // Se o player oferece só um dos dois, o outro vira um espaço invisível do
    // mesmo tamanho: assim o play/pause continua exatamente no centro.
    _showSlot(button, supported, anySupported) {
        button.visible = anySupported;
        button.opacity = supported ? 255 : 0;
        button.reactive = button.can_focus = supported;
    }

    _syncToggles(player) {
        const any = player.canShuffle || player.canLoop;
        this._showSlot(this._shuffleButton, player.canShuffle, any);
        this._showSlot(this._repeatButton, player.canLoop, any);

        if (player.canShuffle) {
            this._setToggle(this._shuffleButton, player.shuffle,
                player.shuffle ? 'Aleatório: ligado' : 'Aleatório: desligado');
        }

        if (player.canLoop) {
            const [icon, label] = {
                None: ['media-playlist-repeat-symbolic', 'Repetir: desligado'],
                Playlist: ['media-playlist-repeat-symbolic', 'Repetir: lista'],
                Track: ['media-playlist-repeat-song-symbolic', 'Repetir: esta música'],
            }[player.loopStatus];
            this._repeatButton.child.icon_name = icon;
            this._setToggle(this._repeatButton, player.loopStatus !== 'None', label);
        }
    }

    // ---------- estado ----------

    /**
     * Chamado ANTES de o menu aparecer: o conteúdo fica pronto (título,
     * capa do cache, controles, área da letra) para a animação de entrada
     * não ter nada para montar nem mudar de tamanho no meio dela.
     */
    prepare() {
        this._open = true;
        this._opening = true;
        // Ao abrir, a letra já aparece na linha certa (sem animação).
        this._snapLyrics = true;
        this._manualScrollUntil = 0;
        this._activeLine = -2;
        if (this._lyricsResult?.kind === 'error')
            this._trackKey = null; // falhou da última vez: busca de novo
        this._sync();
    }

    /** A animação de entrada terminou: aplica o que esperou e liga o timer. */
    openFinished() {
        if (!this._open || !this._opening)
            return;
        this._opening = false;
        if (this._pendingLyrics)
            this._showLyrics(this._pendingLyrics);
        this._updateTimer();
        // Pergunta a posição real (pode ter mudado com o card fechado).
        this._player?.refreshPosition().then(() => this._updateProgress()).catch(() => {});
    }

    /** Chamado pelo indicador quando o menu abre/fecha. */
    setOpen(open) {
        if (open) {
            // Normalmente já preparado (menu.open → prepare).
            if (!this._open)
                this.prepare();
            return;
        }
        this._open = false;
        this._opening = false;
        this._updateTimer();
        this._volume.setPlayer(null); // fechado: não procura fluxos de áudio
    }

    // Só atualiza o conteúdo com o card aberto: fechado, nada de baixar capas.
    _sync() {
        if (!this._open)
            return;

        const player = this._manager.current;
        if (!player) {
            // O último player fechou com o card aberto.
            this._player = null;
            this._volume.setPlayer(null);
            this._updateTimer();
            this.emit('close-request');
            return;
        }
        this._player = player;

        // Seletor de players: setas só aparecem com mais de um.
        const players = this._manager.players;
        const multiple = players.length > 1;
        this._prevPlayer.visible = this._nextPlayer.visible = multiple;
        this._playerCount.visible = multiple;
        this._playerCount.text = `${players.indexOf(player) + 1}/${players.length}`;

        this._appIcon.gicon = player.app?.get_icon() ?? null;
        this._appName.text = player.displayName;

        const md = player.metadata;
        {
            // Vídeos de navegador chegam como "Artista - Música (Official Video)"
            // com artista "ArtistaVEVO": mostramos a versão limpa.
            const shown = splitArtistTitle(md.title, md.artists.join(', '));
            // Até 2 linhas, cortado (com "…") no ponto exato em que cabe; a
            // altura das 2 linhas fica reservada sempre (ver _fitTitle).
            const title = shown.title || md.title || 'Título desconhecido';
            if (title !== this._fullTitle) {
                this._fullTitle = title;
                this._fitTitle(title);
            }
            this._artist.text = [shown.artist, md.album]
                .filter(Boolean).join(' — ') || 'Artista desconhecido';
        }
        // Players mandam metadados em partes (álbum/capa depois): o texto é
        // refeito sempre, mas a letra só é buscada de novo se a faixa mudou.
        // A DURAÇÃO faz parte: ela escolhe a versão da letra, e navegadores a
        // mandam depois do título.
        const trackKey = `${player.trackKey}|${Math.round(md.length / 1e6)}`;
        if (trackKey !== this._trackKey) {
            this._trackKey = trackKey;
            this._lyricsRetries = 0;
            this._loadLyrics();
        }

        if (md.artUrl !== this._artUrl) {
            this._artUrl = md.artUrl;
            // Já no cache (o ícone do painel costuma ter baixado): na hora.
            const cached = this._covers.cachedPath(md.artUrl);
            if (cached || !md.artUrl)
                this._setCover(cached);
            else
                this._loadCover(md.artUrl);
        }

        // Onda: estável por música (semente = título + artista).
        this._waveform.setSeed(`${md.title}|${md.artists.join(',')}`);
        this._waveform.setSeekable(player.canSeek && md.length > 0);

        // Controles
        const playing = player.status === 'Playing';
        this._playButton.child.icon_name = playing
            ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        this._playButton.reactive = playing ? player.canPause : player.canPlay;
        this._prevButton.reactive = player.canGoPrevious;
        this._nextButton.reactive = player.canGoNext;
        this._syncToggles(player);
        this._volume.setPlayer(player);

        this._updateProgress();
        this._updateTimer();
    }

    /**
     * O bloco título + artista tem SEMPRE a altura de um título de 2 linhas
     * mais o artista (título de 1 linha ou 2, o card não muda de tamanho; a
     * folga fica embaixo do artista). Título que não cabe em 2 linhas é
     * cortado com "…".
     */
    _fitTitle(full) {
        const label = this._title;
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        // Largura fixa (o card tem largura fixa no CSS): a do rótulo pode
        // estar desatualizada com o card fechado.
        const width = TITLE_WIDTH * scale;
        label.text = 'Ág\nÁg';
        const [, two] = label.get_preferred_height(width);
        const [, artist] = this._artist.get_preferred_height(width);
        const node = this._info.get_theme_node();
        const extra = node.get_length('spacing') + node.get_padding(St.Side.TOP) + node.get_padding(St.Side.BOTTOM);
        this._info.height = Math.ceil(two + Math.max(artist, two / 2) + extra);
        const fits = t => {
            label.text = t;
            return label.get_preferred_height(width)[1] <= two + 1;
        };
        if (fits(full))
            return;
        let lo = 0, hi = full.length;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (fits(`${full.slice(0, mid).trimEnd()}…`))
                lo = mid;
            else
                hi = mid - 1;
        }
        label.text = `${full.slice(0, lo).trimEnd()}…`;
    }

    _updateProgress() {
        const player = this._player;
        if (!this._open || !player)
            return;
        const length = player.metadata.length;
        const position = player.position;

        this._total.text = length > 0 ? formatTime(length) : '--:--';
        if (!this._waveform.isDragging) {
            this._elapsed.text = formatTime(position);
            this._waveform.setProgress(length > 0 ? position / length : 0);
        }

        // Sem Position no player, a posição é só um chute: destacar seria
        // mentir. Mostra a mesma letra parada e apagada, com o aviso — e volta a
        // destacar assim que o player informar a posição de novo.
        if (this._lyricLines && !player.positionSupported) {
            this._renderStatic(this._lyricLines.map(l => l.text), 'no-position');
            this._waitingPosition = true;
            return;
        }
        if (this._waitingPosition && player.positionSupported) {
            this._showLyrics(this._lyricsResult);
            return;
        }
        if (!this._lyricLines)
            return;
        // Só mexe em algo quando a linha muda (_setActiveLine compara).
        this._setActiveLine(findLineIndex(this._lyricLines, position + LYRICS_LEAD_US));
    }

    // ---------- rolagem automática ----------

    _manualScrollActive() {
        return GLib.get_monotonic_time() < this._manualScrollUntil;
    }

    // Leva a rolagem até `target` (px), com animação curta — ou na hora, se
    // acabou de abrir/carregar. `duration` maior deixa o movimento contínuo.
    _scrollLyricsTo(target, duration = LYRICS_SCROLL_MS, mode = Clutter.AnimationMode.EASE_OUT_QUAD) {
        const adj = this._lyricsView.vadjustment;
        target = Math.max(adj.lower, Math.min(target, adj.upper - adj.page_size));
        this._scrollTarget = target;
        if (this._snapLyrics) {
            this._snapLyrics = false;
            adj.remove_transition('value');
            adj.value = target;
        } else if (Math.abs(adj.value - target) >= 1) {
            adj.ease(target, {duration, mode});
        }
    }

    // ---------- letras ----------

    _cancelLyrics() {
        this._lyricsCancellable?.cancel();
        this._lyricsCancellable = null;
        if (this._lyricsDelayId) {
            GLib.source_remove(this._lyricsDelayId);
            this._lyricsDelayId = 0;
        }
    }

    _loadLyrics(retryDelay = 0) {
        this._cancelLyrics();
        if (!retryDelay)
            this._showLyrics({kind: 'loading'});

        const delay = retryDelay ||
            (this._player?.metadata.length > 0 ? LYRICS_DELAY_MS : LYRICS_NO_LENGTH_DELAY_MS);
        this._lyricsDelayId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this._lyricsDelayId = 0;
            const md = this._player?.metadata;
            if (!md)
                return GLib.SOURCE_REMOVE;

            const cancellable = new Gio.Cancellable();
            this._lyricsCancellable = cancellable;
            this._lyrics.fetch({...md, player: busBaseName(this._player.busName)}, cancellable).then(result => {
                if (!cancellable.is_cancelled())
                    this._showLyrics(result);
            }).catch(e => {
                if (isCancelled(e) || cancellable.is_cancelled())
                    return;
                if (e instanceof LyricsNetworkError)
                    console.log(`[Wavebar Music] Letra: erro de rede (${e.message})`);
                else
                    console.error('[Wavebar Music] Erro ao buscar letra:', e);
                this._showLyrics({kind: 'error'});
                const retry = LYRICS_RETRY_MS[this._lyricsRetries++];
                if (retry)
                    this._loadLyrics(retry);
            });
            return GLib.SOURCE_REMOVE;
        });
    }

    _showLyrics(result) {
        // Durante a animação de abertura nada muda: aplica quando ela acabar.
        if (this._opening && result.kind !== 'loading') {
            this._pendingLyrics = result;
            return;
        }
        this._pendingLyrics = null;
        this._lyricsResult = result;
        this._lyricsBox.destroy_all_children();
        this._lyricLabels = [];
        this._lyricLines = null;
        this._lyricsPlain = false;
        this._waitingPosition = false;
        this._activeLine = -1;
        this._glowing = null;
        this._lyricsView.vadjustment.remove_transition('value');
        this._scrollTarget = 0;
        this._lyricsView.vadjustment.value = 0;
        this._snapLyrics = true;
        this._manualScrollUntil = 0;

        const message = LYRICS_MESSAGES[result.kind];
        this._lyricsStatus.text = message ?? '';
        // Troca de camada por opacidade (fade ~200 ms), sem mexer em nada.
        this._fadeLayer(this._lyricsStatus, Boolean(message));
        this._fadeLayer(this._lyricsView, !message);
        this._lyricsView.reactive = !message;

        // Regra única: no máximo UMA linha acesa, e só com tempos (reais ou,
        // se o usuário pediu, aproximados). Sem tempos, tudo fica apagado.
        if (result.kind === 'synced') {
            this._renderTimed(result.lines, result.note ?? null);
        } else if (result.kind === 'plain') {
            const approx = this._settings.get_boolean('approximate-lyrics-sync') &&
                this._player?.positionSupported !== false
                ? approximateLines(result.text, this._player?.metadata.length ?? 0) : [];
            if (approx.length)
                this._renderTimed(approx, 'approximate');
            else
                this._renderStatic(result.text.split(/\r?\n/), 'unsynced');
        }
    }

    _addNote(note) {
        if (note) {
            this._lyricsBox.add_child(new St.Label({
                style_class: 'wavebar-music-lyrics-note',
                text: LYRICS_NOTES[note],
            }));
        }
    }

    // Uma linha por item; linha em branco (pausa/troca de estrofe) vira só
    // espaço e nunca acende.
    _renderTimed(lines, note) {
        this._addNote(note);
        this._lyricLines = lines;
        for (const line of lines) {
            const row = line.text ? this._makeSyncedLine(line.text)
                : new St.Widget({style_class: 'wavebar-music-lyric-gap'});
            this._lyricsBox.add_child(row);
            this._lyricLabels.push(row);
        }
        // As linhas ainda não têm posição: destaca/rola depois do layout.
        this._scheduleLyricsSync();
    }

    // Sem tempos: cada linha separada, todas no mesmo tom apagado e neutro,
    // parada no topo (rolável à mão), com o aviso em cima.
    _renderStatic(lines, note) {
        this._lyricsBox.destroy_all_children();
        this._lyricLabels = [];
        this._lyricLines = null;
        this._glowing = null;
        this._activeLine = -1;
        this._lyricsPlain = true;
        this._addNote(note);
        for (const text of lines.map(l => l.trim())) {
            this._lyricsBox.add_child(text
                ? this._makeLyricLabel(text, 'wavebar-music-lyric-plain')
                : new St.Widget({style_class: 'wavebar-music-lyric-gap'}));
        }
    }

    _fadeLayer(actor, shown) {
        const opacity = shown ? 255 : 0;
        if (this._open && this.mapped && !this._opening && St.Settings.get().enable_animations) {
            actor.ease({opacity, duration: LYRICS_FADE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        } else {
            actor.remove_transition('opacity');
            actor.opacity = opacity;
        }
    }

    _makeLyricLabel(text, styleClass) {
        const label = new St.Label({style_class: styleClass, text});
        label.clutter_text.line_wrap = true;
        label.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        return label;
    }

    /**
     * Uma linha da letra sincronizada: duas cópias do texto, uma sobre a
     * outra — apagada embaixo e na cor de destaque em cima (invisível). Acender
     * a linha é um crossfade entre as duas. Mudar só a classe CSS trocaria a
     * cor de uma vez: o St não anima a cor do texto.
     */
    _makeSyncedLine(text) {
        const row = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: true});
        row._dim = this._makeLyricLabel(text, 'wavebar-music-lyric-line');
        row._lit = this._makeLyricLabel(text, 'wavebar-music-lyric-line wavebar-music-lyric-lit');
        row._lit.opacity = 0;
        // Ocupam a largura da linha (alinhados à esquerda, quebrando igual);
        // sem isso a BinLayout centraliza o texto na largura natural dele.
        row._dim.x_expand = row._lit.x_expand = true;
        row.add_child(row._dim);
        row.add_child(row._lit);
        return row;
    }

    _glowLine(row, on) {
        if (!row?._lit)
            return; // nada, ou um espaço entre estrofes
        const animate = this._open && this.mapped && !this._opening && !this._snapLyrics &&
            St.Settings.get().enable_animations;
        for (const [actor, opacity] of [[row._lit, on ? 255 : 0], [row._dim, on ? 0 : 255]]) {
            if (animate) {
                actor.ease({opacity, duration: LYRIC_GLOW_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            } else {
                actor.remove_transition('opacity');
                actor.opacity = opacity;
            }
        }
    }

    _scheduleLyricsSync() {
        if (this._lyricsLaterId)
            return;
        const laters = global.compositor.get_laters();
        this._lyricsLaterId = laters.add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._lyricsLaterId = 0;
            this._activeLine = -2; // força recalcular e rolar
            this._snapLyrics = true;
            this._updateProgress();
            return GLib.SOURCE_REMOVE;
        });
    }

    _setActiveLine(index) {
        const manual = this._manualScrollActive();
        // Terminou a pausa da rolagem manual: força recentralizar.
        if (!manual && this._wasManual)
            this._activeLine = -2;
        this._wasManual = manual;

        if (index === this._activeLine)
            return;
        this._activeLine = index;

        // Apaga a linha que estava acesa (guardada à parte: _activeLine pode
        // ter sido zerado só para forçar a recentralização) e acende a nova.
        const label = this._lyricLabels[index] ?? null;
        if (label !== this._glowing) {
            this._glowLine(this._glowing, false);
            this._glowLine(label, true);
            this._glowing = label;
        }

        if (manual)
            return; // o usuário está lendo outro trecho; o destaque continua andando

        // Centraliza a linha atual (ou volta ao topo antes da primeira).
        let target = 0;
        if (label) {
            const box = label.get_allocation_box();
            target = (box.y1 + box.y2) / 2 - this._lyricsView.vadjustment.page_size / 2;
        }
        this._scrollLyricsTo(target);
    }

    // Timer leve: só existe com o card aberto E algo tocando.
    _updateTimer() {
        // Nada roda durante a animação de abertura (openFinished liga depois).
        const needed = this._open && !this._opening && this._player?.status === 'Playing';
        if (needed && !this._tickId) {
            this._ticks = 0;
            this._tickId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TICK_MS, () => {
                if (++this._ticks % RESYNC_EVERY === 0)
                    this._player?.refreshPosition(); // o próximo tick já usa
                this._updateProgress();
                return GLib.SOURCE_CONTINUE;
            });
        } else if (!needed && this._tickId) {
            GLib.source_remove(this._tickId);
            this._tickId = 0;
        }
    }

    async _loadCover(url) {
        this._coverCancellable?.cancel();
        const cancellable = new Gio.Cancellable();
        this._coverCancellable = cancellable;

        let path = null;
        try {
            path = await this._covers.load(url, cancellable);
        } catch (e) {
            if (isCancelled(e))
                return;
        }
        if (cancellable.is_cancelled())
            return;
        this._setCover(path);
    }

    /**
     * Formato do contêiner (raio e padding do fundo do menu). Com cantos
     * concêntricos o card fica "certinho" — inclusive quando o Blur my Shell
     * troca o raio do menu.
     */
    setContainerShape(radius, padding) {
        const coverRadius = Math.round(Math.max(8, Math.min(24, radius - padding)));
        if (coverRadius === this._coverRadius)
            return;
        this._coverRadius = coverRadius;
        this._setCover(this._coverPath);
    }

    _setCover(path) {
        // Crossfade: com o card à mostra, a capa anterior some aos poucos
        // por cima da nova (fechado ou abrindo, troca direto).
        if (path !== this._coverPath && this._open && !this._opening && this.mapped &&
            St.Settings.get().enable_animations) {
            const old = this._coverOld;
            old.remove_all_transitions();
            old.style = this._cover.style;
            old.style_class = this._cover.style_class;
            old.set_child(this._cover.child.visible
                ? new St.Icon({style_class: 'wavebar-music-cover-placeholder', icon_name: 'audio-x-generic-symbolic',
                    x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER})
                : null);
            old.opacity = 255;
            old.show();
            old.ease({opacity: 0, duration: COVER_FADE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onStopped: () => old.hide()});
        }
        this._coverPath = path;
        let style = `border-radius: ${this._coverRadius}px;`;
        if (path) {
            // filename_to_uri escapa espaços e aspas: seguro dentro de url("…").
            const uri = GLib.filename_to_uri(path, null);
            style += ` background-image: url("${uri}");`;
            this._cover.remove_style_class_name('wavebar-music-no-cover');
            this._cover.child.visible = false;
        } else {
            this._cover.add_style_class_name('wavebar-music-no-cover');
            this._cover.child.visible = true;
        }
        this._cover.style = style;
    }

    _onDestroy() {
        if (this._tickId) {
            GLib.source_remove(this._tickId);
            this._tickId = 0;
        }
        this._coverCancellable?.cancel();
        this._coverCancellable = null;
        this._cancelLyrics();
        if (this._lyricsLaterId) {
            global.compositor.get_laters().remove(this._lyricsLaterId);
            this._lyricsLaterId = 0;
        }
        this._lyricsView.vadjustment.remove_transition('value');
        this._lyricsView.vadjustment.disconnectObject(this);
        this._manager.disconnectObject(this);
        this._manager = null;
        this._settings.disconnectObject(this);
        this._settings = null;
        this._player = null;
    }
});
