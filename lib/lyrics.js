// Wavebar Music
// Copyright (c) 2026 Vinícius de Souza Bispo
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
// see LICENSE file
//
// Busca letras no LRCLIB (https://lrclib.net) com Soup 3, sem travar o Shell.
//
// Ordem: /api/get (busca exata) → /api/search (título + artista) → /api/search?q=
// (texto livre), em várias variações do título, até achar a letra SINCRONIZADA
// da versão que está tocando (ver _lookup).
// Cache: memória (por sessão) + disco em ~/.cache/wavebar-music/lyrics/.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';

import {DiskCache, LruMap} from './cache.js';
import {crossfadeHint, learnCrossfade, lyricsRank, pickBestResult, pickSynced, searchVariants, toLyrics} from './lrc.js';

Gio._promisify(Soup.Session.prototype, 'send_and_read_async');
Gio._promisify(Gio.File.prototype, 'load_contents_async');
Gio._promisify(Gio.File.prototype, 'replace_contents_bytes_async', 'replace_contents_finish');

const API = 'https://lrclib.net/api';
const MAX_MEMORY_ENTRIES = 100;
const MAX_DISK_FILES = 1000; // ~3 KB cada
const NOT_FOUND = {kind: 'not-found'};
// Letra sem sincronia guardada no disco é procurada de novo depois disso
// (alguém pode ter cadastrado a versão sincronizada no LRCLIB).
const PLAIN_RECHECK_US = 7 * 24 * 3600 * 1e6;
// "Não encontrada" também vai para o disco (não repete a busca a cada vez que
// a música toca), mas por menos tempo.
const NOT_FOUND_RECHECK_US = 24 * 3600 * 1e6;
// Versão do formato do cache: mudar invalida o que foi salvo antes (a busca
// antiga guardava como "sem sincronia" letras que tinham versão sincronizada).
// v3: a letra passou a ser escolhida por consenso entre registros.
// v4: aceita a duração encurtada pelo crossfade do player.
const CACHE_VERSION = 'v4';
const CROSSFADE_TRACKS = 12; // músicas lembradas por player para deduzir o crossfade

/** Erro de rede/servidor (diferente de "não encontrada"). */
export class LyricsNetworkError extends Error {}

export class LyricsClient {
    constructor(session, cacheDir) {
        this._session = session;
        this._disk = new DiskCache(GLib.build_filenamev([cacheDir, 'lyrics']), MAX_DISK_FILES);
        this._memory = new LruMap(MAX_MEMORY_ENTRIES); // chave → resultado
        this._hintsFile = this._disk.fileFor('crossfade', '.crossfade');
        this._hints = null; // player → [[faixa, pista], …] (ver crossfadeHint)
    }

    static keyFor({title, artists, album, length}, crossfadeS = null) {
        const seconds = Math.round((length ?? 0) / 1e6);
        return [CACHE_VERSION, title, (artists ?? []).join(', '), album, seconds,
            ...crossfadeS ? [`+${crossfadeS}`] : []].join('␟').toLowerCase();
    }

    /**
     * @param {object} track - {title, artists, album, length (µs), player (nome base no D-Bus)}
     * @param {Gio.Cancellable} cancellable - cancelado ao trocar de faixa
     * @returns {Promise<object>} {kind: 'synced'|'plain'|'instrumental'|'not-found', …}
     * @throws {LyricsNetworkError} sem rede / servidor fora; Gio CANCELLED se cancelado
     */
    async fetch(track, cancellable) {
        if (!track.title)
            return NOT_FOUND;

        await this._loadHints(cancellable);
        const crossfadeS = this._crossfadeOf(track.player);
        const key = LyricsClient.keyFor(track, crossfadeS);
        if (this._memory.has(key))
            return this._memory.get(key);

        const cacheFile = this._disk.fileFor(key, '.json');
        let result = await this._readDisk(cacheFile, cancellable);

        if (!result) {
            result = await this._lookup(track, cancellable, crossfadeS);
            this._writeDisk(cacheFile, {...result, fetchedAt: GLib.get_real_time()});
        }

        this._memory.set(key, result);
        return result;
    }

    /**
     * Procura a melhor letra no LRCLIB e devolve o resultado pronto (ver fetch).
     *
     * Junta os registros de várias buscas e deixa pickSynced() escolher por
     * consenso: só para cedo quando a sincronizada da duração certa já tem
     * outro registro independente confirmando os tempos dela.
     */
    async _lookup({title, artists, album, length, player}, cancellable, crossfadeS = null) {
        const durationS = Math.round((length ?? 0) / 1e6);
        const variants = searchVariants(title, artists?.[0] ?? '', album ?? '');
        const asked = new Set(); // a mesma pergunta não vai duas vezes
        const records = new Map(); // id → registro
        let synced = null, other = null;

        // Faz a pergunta e reavalia; true = já há uma letra confirmada.
        const ask = async (path, params, variant) => {
            const key = `${path}?${JSON.stringify(params)}`;
            if (asked.has(key))
                return false;
            asked.add(key);
            const reply = await this._request(path, params, cancellable);
            const found = Array.isArray(reply) ? reply : reply ? [reply] : [];
            for (const r of found)
                records.set(r.id ?? records.size, r);

            const pick = pickSynced([...records.values()], {...variant, durationS, crossfadeS});
            if (pick && (!synced || pick.exact > synced.exact ||
                pick.exact === synced.exact && pick.votes >= synced.votes))
                synced = pick;
            const plain = pickBestResult(found, {...variant, durationS});
            if (lyricsRank(plain) > lyricsRank(other))
                other = plain;
            return !!synced?.exact;
        };
        const byFields = v => ({track_name: v.title, ...v.artist ? {artist_name: v.artist} : {}});

        const result = () => {
            this._learn(player, `${title}|${durationS}`,
                crossfadeHint([...records.values()], {...variants[0], durationS}));
            if (synced) {
                return {kind: 'synced', lines: synced.lines,
                    ...synced.exact ? {} : {note: 'other-version'}};
            }
            return toLyrics(other?.record, {allowSynced: false}) ?? NOT_FOUND;
        };

        // 1) Busca exata (com duração): com o álbum, com o álbum sem "(… Edition)"
        //    e sem álbum. Procura no banco inteiro, enquanto /search devolve só
        //    os 20 primeiros.
        for (const v of variants.slice(0, 3)) {
            if (!v.artist)
                continue;
            const params = {...byFields(v), ...v.album ? {album_name: v.album} : {},
                ...durationS > 0 ? {duration: String(durationS + (crossfadeS ?? 0))} : {}};
            if (await ask('/get', params, v))
                break; // falta confirmar: a busca por campos traz as outras
        }
        // 2) Busca por campos nas variações (pula as que só mudam o álbum).
        for (const v of variants.filter(x => !x.album || x === variants[0])) {
            if (await ask('/search', byFields(v), v) || synced?.exact)
                return result();
        }
        // 3) Busca exata SEM duração: com crossfade, a informada não existe no banco.
        for (const v of variants.filter(x => x.artist && !x.album)) {
            if (await ask('/get', byFields(v), v) || synced?.exact)
                return result();
        }
        // 4) Texto livre: pega grafias diferentes do artista.
        for (const v of variants.slice(0, 3)) {
            if (await ask('/search', {q: `${v.artist} ${v.title}`.trim()}, v) || synced?.exact)
                break;
        }
        return result();
    }

    // ---------- crossfade de cada player ----------
    // Com crossfade o player informa toda faixa mais curta que a gravação. Em vez
    // de depender de um player, deduzimos quanto pelas últimas músicas dele.

    _crossfadeOf(player) {
        return learnCrossfade((this._hints?.[player] ?? []).map(([, hint]) => hint));
    }

    async _loadHints(cancellable) {
        if (this._hints)
            return;
        let saved = {};
        try {
            const [contents] = await this._hintsFile.load_contents_async(cancellable);
            saved = JSON.parse(new TextDecoder().decode(contents));
        } catch (e) {
            if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                throw e;
            // ainda não existe
        }
        this._hints ??= saved && typeof saved === 'object' ? saved : {};
    }

    _learn(player, track, hint) {
        if (!player || !hint || !this._hints)
            return;
        const list = (this._hints[player] ?? []).filter(([t]) => t !== track);
        this._hints[player] = [...list, [track, hint]].slice(-CROSSFADE_TRACKS);
        this._writeDisk(this._hintsFile, this._hints);
    }

    // Devolve o JSON, ou null em 404. Lança LyricsNetworkError nos outros erros.
    async _request(path, params, cancellable) {
        const message = Soup.Message.new_from_encoded_form('GET', `${API}${path}`,
            Soup.form_encode_hash(params));

        let bytes;
        try {
            bytes = await this._session.send_and_read_async(
                message, GLib.PRIORITY_DEFAULT, cancellable);
        } catch (e) {
            if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                throw e;
            throw new LyricsNetworkError(e.message);
        }

        // status_code (número) e não get_status(): o GJS lança exceção para
        // códigos fora do enum Soup.Status, como 429 (muitas requisições).
        const status = message.status_code;
        if (status === 404)
            return null;
        if (status !== 200)
            throw new LyricsNetworkError(`HTTP ${status}`);

        try {
            return JSON.parse(new TextDecoder().decode(bytes.get_data()));
        } catch {
            throw new LyricsNetworkError('resposta inválida do servidor');
        }
    }

    async _readDisk(file, cancellable) {
        try {
            const [contents] = await file.load_contents_async(cancellable);
            const data = JSON.parse(new TextDecoder().decode(contents));
            if (!['synced', 'plain', 'instrumental', 'not-found'].includes(data?.kind))
                return null;
            // Sem sincronia (ou sem letra) há muito tempo: busca de novo.
            const age = GLib.get_real_time() - (data.fetchedAt ?? 0);
            const maxAge = {plain: PLAIN_RECHECK_US, 'not-found': NOT_FOUND_RECHECK_US}[data.kind];
            if (maxAge && !(age < maxAge))
                return null;
            return data;
        } catch (e) {
            if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                throw e;
            return null; // não existe ou está corrompido: busca de novo
        }
    }

    // Grava em segundo plano; falhar aqui não pode atrapalhar a exibição.
    async _writeDisk(file, result) {
        try {
            await this._disk.ensure();
            const bytes = new GLib.Bytes(new TextEncoder().encode(JSON.stringify(result)));
            await file.replace_contents_bytes_async(bytes, null, false,
                Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        } catch (e) {
            console.log(`[Wavebar Music] Não consegui salvar a letra no cache: ${e.message}`);
        }
    }

    destroy() {
        this._memory.clear();
        this._session = null;
    }
}
