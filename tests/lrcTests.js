// Wavebar Music
// Copyright (c) 2026 Vinícius de Souza Bispo
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
// see LICENSE file
import {
    approximateLines, cleanAlbum, cleanArtist, cleanTitle, crossfadeHint, findLineIndex, forceSplitArtistTitle, learnCrossfade, lyricsRank, parseLrc, pickBestResult, pickSynced,
    primaryArtist, searchTitle, searchVariants, splitArtistTitle, timingsAgree, toLyrics,
} from '../lib/lrc.js';

export function register({test, assert, assertEqual}) {
    test('parseLrc: formatos de tempo e ordenação', () => {
        const lines = parseLrc('[ar:Queen]\n[00:12.50]B\n[00:01]A\n[01:02.123]C\n[00:20:30]D');
        assertEqual(lines.map(l => l.text), ['A', 'B', 'D', 'C']);
        assertEqual(lines.map(l => l.time), [1e6, 12.5e6, 20.3e6, 62.123e6]);
    });

    test('parseLrc: vários tempos na mesma linha e linhas vazias', () => {
        const lines = parseLrc('[00:10.00][00:30.00]refrão\n[00:20.00]\n');
        assertEqual(lines.map(l => [l.time / 1e6, l.text]), [[10, 'refrão'], [20, ''], [30, 'refrão']]);
    });

    test('parseLrc: [offset:] adianta/atrasa', () => {
        assertEqual(parseLrc('[offset:+500]\n[00:10.00]x')[0].time, 9.5e6);
        assertEqual(parseLrc('[offset:-500]\n[00:10.00]x')[0].time, 10.5e6);
    });

    test('parseLrc: entrada vazia/inválida', () => {
        assertEqual(parseLrc(''), []);
        assertEqual(parseLrc(null), []);
        assertEqual(parseLrc('texto sem tempo'), []);
    });

    test('findLineIndex', () => {
        const lines = parseLrc('[00:05.00]a\n[00:10.00]b\n[00:15.00]c');
        assertEqual(findLineIndex(lines, 0), -1);
        assertEqual(findLineIndex(lines, 5e6), 0);
        assertEqual(findLineIndex(lines, 12e6), 1);
        assertEqual(findLineIndex(lines, 99e6), 2);
        assertEqual(findLineIndex([], 1), -1);
    });

    test('cleanTitle', () => {
        assertEqual(cleanTitle('Song (Official Video) [HD]'), 'Song');
        assertEqual(cleanTitle('Song - Remastered 2011'), 'Song');
        assertEqual(cleanTitle('Song - 2011 Remaster'), 'Song');
        assertEqual(cleanTitle('Song (Live at Wembley)'), 'Song (Live at Wembley)');
        assertEqual(cleanTitle('Canção (Clipe Oficial)'), 'Canção');
        assertEqual(cleanTitle('a-ha - Take On Me (Vídeo oficial)'), 'a-ha - Take On Me');
        assertEqual(cleanTitle('Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)'),
            'Rick Astley - Never Gonna Give You Up');
        assertEqual(cleanTitle('Música (Áudio Oficial)'), 'Música');
        assertEqual(cleanTitle('Hold (Vidas)'), 'Hold (Vidas)'); // "vidas" não é "vídeo"
    });

    test('cleanArtist', () => {
        assertEqual(cleanArtist('QueenVEVO'), 'Queen');
        assertEqual(cleanArtist('Queen - Topic'), 'Queen');
        assertEqual(cleanArtist('Queen Official'), 'Queen');
        assertEqual(cleanArtist('Hillsong Music'), 'Hillsong Music');
    });

    test('splitArtistTitle', () => {
        assertEqual(splitArtistTitle('a-ha - Take On Me (Vídeo oficial)', 'a-ha'),
            {title: 'Take On Me', artist: 'a-ha'});
        assertEqual(splitArtistTitle('Queen - Bohemian Rhapsody (Official Video)', 'Queen Official'),
            {title: 'Bohemian Rhapsody', artist: 'Queen'});
        assertEqual(splitArtistTitle('Artista - Música', ''), {title: 'Música', artist: 'Artista'});
        // Player de verdade com traço no título: não mexe.
        assertEqual(splitArtistTitle('Oceans - Ao Vivo', 'Hillsong United'),
            {title: 'Oceans - Ao Vivo', artist: 'Hillsong United'});
        assertEqual(splitArtistTitle('Deus Fiel', 'Gateway Worship Português'),
            {title: 'Deus Fiel', artist: 'Gateway Worship Português'});
    });

    test('forceSplitArtistTitle', () => {
        assertEqual(forceSplitArtistTitle('Tears For Fears - Everybody Wants To Rule The World (Loop y Extendido)'),
            {artist: 'Tears For Fears', title: 'Everybody Wants To Rule The World'});
        assertEqual(forceSplitArtistTitle('Sem traço'), null);
    });

    test('pickBestResult aceita trackName com "Artista - " na frente', () => {
        const r = pickBestResult([{trackName: 'Tears For Fears - Everybody Wants To Rule The World',
            artistName: 'Tears For Fears', duration: 252, syncedLyrics: '[00:01]x'}],
        {title: 'Everybody Wants To Rule The World', artist: 'Tears For Fears', durationS: 1046});
        assertEqual(r.durationMatch, false);
    });

    test('pickBestResult: duração certa ganha; só duração errada → durationMatch=false', () => {
        const results = [
            {trackName: 'Song', artistName: 'Band', duration: 300, plainLyrics: 'x'},
            {trackName: 'Song', artistName: 'Band', duration: 201, plainLyrics: 'x'},
            {trackName: 'Song', artistName: 'Band', duration: 200, syncedLyrics: '[00:01]x', plainLyrics: 'x'},
            {trackName: 'Outra', artistName: 'Band', duration: 200, syncedLyrics: '[00:01]x'},
        ];
        const ok = pickBestResult(results, {title: 'Song', artist: 'Band', durationS: 200});
        assertEqual([ok.record.duration, ok.durationMatch], [200, true]);
        const loose = pickBestResult(results, {title: 'Song', artist: 'Band', durationS: 244});
        assertEqual(loose.durationMatch, false);
        assertEqual(pickBestResult(results, {title: 'Nada', artist: 'Band', durationS: 200}), null);
        assertEqual(pickBestResult([], {title: 'x'}), null);
        assertEqual(pickBestResult(null, {title: 'x'}), null);
    });

    test('toLyrics', () => {
        assertEqual(toLyrics({syncedLyrics: '[00:01]a'}).kind, 'synced');
        assertEqual(toLyrics({syncedLyrics: '', plainLyrics: ' a '}), {kind: 'plain', text: 'a'});
        assertEqual(toLyrics({instrumental: true}), {kind: 'instrumental'});
        assertEqual(toLyrics({syncedLyrics: '[00:01]a\n[00:02]b', plainLyrics: ''}, {allowSynced: false}),
            {kind: 'plain', text: 'a\nb'});
        assertEqual(toLyrics({}), null);
        assert(toLyrics(null) === null, 'null');
    });

    test('parseLrc: [mm:ss.xx], [mm:ss.xxx], [mm:ss], metadados e linhas vazias', () => {
        const lines = parseLrc('[ar:X]\n[ti:Y]\n[length:03:20]\n\n[00:01.5]a\n[00:02.25]b\n[00:03.125]c\n[00:04]d\n[00:05.00]\n');
        assertEqual(lines.map(l => [l.time / 1000, l.text]),
            [[1500, 'a'], [2250, 'b'], [3125, 'c'], [4000, 'd'], [5000, '']]);
    });

    test('searchTitle tira participações, From e ao vivo', () => {
        assertEqual(searchTitle('Shallow (feat. Bradley Cooper)'), 'Shallow');
        assertEqual(searchTitle('Song ft. Other'), 'Song');
        assertEqual(searchTitle('Footloose - From "Footloose" Soundtrack'), 'Footloose');
        assertEqual(searchTitle('Let It Go (From "Frozen")'), 'Let It Go');
        assertEqual(searchTitle('Pós (Ao Vivo)'), 'Pós');
        assertEqual(searchTitle('Tubarões Ao Vivo'), 'Tubarões');
        assertEqual(searchTitle('Oceans - Ao Vivo'), 'Oceans');
        assertEqual(searchTitle('Hotel California (Live on MTV, 1994)'), 'Hotel California');
        assertEqual(searchTitle('Yesterday - Remastered 2009'), 'Yesterday');
        // Palavras normais não somem.
        assertEqual(searchTitle('Live and Let Die'), 'Live and Let Die');
        assertEqual(searchTitle('Liverpool'), 'Liverpool');
    });

    test('primaryArtist mantém duplas', () => {
        assertEqual(primaryArtist('Henrique & Juliano'), 'Henrique & Juliano');
        assertEqual(primaryArtist('Felipe e Rodrigo'), 'Felipe e Rodrigo');
        assertEqual(primaryArtist('Anitta feat. Pedro Sampaio'), 'Anitta');
        assertEqual(primaryArtist('A, B'), 'A');
    });

    test('searchVariants: da mais fiel à mais solta, sem repetir', () => {
        const v = searchVariants('Shallow (feat. Bradley Cooper)', 'Lady Gaga', 'A Star Is Born');
        assertEqual(v[0], {title: 'Shallow (feat. Bradley Cooper)', artist: 'Lady Gaga', album: 'A Star Is Born'});
        assert(v.some(x => x.title === 'Shallow' && x.artist === 'Lady Gaga'), 'sem a variação limpa');
        assertEqual(searchVariants('Song', 'Band').length, 1);
        const yt = searchVariants('Queen - Bohemian Rhapsody (Official Video)', 'Queen Official');
        assert(yt.some(x => x.title === 'Bohemian Rhapsody' && x.artist === 'Queen'), 'vídeo não separado');
    });

    test('pickBestResult: sincronizada da versão certa ganha de texto com título idêntico', () => {
        const results = [
            {trackName: 'Pós', artistName: 'Felipe e Rodrigo', duration: 175, plainLyrics: 'x'},
            {trackName: 'Pós (Ao Vivo)', artistName: 'Felipe e Rodrigo', duration: 176, syncedLyrics: '[00:01]x'},
        ];
        const r = pickBestResult(results, {title: 'Pós', artist: 'Felipe e Rodrigo', durationS: 175});
        assertEqual([r.record.trackName, lyricsRank(r)], ['Pós (Ao Vivo)', 3]);
    });

    test('pickBestResult: artista diferente perde', () => {
        const results = [
            {trackName: 'Leão', artistName: 'Outra Pessoa', duration: 166, syncedLyrics: '[00:01]x'},
            {trackName: 'Leão', artistName: 'Marília Mendonça', duration: 166, plainLyrics: 'x'},
        ];
        const r = pickBestResult(results, {title: 'Leão', artist: 'Marilia Mendonca', durationS: 166});
        assertEqual(r.record.artistName, 'Marília Mendonça');
    });

    test('lyricsRank', () => {
        assertEqual(lyricsRank(null), 0);
        assertEqual(lyricsRank({record: {syncedLyrics: '[00:01]a'}, durationMatch: false}), 1);
        assertEqual(lyricsRank({record: {plainLyrics: 'a'}, durationMatch: true}), 2);
        assertEqual(lyricsRank({record: {syncedLyrics: 'sem tempos'}, durationMatch: true}), 2);
        assertEqual(lyricsRank({record: {syncedLyrics: '[00:01]a'}, durationMatch: true}), 3);
    });

    test('cleanAlbum e searchTitle tiram edições', () => {
        assertEqual(cleanAlbum('The Innocents (21st Anniversary Edition)'), 'The Innocents');
        assertEqual(cleanAlbum('Abbey Road (Super Deluxe Edition)'), 'Abbey Road');
        assertEqual(cleanAlbum('A Night at the Opera (2011 Remaster)'), 'A Night at the Opera');
        assertEqual(cleanAlbum('Rumours'), 'Rumours');
        assertEqual(searchTitle('A Little Respect (Remastered 2009)'), 'A Little Respect');
        assertEqual(searchTitle('Song (Deluxe Version)'), 'Song');
    });

    test('searchVariants inclui o álbum limpo e a busca sem álbum', () => {
        const v = searchVariants('A Little Respect', 'Erasure', 'The Innocents (21st Anniversary Edition)');
        assertEqual(v.slice(0, 3).map(x => x.album),
            ['The Innocents (21st Anniversary Edition)', 'The Innocents', '']);
    });

    test('approximateLines: uma linha por vez, pausas não acendem', () => {
        const lines = approximateLines('a\nb\n\nc\n', 300e6);
        assertEqual(lines.map(l => [l.time / 1e6, l.text]), [[0, 'a'], [100, 'b'], [200, ''], [200, 'c']]);
        // No tempo de "c", acende "c" (não a pausa).
        assertEqual(lines[findLineIndex(lines, 200e6)].text, 'c');
        assertEqual(approximateLines('a', 0), []);
        assertEqual(approximateLines('', 100e6), []);
    });

    // LRC de mentira: 8 linhas a cada 10 s, deslocadas por `offset` segundos.
    const lrc = (offset, jitter = 0) => Array.from({length: 8}, (_, k) => {
        const t = 10 + k * 10 + offset + (k % 2) * jitter;
        return `[${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}]linha ${k}`;
    }).join('\n');
    const rec = (id, duration, syncedLyrics, extra = {}) =>
        ({id, trackName: 'Song', artistName: 'Band', duration, syncedLyrics, ...extra});
    const want = {title: 'Song', artist: 'Band', durationS: 100};

    test('timingsAgree: pequena diferença concorda, deslocada não', () => {
        assert(timingsAgree(parseLrc(lrc(0)), parseLrc(lrc(0.3, 0.2))), 'devia concordar');
        assert(!timingsAgree(parseLrc(lrc(0)), parseLrc(lrc(2))), 'deslocada 2 s');
    });

    test('pickSynced: o registro mal cronometrado perde para o consenso', () => {
        // O primeiro tem a duração exata, mas está 3 s fora; dois independentes concordam.
        const r = pickSynced([rec(1, 100, lrc(3)), rec(2, 101, lrc(0)), rec(3, 102, lrc(0.2))], want);
        assertEqual([r.record.id, r.votes, r.exact], [2, 1, true]);
    });

    test('pickSynced: cópias idênticas não contam como confirmação', () => {
        const r = pickSynced([rec(1, 100, lrc(3)), rec(2, 101, lrc(3)), rec(3, 101, lrc(0)), rec(4, 102, lrc(0.2))], want);
        assertEqual(r.record.id, 3);
    });

    test('pickSynced: outra duração só se couber, e com exact=false', () => {
        const r = pickSynced([rec(1, 117, lrc(0))], want);
        assertEqual([r.record.id, r.exact], [1, false]);
        assertEqual(pickSynced([rec(1, 140, lrc(0))], want), null);      // longe demais
        assertEqual(pickSynced([rec(1, 117, lrc(25))], want), null);     // não cabe na faixa
        // Player sem duração: usa, mas sem garantia.
        assertEqual(pickSynced([rec(1, 112, lrc(0))], {...want, durationS: 0}).exact, false);
    });

    test('pickSynced: crossfade encurta a faixa em até 12 s', () => {
        // Spotify com crossfade: informa 108 s para uma música de 120 s, e a
        // última linha pode até passar do fim informado.
        const r = pickSynced([rec(1, 120, lrc(30))], {...want, durationS: 108});
        assertEqual([r.record.id, r.exact], [1, true]);
        // Um registro de 107 s mal cronometrado não vence o consenso dos de 120 s.
        const c = pickSynced([rec(1, 107, lrc(4)), rec(2, 120, lrc(0)), rec(3, 119, lrc(0.2))],
            {...want, durationS: 108});
        assert(c.record.id !== 1, 'pegou o mal cronometrado');
        // O contrário (registro 12 s mais curto) não é crossfade.
        assertEqual(pickSynced([rec(1, 88, lrc(0))], want).exact, false);
    });

    test('pickSynced: rejeita outra música, outro artista e outra versão', () => {
        assertEqual(pickSynced([rec(1, 100, lrc(0), {trackName: 'Song of Love'})], want), null);
        assertEqual(pickSynced([rec(1, 100, lrc(0), {artistName: 'Outra'})], want), null);
        assertEqual(pickSynced([rec(1, 100, lrc(0), {trackName: 'Song (Live)'})], want), null);
        assertEqual(pickSynced([rec(1, 100, lrc(0), {trackName: 'Song (Sped Up)'})], want), null);
        assertEqual(pickSynced([rec(1, 100, lrc(0), {trackName: 'Song (Ao Vivo)'})],
            {...want, title: 'Song - Live'}).record.id, 1);
        assertEqual(pickSynced([rec(1, 100, 'sem tempos')], want), null);
        assertEqual(pickSynced(null, want), null);
    });

    test('learnCrossfade: deduz 12 s, 0 s ou espera ter certeza', () => {
        const hint = (durationS, ...durations) => crossfadeHint(
            durations.map(d => ({trackName: 'Song', artistName: 'Band', duration: d})), {...want, durationS});
        const fade = [hint(108, 120, 120, 107), hint(200, 212, 211.5), hint(150, 162, 150)];
        assertEqual(learnCrossfade(fade.slice(0, 2)), null);
        assertEqual(learnCrossfade(fade), 12);
        assertEqual(learnCrossfade([hint(120, 120, 121), hint(200, 200), hint(150, 151, 162)]), 0);
        assertEqual(hint(100), null);
        // Com o crossfade conhecido, a edição que bate por acaso perde.
        const r = pickSynced([rec(1, 108, lrc(4)), rec(2, 109, lrc(4.2)), rec(3, 120, lrc(0))],
            {...want, durationS: 108, crossfadeS: 12});
        assertEqual(r.record.id, 3);
    });
}
