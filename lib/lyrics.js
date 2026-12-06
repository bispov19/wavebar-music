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
import {lyricsRank, pickBestResult, searchVariants, toLyrics} from './lrc.js';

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
const CACHE_VERSION = 'v2';

/** Erro de rede/servidor (diferente de "não encontrada"). */
export class LyricsNetworkError extends Error {}

export class LyricsClient {
    constructor(session, cacheDir) {
        this._session = session;
        this._disk = new DiskCache(GLib.build_filenamev([cacheDir, 'lyrics']), MAX_DISK_FILES);
        this._memory = new LruMap(MAX_MEMORY_ENTRIES); // chave → resultado
    }

    static keyFor({title, artists, album, length}) {
        const seconds = Math.round((length ?? 0) / 1e6);
        return [CACHE_VERSION, title, (artists ?? []).join(', '), album, seconds].join('␟').toLowerCase();
    }

    /**
     * @param {object} track - {title, artists, album, length (µs)}
     * @param {Gio.Cancellable} cancellable - cancelado ao trocar de faixa
     * @returns {Promise<object>} {kind: 'synced'|'plain'|'instrumental'|'not-found', …}
     * @throws {LyricsNetworkError} sem rede / servidor fora; Gio CANCELLED se cancelado
     */
    async fetch(track, cancellable) {
        if (!track.title)
            return NOT_FOUND;

        const key = LyricsClient.keyFor(track);
        if (this._memory.has(key))
            return this._memory.get(key);

        const cacheFile = this._disk.fileFor(key, '.json');
        let result = await this._readDisk(cacheFile, cancellable);

        if (!result) {
            const found = await this._lookup(track, cancellable);
            result = toLyrics(found?.record, {allowSynced: found?.durationMatch}) ?? NOT_FOUND;
            this._writeDisk(cacheFile, {...result, fetchedAt: GLib.get_real_time()});
        }

        this._memory.set(key, result);
        return result;
    }

    /**
     * Procura a melhor letra no LRCLIB. Devolve {record, durationMatch} ou null.
     *
     * A prioridade é a letra SINCRONIZADA da versão certa: só ela permite
     * destacar a linha atual. Por isso não paramos no primeiro resultado com
     * texto (a busca exata pode devolver um registro só com texto enquanto
     * outro, da mesma versão, tem tempos) e tentamos todas as variações do
     * título antes de aceitar uma letra sem sincronia.
     */
    async _lookup({title, artists, album, length}, cancellable) {
        const durationS = Math.round((length ?? 0) / 1e6);
        const variants = searchVariants(title, artists?.[0] ?? '', album ?? '');
        const asked = new Set(); // a mesma pergunta não vai duas vezes
        let best = null;

        const ask = async (path, params) => {
            const key = `${path}?${JSON.stringify(params)}`;
            if (asked.has(key))
                return null;
            asked.add(key);
            return this._request(path, params, cancellable);
        };
        // Guarda o resultado se for melhor; true = achou a ideal (sincronizada certa).
        const consider = (results, variant) => {
            const found = pickBestResult(results, {...variant, durationS});
            if (lyricsRank(found) > lyricsRank(best))
                best = found;
            return lyricsRank(best) === 3;
        };

        // 1) Busca exata (com duração) nas variações mais fiéis: com o álbum,
        //    com o álbum sem "(Deluxe)/(… Edition)" e sem álbum. Ela procura no
        //    banco inteiro, enquanto /search devolve só os 20 primeiros — a
        //    versão com a duração certa pode não estar entre eles.
        for (const v of variants.slice(0, 3)) {
            if (!v.artist)
                continue;
            const params = {track_name: v.title, artist_name: v.artist};
            if (v.album)
                params.album_name = v.album;
            if (durationS > 0)
                params.duration = String(durationS);
            const exact = await ask('/get', params);
            if (consider(exact ? [exact] : [], v))
                return best;
        }

        // 2) Busca por campos nas variações (pula as que só mudam o álbum).
        for (const v of variants.filter(x => !x.album)) {
            const params = {track_name: v.title};
            if (v.artist)
                params.artist_name = v.artist;
            if (consider(await ask('/search', params), v))
                return best;
        }

        // 3) Texto livre: pega grafias diferentes do artista.
        for (const v of variants.slice(0, 3)) {
            if (consider(await ask('/search', {q: `${v.artist} ${v.title}`.trim()}), v))
                return best;
        }
        return best;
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
