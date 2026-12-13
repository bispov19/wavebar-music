// Wavebar Music
// Copyright (c) 2026 Vinícius de Souza Bispo
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
// see LICENSE file
//
// Roda DENTRO do Shell aninhado, por scripts/nested-sync-test.sh.
// (Sem barras invertidas: o gdbus reinterpretaria os escapes.)
(async () => {
    const {default: Gio} = await import('gi://Gio');
    const {default: GLib} = await import('gi://GLib');
    const uuid = 'wavebar-music@vinicius';
    const ext = Main.extensionManager.lookup(uuid).stateObj;
    const ind = Main.panel.statusArea[uuid], card = ind._card, manager = ind._manager;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const byName = n => manager.players.find(p => p.busName.endsWith(`.${n}`));
    const testes = {};

    // Letra própria de cada faixa: uma linha a cada 2 s, com o nome da música.
    const pedidos = [];
    ext._services.lyrics.fetch = async track => {
        pedidos.push([track.title, track.length]);
        await wait(150);
        return {kind: 'synced', lines: Array.from({length: 150}, (_, k) => ({time: k * 2e6, text: `${track.title} ${k}`}))};
    };
    // Posição verdadeira: direto do player, sem passar pela extensão.
    const real = p => new Promise(resolve => Gio.DBus.session.call(p.busName, '/org/mpris/MediaPlayer2',
        'org.freedesktop.DBus.Properties', 'Get',
        new GLib.Variant('(ss)', ['org.mpris.MediaPlayer2.Player', 'Position']), null, 0, 2000, null,
        (c, res) => {
            try {
                resolve(c.call_finish(res).recursiveUnpack()[0]);
            } catch {
                resolve(null);
            }
        }));
    const acesas = () => card._lyricLabels.filter(r => r._lit && r._lit.opacity > 128).map(r => r._lit.text);
    // A linha acesa é a da posição real (folga: 250 ms do ciclo + avanço de 300 ms)?
    const confere = async (p, folga = 0) => {
        for (let i = 0; i < 12; i++) {
            await wait(310);
            const pos = await real(p), lit = acesas();
            const certas = [pos - 350000, pos + 450000 + folga].map(t => Math.max(0, Math.floor(t / 2e6)));
            const k = Number(lit[0]?.split(' ').pop());
            if (lit.length !== 1 || !lit[0].startsWith(`${p.metadata.title} `) || k < certas[0] || k > certas[1])
                return `pos ${(pos / 1e6).toFixed(2)}, acesas ${JSON.stringify(lit)}, esperado ${certas}`;
        }
        return true;
    };
    const abre = async p => {
        manager.selectPlayer(p);
        await wait(1500);
    };

    const nomes = ['normal', 'erros', 'segundos', 'silencioso', 'atrasada'];
    testes['seis players ao mesmo tempo, todos identificados'] = manager.players.length >= 6 ||
        manager.players.map(p => p.busName);
    ind.menu.open(false);
    await wait(1200);
    for (const n of nomes) {
        const p = byName(n);
        await abre(p);
        p.setPosition((20 + nomes.indexOf(n) * 15) * 1e6);
        await wait(3000);
        testes[`linha certa: ${n}`] = await confere(p, n === 'segundos' ? 1e6 : 0);
    }
    testes['duração atrasada refaz a busca com a duração'] =
        pedidos.filter(([t]) => t === 'Musica atrasada').at(-1)?.[1] === 330e6 || pedidos;

    // Seek feito DENTRO do player, sem avisar.
    const s = byName('silencioso');
    await abre(s);
    Gio.DBus.session.call(s.busName, '/org/mpris/MediaPlayer2', 'org.mpris.MediaPlayer2.Player', 'SetPosition',
        new GLib.Variant('(ox)', [s.metadata.trackId, 200e6]), null, 0, 2000, null, null);
    await wait(2200);
    testes['seek sem aviso é percebido'] = await confere(s);

    // Troca rápida entre players: a letra é sempre a do player mostrado.
    let misturou = null;
    for (let i = 0; i < 15; i++) {
        const p = byName(nomes[i % nomes.length]);
        manager.selectPlayer(p);
        await wait(i % 3 ? 120 : 900);
        const errada = card._lyricLabels.find(r => r._lit && !r._lit.text.startsWith(`${p.metadata.title} `));
        if (errada)
            misturou = `${p.metadata.title} mostrou ${errada._lit.text}`;
    }
    testes['trocar de player nunca mistura as letras'] = misturou ?? true;
    await abre(byName('normal'));
    testes['linha certa depois das trocas'] = await confere(byName('normal'));

    // Uma leitura que falha não tira o destaque para sempre.
    const n = byName('normal');
    n._positionUnsupported = true;
    await wait(700);
    const parada = card._lyricLines === null;
    await wait(2000);
    testes['o destaque volta depois de uma falha de posição'] = parada && await confere(n);

    // Muita coisa acontece; ninguém clica em nada.
    const st = ext._settings;
    n.next();
    await wait(600);
    for (const modo of ['compact', 'expanded']) {
        st.set_string('panel-mode', modo);
        await wait(400);
    }
    ind.menu.close(true);
    await wait(500);
    ind.menu.open(true);
    await wait(600);
    ind.menu.close(false);
    st.set_boolean('show-panel-indicator', false);
    await wait(500);
    const tocando = manager.players.filter(p => p.status === 'Playing').length;
    testes['nada pausa sozinho (troca de faixa, card, modos, ocultar o ícone)'] =
        tocando === manager.players.length || `${tocando} de ${manager.players.length} tocando`;
    st.set_boolean('show-panel-indicator', true);
    await wait(600);

    // Clique no ícone: pausa todos; o clique seguinte retoma os MESMOS.
    const bons = () => manager.players.filter(p => !p.busName.endsWith('.teimoso'));
    const estados = () => bons().map(p => p.status === 'Playing' ? 1 : 0).join('');
    byName('erros').pause('teste');
    await wait(2300);
    const antes = estados();
    Main.panel.statusArea[uuid]._onPrimaryClick();
    await wait(600);
    const pausados = estados();
    Main.panel.statusArea[uuid]._onPrimaryClick();
    await wait(2500);
    testes['dois cliques no ícone deixam tudo como estava'] =
        pausados === '00000' && estados() === antes || `${antes} → ${pausados} → ${estados()}`;

    // Sem motivo (sem ação do usuário), o comando nem sai.
    n.pause();
    testes['pause sem ação do usuário é recusado'] = n.status === 'Playing';

    // Pausa ignorada pelo player: o estado volta ao verdadeiro.
    const t = byName('teimoso');
    t.pause('teste');
    const otimista = t.status === 'Paused';
    await wait(2600);
    testes['comando ignorado pelo player: estado se corrige'] = otimista && t.status === 'Playing' || t.status;
    return {testes, pausasPedidas: 7};
})()
