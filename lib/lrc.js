// Wavebar Music
// Copyright (c) 2026 Vinícius de Souza Bispo
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
// see LICENSE file
//
// Letras: parser LRC e escolha do melhor resultado do LRCLIB.
// Funções puras (sem Shell): testadas em tests/lrcTests.js.

// [mm:ss], [mm:ss.x], [mm:ss.xx], [mm:ss.xxx] e a variante [mm:ss:xx]
const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_TAG = /^\[offset:\s*([+-]?\d+)\s*\]/i;

/**
 * Converte texto LRC em [{time (µs), text}], ordenado por tempo.
 * Uma linha pode ter vários tempos ("[00:10.00][01:20.00]refrão").
 * Linhas vazias viram pausas instrumentais (text = '').
 */
export function parseLrc(lrc) {
    const lines = [];
    let offsetMs = 0;

    for (const raw of String(lrc ?? '').split(/\r?\n/)) {
        const offset = raw.trim().match(OFFSET_TAG);
        if (offset) {
            offsetMs = Number(offset[1]);
            continue;
        }

        const times = [];
        let lastIndex = 0;
        TIME_TAG.lastIndex = 0;
        let m;
        while ((m = TIME_TAG.exec(raw)) !== null) {
            // Só tags no começo da linha (ou coladas umas nas outras) contam.
            if (m.index !== lastIndex)
                break;
            const frac = m[3] ? Number(m[3].padEnd(3, '0')) : 0;
            times.push((Number(m[1]) * 60 + Number(m[2])) * 1000 + frac);
            lastIndex = TIME_TAG.lastIndex;
        }
        if (times.length === 0)
            continue; // metadados ([ar:], [ti:]…) ou lixo

        const text = raw.slice(lastIndex).trim();
        for (const ms of times)
            lines.push({time: Math.max(0, ms - offsetMs) * 1000, text});
    }

    lines.sort((a, b) => a.time - b.time);
    return lines;
}

/** Índice da linha ativa em `positionUs` (-1 antes da primeira). Busca binária. */
export function findLineIndex(lines, positionUs) {
    let lo = 0, hi = lines.length - 1, found = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (lines[mid].time <= positionUs) {
            found = mid;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return found;
}

// Palavras que marcam "lixo" entre parênteses/colchetes em títulos de vídeo.
// Sem \b: ele não entende acentos ("vídeo"); usamos "não é letra" (\p{L}) ao redor.
const NOISE_WORDS = 'official|oficial|v[ií]deo|[aá]udio|lyrics?|letra|legendad[oa]|' +
    'visuali[sz]er|remaster(?:ed|izad[oa])?|hd|hq|4k|mv|m/v|clipe';
const NOISE = new RegExp(
    `\\s*[([](?:[^)\\]]*(?<!\\p{L})(?:${NOISE_WORDS})(?!\\p{L})[^)\\]]*)[)\\]]`, 'giu');
const REMASTER_SUFFIX = /\s+[-–—]\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|mono|stereo|radio edit|single version)\b.*$/i;
const DASH = /\s+[-–—]\s+/;
const CHANNEL_SUFFIX = /\s*(?:-\s*topic|vevo|official(?:\s+channel)?|oficial)\s*$/i;

/**
 * Limpa títulos "sujos" (comuns em navegadores/YouTube):
 * "Song (Official Video) [HD]" → "Song"; "Song - Remastered 2011" → "Song".
 */
export function cleanTitle(title) {
    return String(title ?? '')
        .replace(NOISE, '')
        .replace(REMASTER_SUFFIX, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

/** "QueenVEVO" → "Queen"; "Queen - Topic" → "Queen"; "a-ha Official" → "a-ha". */
export function cleanArtist(artist) {
    return String(artist ?? '').replace(CHANNEL_SUFFIX, '').trim();
}

/**
 * Vídeos costumam vir como título "Artista - Música" e artista = nome do canal.
 * Se a parte antes do traço "parece" o artista (ou não há artista), separa.
 * Senão devolve como veio (ex.: "Música - Ao Vivo" de um player de verdade).
 */
export function splitArtistTitle(title, artist) {
    const cleanT = cleanTitle(title);
    const cleanA = cleanArtist(artist);
    const parts = cleanT.split(DASH);
    if (parts.length < 2)
        return {title: cleanT, artist: cleanA};

    const left = parts[0].trim();
    const right = parts.slice(1).join(' - ').trim();
    const l = normalize(left), a = normalize(cleanA);
    if (!a || l === a || l.includes(a) || a.includes(l) || l.replace(/ /g, '') === a.replace(/ /g, ''))
        return {title: right, artist: left};
    return {title: cleanT, artist: cleanA};
}

/**
 * Último recurso para vídeos: separa "X - Y" mesmo sem o X bater com o
 * artista (canais de terceiros, ex.: "LoopMusic") e tira QUALQUER parêntese.
 * Devolve null se o título não tem traço.
 */
export function forceSplitArtistTitle(title) {
    const parts = cleanTitle(title).split(DASH);
    if (parts.length < 2)
        return null;
    const strip = t => t.replace(/\s*[([][^)\]]*[)\]]/g, '').trim();
    const artist = strip(parts[0]);
    const song = strip(parts.slice(1).join(' - '));
    return artist && song ? {artist, title: song} : null;
}

// Partes do título que só atrapalham a BUSCA da letra (o título mostrado no
// card não muda): participações, "From … Soundtrack" e versões ao vivo.
const FEAT_BRACKET = /\s*[([]\s*(?:feat\.?|ft\.?|featuring|with|part\.?|participa[çc][ãa]o(?:\s+especial)?)(?:\s|\.)[^)\]]*[)\]]/giu;
const FEAT_TAIL = /\s+(?:feat\.?|ft\.?|featuring)\s.*$/iu;
const FROM_SOURCE = /\s*(?:[-–—]\s*from\s+["“'].*$|[([]\s*from\s+["“'][^)\]]*[)\]])/iu;
const EDITION = /\s*[([][^)\]]*(?<!\p{L})(?:edition|edição|deluxe|anniversary|aniversário|expanded|bonus|remaster(?:ed)?|remasterizad[oa]|version|versão)(?!\p{L})[^)\]]*[)\]]/giu;
const LIVE = /\s*(?:[([]\s*(?:live|ao vivo|en vivo)(?:\s[^)\]]*)?[)\]]|[-–—]\s*(?:live|ao vivo|en vivo)(?:\s.*)?$|\s(?:live|ao vivo|en vivo)$)/giu;

/** Título só para buscar: sem participações, "From …" e marcas de ao vivo. */
export function searchTitle(title) {
    return cleanTitle(title)
        .replace(EDITION, '')
        .replace(FEAT_BRACKET, '')
        .replace(FROM_SOURCE, '')
        .replace(LIVE, '')
        .replace(FEAT_TAIL, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

/** Álbum sem "(21st Anniversary Edition)", "(Deluxe)", "(Remastered)"… */
export function cleanAlbum(album) {
    return String(album ?? '').replace(EDITION, '').replace(/\s{2,}/g, ' ').trim();
}

/**
 * Letra sem tempos → linhas com tempos APROXIMADOS (opção "Destaque
 * aproximado"): as linhas com texto dividem a duração por igual; linhas em
 * branco viram pausas com o tempo da linha seguinte (nunca ficam acesas).
 */
export function approximateLines(text, lengthUs) {
    const raw = String(text ?? '').trim().split(/\r?\n/).map(l => l.trim());
    const count = raw.filter(Boolean).length;
    if (!count || !(lengthUs > 0))
        return [];
    const lines = [];
    let k = 0;
    for (const t of raw) {
        if (t)
            lines.push({time: Math.round(lengthUs * k++ / count), text: t});
        else if (lines.length)
            lines.push({time: Math.round(lengthUs * k / count), text: ''});
    }
    // Tempos iguais: a pausa vem antes da linha, e a linha é que acende.
    return lines;
}

/** "Artista feat. Outro" → "Artista" (duplas como "Henrique & Juliano" ficam). */
export function primaryArtist(artist) {
    return cleanArtist(artist).split(/\s*,\s*|\s+(?:feat\.?|ft\.?|featuring)\s+/iu)[0].trim();
}

/**
 * Variações de título/artista para buscar a letra, da mais fiel à mais solta:
 *  1. como o player mandou (com o álbum, para a busca exata);
 *  2. título limpo e "Artista - Música" de vídeos separado;
 *  3. sem participações, "From …" e "(Ao Vivo)";
 *  4. vídeo de canal de terceiros: "X - Y" à força;
 *  5. sem nenhum parêntese.
 * Sem repetições. Cada uma é {title, artist, album}.
 */
export function searchVariants(title, artist, album = '') {
    const list = [];
    const seen = new Set();
    const add = (t, a, alb = '') => {
        t = String(t ?? '').trim();
        a = String(a ?? '').trim();
        const key = `${normalize(t)}|${normalize(a)}|${alb ? normalize(alb) : ''}`;
        if (t && !seen.has(key)) {
            seen.add(key);
            list.push({title: t, artist: a, album: alb});
        }
    };
    const base = splitArtistTitle(title, artist);
    add(title, cleanArtist(artist), album);
    add(base.title, base.artist, cleanAlbum(album));
    add(base.title, base.artist);
    add(searchTitle(base.title), primaryArtist(base.artist));
    const forced = forceSplitArtistTitle(title);
    if (forced)
        add(forced.title, forced.artist);
    add(searchTitle(base.title).replace(/\s*[([][^)\]]*[)\]]/g, ''), primaryArtist(base.artist));
    return list;
}

/**
 * Quão útil é um resultado de pickBestResult():
 * 3 = sincronizada e da versão certa (duração bate) — dá para destacar a linha;
 * 2 = da versão certa, mas sem sincronia (ou instrumental);
 * 1 = de outra versão (só serve como texto); 0 = nada.
 */
export function lyricsRank(found) {
    if (!found)
        return 0;
    if (!found.durationMatch)
        return 1;
    return found.record.syncedLyrics && parseLrc(found.record.syncedLyrics).length > 0 ? 3 : 2;
}

const normalize = s => String(s ?? '').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Escolhe o melhor item de /api/search. Pontua título/artista parecidos,
 * duração próxima e letra sincronizada.
 * Devolve {record, durationMatch} ou null. durationMatch = false quando só
 * havia versões com duração diferente (ex.: clipe com introdução): aí a
 * sincronia ficaria errada e a interface deve mostrar a letra sem sincronia.
 */
export function pickBestResult(results, {title, artist, durationS}) {
    if (!Array.isArray(results))
        return null;
    const wantTitle = normalize(cleanTitle(title));
    const wantArtist = normalize(cleanArtist(artist));

    let best = null;
    for (const r of results) {
        if (!r || (!r.syncedLyrics && !r.plainLyrics && !r.instrumental))
            continue;

        const gotTitle = normalize(r.trackName);
        let score = 0;
        if (gotTitle === wantTitle)
            score += 4;
        else if (wantTitle && gotTitle && (gotTitle.includes(wantTitle) || wantTitle.includes(gotTitle)))
            score += 2;
        else
            continue; // título diferente: é outra música

        const gotArtist = normalize(r.artistName);
        if (wantArtist && gotArtist) {
            // Artista diferente: provavelmente outra música com o mesmo nome.
            score += gotArtist.includes(wantArtist) || wantArtist.includes(gotArtist) ? 2 : -5;
        }

        let durationMatch = true;
        if (durationS > 0 && r.duration > 0) {
            const diff = Math.abs(r.duration - durationS);
            durationMatch = diff <= 3;
            score += durationMatch ? 3 - diff : -Math.min(diff, 60) / 20;
        }
        // Versão com a duração certa sempre ganha de uma com duração errada,
        // e, entre as certas, a SINCRONIZADA ganha (é ela que destaca a linha).
        if (durationMatch)
            score += r.syncedLyrics ? 16 : 10;
        else if (r.syncedLyrics)
            score += 1.5;

        if (!best || score > best.score)
            best = {record: r, durationMatch, score};
    }
    return best && {record: best.record, durationMatch: best.durationMatch};
}

// Versões com outro andamento/arranjo: só servem se a faixa também for assim.
const OTHER_VERSION = /(?<!\p{L})(live|ao vivo|en vivo|acoustic|ac[uú]stic[oa]|remix|sped up|slowed|nightcore|karaoke|instrumental|demo|cover|extended)(?!\p{L})/giu;
const versionMarks = t => new Set([...String(t ?? '').matchAll(OTHER_VERSION)]
    .map(m => normalize(m[1]).replace('en vivo', 'live').replace('ao vivo', 'live').replace('acustico', 'acoustic').replace('acustica', 'acoustic')));
const sameVersion = (a, b) => {
    const x = versionMarks(a), y = versionMarks(b);
    return x.size === y.size && [...x].every(m => y.has(m));
};

const SAME_LENGTH_S = 3;        // até aqui, é a mesma gravação
// Com crossfade, o player informa a faixa MAIS CURTA: ela "acaba" quando a
// próxima começa a entrar (Spotify: até 12 s). O começo e os tempos são os mesmos.
const CROSSFADE_S = 12.5;
const OTHER_LENGTH_S = 20;      // até aqui, os tempos costumam servir (com aviso)
const AGREE_OFFSET_US = 0.7e6;  // diferença típica de tempo para "concordar"

/**
 * Duas letras sincronizadas contam a mesma história? Compara o tempo da
 * primeira vez de cada linha em comum: a diferença mediana tem de ser pequena e
 * a maioria das linhas tem de segui-la.
 */
export function timingsAgree(a, b) {
    const firsts = lines => {
        const map = new Map();
        for (const l of lines) {
            const t = normalize(l.text);
            if (t && !map.has(t))
                map.set(t, l.time);
        }
        return map;
    };
    const A = firsts(a), B = firsts(b);
    const diffs = [...A].filter(([t]) => B.has(t)).map(([t, time]) => B.get(t) - time);
    if (diffs.length < Math.max(3, Math.min(A.size, B.size) / 2))
        return false;
    const median = [...diffs].sort((x, y) => x - y)[diffs.length >> 1];
    return Math.abs(median) <= AGREE_OFFSET_US &&
        diffs.filter(d => Math.abs(d) <= 1e6).length >= diffs.length * 0.75;
}

/**
 * Escolhe a letra sincronizada mais CONFIÁVEL entre os registros achados.
 *
 * O LRCLIB é colaborativo e tem registros mal cronometrados, mesmo com a
 * duração certa (medido: ~1 em 4 pares discorda em mais de 0,7 s). Em vez de
 * aceitar o primeiro, vence o que tem mais registros INDEPENDENTES concordando
 * com os seus tempos; cópias idênticas contam uma vez só.
 *
 * Devolve null ou {record, lines, votes, exact}. exact = true: mesma gravação
 * (duração igual, ou encurtada por crossfade); false: só há versão com outra duração (ou o player não informa a duração): pode haver diferença.
 */
export function pickSynced(records, {title, artist, durationS, crossfadeS = null}) {
    const wantTitle = normalize(searchTitle(title));
    const wantArtist = normalize(primaryArtist(artist));
    const seen = new Set();
    const candidates = [];
    for (const record of records ?? []) {
        if (!record?.syncedLyrics || !sameVersion(title, record.trackName))
            continue;
        const gotTitle = normalize(searchTitle(record.trackName));
        const gotArtist = normalize(record.artistName);
        // Título igual, ou com "Artista - " / número da faixa na frente.
        if (!wantTitle || !(gotTitle === wantTitle || gotTitle.endsWith(` ${wantTitle}`)))
            continue;
        if (wantArtist && !(gotArtist && (gotArtist.includes(wantArtist) || wantArtist.includes(gotArtist))))
            continue;
        const lines = parseLrc(record.syncedLyrics);
        const sung = lines.filter(l => l.text);
        if (sung.length < 2 || sung[0].time === sung.at(-1).time)
            continue;
        // Positivo: o registro é mais longo que a faixa informada.
        const extra = durationS > 0 && record.duration > 0 ? record.duration - durationS : null;
        const print = `${Math.round(record.duration ?? 0)}|${lines.map(l => l.time).join()}`;
        if (seen.has(print))
            continue;
        seen.add(print);
        candidates.push({record, lines, extra, last: sung.at(-1).time});
    }

    // Crossfade conhecido: procura a duração verdadeira. Senão (ou se não houver
    // nada com ela), aceita qualquer encurtamento possível.
    let exact = crossfadeS === null ? [] : candidates.filter(c => c.extra !== null &&
        Math.abs(c.extra - crossfadeS) <= SAME_LENGTH_S);
    if (!exact.length) {
        exact = candidates.filter(c => c.extra !== null &&
            c.extra >= -SAME_LENGTH_S && c.extra <= CROSSFADE_S);
    }
    // Outra duração: só se a letra toda cabe na faixa que está tocando.
    const pool = exact.length ? exact : candidates.filter(c => c.extra === null ||
        Math.abs(c.extra) <= OTHER_LENGTH_S && c.last <= (durationS + 1) * 1e6);
    if (!pool.length)
        return null;

    const times = c => c.lines.map(l => l.time).join();
    for (const c of pool) {
        const voters = new Set(candidates
            .filter(o => times(o) !== times(c) && timingsAgree(c.lines, o.lines)).map(times));
        c.votes = voters.size;
    }
    const gap = c => Math.abs((c.extra ?? 0) - (crossfadeS ?? 0));
    pool.sort((a, b) => b.votes - a.votes || gap(a) - gap(b));
    const best = pool[0];
    return {record: best.record, lines: best.lines, votes: best.votes, exact: exact.length > 0};
}

/**
 * Pista de crossfade de UMA música: que fração dos registros dela é c segundos
 * mais longa que a duração informada, para c de 0 a 12. null sem registros.
 */
export function crossfadeHint(records, {title, artist, durationS}) {
    const wantTitle = normalize(searchTitle(title));
    const wantArtist = normalize(primaryArtist(artist));
    const extras = (records ?? []).filter(r => r?.duration > 0 && durationS > 0 &&
        normalize(searchTitle(r.trackName)) === wantTitle && sameVersion(title, r.trackName) &&
        normalize(r.artistName).includes(wantArtist)).map(r => r.duration - durationS);
    if (!extras.length)
        return null;
    return Array.from({length: 13}, (_, c) =>
        extras.filter(e => Math.abs(e - c) <= 1.2).length / extras.length);
}

/**
 * Crossfade de um player (s) a partir das pistas das últimas músicas; null
 * enquanto não há certeza. 0 = informa a duração certa.
 */
export function learnCrossfade(hints) {
    if (hints.length < 3)
        return null;
    const score = Array.from({length: 13}, (_, c) =>
        hints.reduce((sum, h) => sum + h[c], 0) / hints.length);
    // Valores vizinhos costumam empatar (folga de 1,2 s): fica com o do meio.
    const top = Math.max(...score);
    const tied = score.flatMap((s, c) => s > top - 1e-6 ? [c] : []);
    const best = tied[tied.length >> 1];
    if (score[best] < 0.3)
        return null;
    // Na dúvida entre "não encurta" e um valor qualquer, fica com 0.
    return best > 1 && score[best] < score[0] * 1.5 ? null : best <= 1 ? 0 : best;
}

/**
 * Converte uma resposta do LRCLIB no formato usado pela interface
 * (allowSynced = false força a versão sem sincronia):
 *   {kind: 'synced', lines} | {kind: 'plain', text} | {kind: 'instrumental'} | null
 */
export function toLyrics(record, {allowSynced = true} = {}) {
    if (!record)
        return null;
    if (record.syncedLyrics && allowSynced) {
        const lines = parseLrc(record.syncedLyrics);
        if (lines.length > 0)
            return {kind: 'synced', lines};
    }
    if (record.plainLyrics?.trim())
        return {kind: 'plain', text: record.plainLyrics.trim()};
    if (record.syncedLyrics) {
        // Sem plainLyrics: tira os tempos da sincronizada.
        const text = parseLrc(record.syncedLyrics).map(l => l.text).join('\n').trim();
        if (text)
            return {kind: 'plain', text};
    }
    if (record.instrumental)
        return {kind: 'instrumental'};
    return null;
}
