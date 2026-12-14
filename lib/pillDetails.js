// Wavebar Music
// Copyright (c) 2026 Vinícius de Souza Bispo
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
// see LICENSE file
//
// Parte "expandida" da pílula do painel: capa redonda + "Título · Artista".
//
// Quem decide QUANDO mostrar (e anima a largura) é o panelIndicator.js; este
// arquivo só cuida do conteúdo:
//   - capa em miniatura (mesmo CoverArtLoader/cache do card);
//   - texto que desliza sozinho se não couber (marqueeLabel.js).

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {isCancelled} from './coverArt.js';
import {splitArtistTitle} from './lrc.js';
import {MarqueeLabel} from './marqueeLabel.js';

export const PillDetails = GObject.registerClass({
    GTypeName: 'WavebarMusicPillDetails',
}, class PillDetails extends St.BoxLayout {
    _init(covers) {
        super._init({
            style_class: 'wavebar-music-panel-pill-details',
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        });

        this._covers = covers;
        this._coverCancellable = null;
        this._artUrl = null;      // última capa pedida (null = nenhuma ainda)
        this._pendingArtUrl = ''; // capa da faixa atual, carregada só se precisar
        this._active = false;

        // Capa: círculo com a arte do player como fundo, ou o ícone de música.
        this._cover = new St.Bin({
            style_class: 'wavebar-music-panel-pill-cover wavebar-music-no-cover',
            y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({
                style_class: 'wavebar-music-panel-pill-cover-icon',
                icon_name: 'audio-x-generic-symbolic',
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            }),
        });
        this.add_child(this._cover);

        this._text = new MarqueeLabel('wavebar-music-panel-pill-label');
        this.add_child(this._text);

        this.connect('destroy', () => this._onDestroy());
    }

    /** Mostra a capa (círculo) à esquerda do texto. */
    set showCover(show) {
        this._cover.visible = show;
        this._maybeLoadCover();
    }

    /** Rola sozinho o texto que não cabe. Desligado: só o esmaecimento na borda direita. */
    set scrollEnabled(enabled) {
        this._text.scrollEnabled = enabled;
    }

    /** Pausado: o marquee para (nada de animação gastando quadros à toa). */
    set playing(playing) {
        this._text.running = playing;
    }

    /**
     * Há chance de a pílula expandir (modo expandido ou uma das opções de
     * expandir ligada)? Só então baixamos a capa — no compacto puro, não.
     */
    set active(active) {
        this._active = active;
        this._maybeLoadCover();
    }

    /**
     * Enquanto a largura da pílula anima, a área visível muda a cada quadro:
     * congelamos o marquee e o retomamos quando a largura assentar.
     */
    set frozen(frozen) {
        this._text.frozen = frozen;
    }

    setTrack(metadata) {
        // Mesmo tratamento do card: "Artista - Música (Official Video)" → limpo.
        const shown = splitArtistTitle(metadata.title, metadata.artists.join(', '));
        const title = shown.title || metadata.title;
        const artist = shown.artist;

        const esc = s => GLib.markup_escape_text(s, -1);
        let markup = `<b>${esc(title)}</b>`;
        if (artist)
            markup += `<span fgalpha="70%">  ·  ${esc(artist)}</span>`;
        this._text.setMarkup(markup);

        this._pendingArtUrl = metadata.artUrl;
        this._maybeLoadCover();
    }

    // ---------- Capa ----------

    _maybeLoadCover() {
        if (!this._active || !this._cover.visible || this._pendingArtUrl === this._artUrl)
            return;
        this._artUrl = this._pendingArtUrl;
        this._loadCover(this._artUrl);
    }

    async _loadCover(url) {
        this._coverCancellable?.cancel();
        const cancellable = new Gio.Cancellable();
        this._coverCancellable = cancellable;

        // Troca de faixa: some a capa antiga na hora (nada de capa errada
        // enquanto a nova baixa).
        this._setCover(null);
        if (!url)
            return;

        let path = null;
        try {
            path = await this._covers.load(url, cancellable);
        } catch (e) {
            if (isCancelled(e))
                return;
        }
        if (!cancellable.is_cancelled())
            this._setCover(path);
    }

    _setCover(path) {
        if (path) {
            // filename_to_uri escapa espaços e aspas: seguro dentro de url("…").
            this._cover.style = `background-image: url("${GLib.filename_to_uri(path, null)}");`;
            this._cover.remove_style_class_name('wavebar-music-no-cover');
            this._cover.child.visible = false;
        } else {
            this._cover.style = null;
            this._cover.add_style_class_name('wavebar-music-no-cover');
            this._cover.child.visible = true;
        }
    }

    _onDestroy() {
        this._coverCancellable?.cancel();
        this._coverCancellable = null;
        this._covers = null;
    }
});
