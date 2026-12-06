// Wavebar Music
// Copyright (c) 2026 Vinícius de Souza Bispo
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
// see LICENSE file
//
// Janela de preferências da Wavebar Music (GTK 4 + libadwaita).
//
// Este arquivo NÃO roda dentro do GNOME Shell: roda num processo separado
// (o app "Extensões"). Por isso usa Gtk/Adw, e não St/Clutter. As opções vão
// para o GSettings; a extensão escuta "changed" e aplica na hora.
//
// Páginas: "Geral" (ícone no painel, contorno de progresso, aparência, Blur my
// Shell, cache) e "Sobre" (prefs/aboutPage.js).

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {buildAboutPage} from './prefs/aboutPage.js';

/** Dados da aba "Sobre" (o desenho fica em prefs/aboutPage.js). */
function aboutInfo(metadata, extensionPath) {
    return {
        name: 'Wavebar Music',
        description: 'Controle de mídia elegante e fluido para o painel do GNOME Shell.',
        version: metadata['version-name'] ?? String(metadata.version ?? '?'),
        license: 'MIT + Attribution', // a mesma do LICENSE
        repoUrl: metadata.url,
        logoPath: GLib.build_filenamev([extensionPath, 'icons', 'wavebar-music-mark.svg']),
        author: {name: 'ViniB19', role: 'Web Developer · Autor e mantenedor'},
        // Só recursos que existem de verdade (ver README).
        features: [
            'Qualquer player MPRIS',
            'Pílula compacta ou expandida',
            'Contorno de progresso na cor da capa',
            'Letras sincronizadas',
            'Progresso em forma de onda',
            'Aleatório e repetir',
            'Volume por aplicativo',
            'Vários players',
            'Tema claro e escuro',
            'Integração com o Blur my Shell',
        ],
        notice: 'Wavebar Music é um projeto independente e de código aberto. ' +
            'As letras são fornecidas pelo LRCLIB (lrclib.net).',
    };
}

const BMS_UUID = 'blur-my-shell@aunetx';
const PANEL_MODES = [
    ['compact', 'Compacto'],
    ['expanded', 'Expandido'],
];
const RING_THICKNESS = [
    ['thin', 'Fina'],
    ['medium', 'Média'],
];
const THEMES = [
    ['auto', 'Automático'],
    ['dark', 'Escuro'],
    ['light', 'Claro'],
];

// Lê (sem alterar) as configurações de popup do Blur my Shell, se instalado.
function readBlurMyShell() {
    const dirs = [
        GLib.build_filenamev([GLib.get_user_data_dir(), 'gnome-shell', 'extensions', BMS_UUID]),
        ...GLib.get_system_data_dirs().map(d =>
            GLib.build_filenamev([d, 'gnome-shell', 'extensions', BMS_UUID])),
    ];
    for (const dir of dirs) {
        const schemas = GLib.build_filenamev([dir, 'schemas']);
        if (!GLib.file_test(schemas, GLib.FileTest.IS_DIR))
            continue;
        try {
            const source = Gio.SettingsSchemaSource.new_from_directory(
                schemas, Gio.SettingsSchemaSource.get_default(), false);
            const schema = source.lookup('org.gnome.shell.extensions.blur-my-shell.popup', false);
            if (!schema?.has_key('blur'))
                return {installed: true, popups: false};
            const settings = new Gio.Settings({settings_schema: schema});
            return {installed: true, popups: true, settings};
        } catch {
            return {installed: true, popups: false};
        }
    }
    return {installed: false};
}

// ComboRow ligada a uma chave de texto com <choices> (lista de [id, rótulo]).
function choiceRow(settings, key, title, choices, subtitle = null) {
    const row = new Adw.ComboRow({
        title,
        subtitle,
        model: Gtk.StringList.new(choices.map(([, label]) => label)),
    });
    const sync = () => {
        const index = choices.findIndex(([id]) => id === settings.get_string(key));
        row.selected = Math.max(0, index);
    };
    sync();
    settings.connect(`changed::${key}`, sync);
    row.connect('notify::selected', () => {
        const id = choices[row.selected]?.[0] ?? choices[0][0];
        if (settings.get_string(key) !== id)
            settings.set_string(key, id);
    });
    return row;
}

// Linha com um slider (Gtk.Scale) ligado a uma chave inteira. O valor é
// gravado arredondado a cada movimento: a extensão aplica ao vivo.
function sliderRow(settings, key, title, {min, max, step, unit}) {
    const row = new Adw.ActionRow({title});
    const adjustment = new Gtk.Adjustment({
        lower: min,
        upper: max,
        step_increment: step,
        page_increment: step * 2,
        value: settings.get_int(key),
    });
    const scale = new Gtk.Scale({
        adjustment,
        digits: 0,
        round_digits: 0,
        draw_value: true,
        value_pos: Gtk.PositionType.RIGHT,
        hexpand: true,
        width_request: 220,
        valign: Gtk.Align.CENTER,
    });
    scale.set_format_value_func((_scale, value) => `${Math.round(value)} ${unit}`);
    adjustment.connect('value-changed', () => {
        const value = Math.round(adjustment.value);
        if (settings.get_int(key) !== value)
            settings.set_int(key, value);
    });
    settings.connect(`changed::${key}`, () => {
        if (Math.round(adjustment.value) !== settings.get_int(key))
            adjustment.value = settings.get_int(key);
    });
    row.add_suffix(scale);
    return row;
}

// Carrega o prefs.css; devolve uma função que o remove ao fechar a janela.
function loadCss(extensionPath) {
    const display = Gdk.Display.get_default();
    const provider = new Gtk.CssProvider();
    provider.load_from_path(GLib.build_filenamev([extensionPath, 'prefs.css']));
    Gtk.StyleContext.add_provider_for_display(display, provider,
        Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
    return () => Gtk.StyleContext.remove_provider_for_display(display, provider);
}

// Primeiro descendente de `widget` que satisfaz `test` (ou null).
function findWidget(widget, test) {
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        const found = test(child) ? child : findWidget(child, test);
        if (found)
            return found;
    }
    return null;
}

/**
 * Abas sempre EMBAIXO. A Adw.PreferencesWindow só usa a barra inferior em
 * janelas estreitas e não tem opção para fixá-la: mantemos a barra revelada
 * e o título no topo, mesmo quando ela tenta trocar (ao mudar de largura).
 */
function keepTabsAtBottom(window) {
    const bar = findWidget(window, w => w instanceof Adw.ViewSwitcherBar);
    // O seletor do topo divide uma Gtk.Stack com o título da janela.
    const top = findWidget(window, w => w instanceof Adw.ViewSwitcher &&
        w.get_parent() instanceof Gtk.Stack)?.get_parent();
    const title = top && findWidget(top, w => w instanceof Adw.WindowTitle);
    if (!bar || !title)
        return; // outra versão do libadwaita: fica o comportamento padrão

    const sync = () => {
        if (!bar.reveal)
            bar.reveal = true;
        if (top.visible_child !== title)
            top.visible_child = title;
    };
    bar.connect('notify::reveal', sync);
    top.connect('notify::visible-child', sync);
    sync();
}

export default class WavebarMusicPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_default_size(600, 780);

        // Pasta icons/ no tema de ícones do GTK: o ícone da aba "Sobre" é achado
        // pelo nome e recolorido no claro/escuro. (Uma vez por processo.)
        const iconTheme = Gtk.IconTheme.get_for_display(Gdk.Display.get_default());
        const iconsDir = GLib.build_filenamev([this.path, 'icons']);
        if (!iconTheme.get_search_path().includes(iconsDir))
            iconTheme.add_search_path(iconsDir);
        const unloadCss = loadCss(this.path);
        window.connect('close-request', () => {
            unloadCss();
            return false;
        });

        const general = new Adw.PreferencesPage({
            title: 'Geral',
            icon_name: 'preferences-system-symbolic',
        });
        general.add(this._panelGroup(settings));
        general.add(this._progressGroup(settings));
        general.add(this._lyricsGroup(settings));
        general.add(this._appearanceGroup(settings));
        general.add(this._blurGroup(settings));
        general.add(this._cacheGroup());
        window.add(general);

        window.add(buildAboutPage({window, info: aboutInfo(this.metadata, this.path)}));
        keepTabsAtBottom(window);
    }

    // ---------- Geral ----------

    _panelGroup(settings) {
        const group = new Adw.PreferencesGroup({
            title: 'Ícone no painel',
            description: 'Compacto mostra só as barrinhas; expandido mostra também a capa, ' +
                'o título e o artista. Sem nenhum player, o ícone some como antes.',
        });

        const show = new Adw.SwitchRow({
            title: 'Mostrar indicador no painel superior',
            subtitle: 'Útil se você usa o wavebar-music-pill na Orla Dock. ' +
                'Desligado, o card também não abre pelo painel.',
        });
        settings.bind('show-panel-indicator', show, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(show);

        const mode = choiceRow(settings, 'panel-mode', 'Modo de exibição', PANEL_MODES);
        group.add(mode);
        const maxWidth = sliderRow(settings, 'expanded-max-width', 'Largura máxima da pílula expandida',
            {min: 140, max: 320, step: 10, unit: 'px'});
        group.add(maxWidth);

        const hover = new Adw.SwitchRow({
            title: 'Expandir ao passar o mouse',
            subtitle: 'No modo compacto, mostra capa e título enquanto o mouse estiver no ícone',
        });
        settings.bind('expand-on-hover', hover, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(hover);

        const trackChange = new Adw.SwitchRow({
            title: 'Expandir ao trocar de faixa',
            subtitle: 'No modo compacto, mostra a nova música por alguns segundos',
        });
        settings.bind('expand-on-track-change', trackChange, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(trackChange);

        const duration = sliderRow(settings, 'track-change-duration',
            'Duração da expansão ao trocar de faixa', {min: 2, max: 10, step: 1, unit: 's'});
        group.add(duration);

        const cover = new Adw.SwitchRow({title: 'Mostrar capa do álbum'});
        settings.bind('show-cover', cover, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(cover);

        const scroll = new Adw.SwitchRow({
            title: 'Rolagem automática do título longo',
            subtitle: 'Desligada, o título que não couber só é esmaecido na borda',
        });
        settings.bind('scroll-long-title', scroll, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(scroll);

        // As opções de "expandir às vezes" só fazem sentido no modo compacto.
        // Com o indicador oculto, nenhuma das outras opções tem efeito.
        const syncSensitive = () => {
            const shown = settings.get_boolean('show-panel-indicator');
            const compact = settings.get_string('panel-mode') === 'compact';
            for (const row of [mode, maxWidth, cover, scroll])
                row.sensitive = shown;
            hover.sensitive = shown && compact;
            trackChange.sensitive = shown && compact;
            duration.sensitive = shown && compact && settings.get_boolean('expand-on-track-change');
        };
        syncSensitive();
        settings.connect('changed::show-panel-indicator', syncSensitive);
        settings.connect('changed::panel-mode', syncSensitive);
        settings.connect('changed::expand-on-track-change', syncSensitive);

        return group;
    }

    _lyricsGroup(settings) {
        const group = new Adw.PreferencesGroup({
            title: 'Letras',
            description: 'A linha cantada agora fica em azul, uma por vez, quando a letra tem ' +
                'tempos (sincronizada). Letras sem tempos aparecem paradas e apagadas.',
        });
        const approx = new Adw.SwitchRow({
            title: 'Destaque aproximado para letras sem sincronia',
            subtitle: 'Distribui as linhas pela duração da faixa. Pode não acompanhar a voz',
        });
        settings.bind('approximate-lyrics-sync', approx, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(approx);
        return group;
    }

    _progressGroup(settings) {
        const group = new Adw.PreferencesGroup({
            title: 'Contorno de progresso',
            description: 'Um traço em volta da pílula acompanha o tempo da música, ' +
                'começando e terminando no topo. Some em transmissões ao vivo.',
        });

        const show = new Adw.SwitchRow({title: 'Mostrar contorno de progresso'});
        settings.bind('show-progress-ring', show, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(show);

        const dynamic = new Adw.SwitchRow({
            title: 'Cor pela capa do álbum',
            subtitle: 'A cor muda a cada faixa, conforme a capa. Desligado (ou sem capa), ' +
                'usa o mesmo azul (cor de destaque) das barrinhas',
        });
        settings.bind('progress-ring-dynamic-color', dynamic, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(dynamic);

        const thickness = choiceRow(settings, 'progress-ring-thickness', 'Espessura', RING_THICKNESS);
        group.add(thickness);

        const syncSensitive = () => {
            const on = settings.get_boolean('show-panel-indicator') &&
                settings.get_boolean('show-progress-ring');
            show.sensitive = settings.get_boolean('show-panel-indicator');
            dynamic.sensitive = on;
            thickness.sensitive = on;
        };
        syncSensitive();
        settings.connect('changed::show-panel-indicator', syncSensitive);
        settings.connect('changed::show-progress-ring', syncSensitive);
        return group;
    }

    _appearanceGroup(settings) {
        const group = new Adw.PreferencesGroup({
            title: 'Aparência',
            description: 'Automático segue o Blur my Shell (se ativo) ou o tema claro/escuro ' +
                'do GNOME. O ícone do painel sempre acompanha o painel.',
        });

        const row = choiceRow(settings, 'theme', 'Tema do card', THEMES);
        group.add(row);
        return group;
    }

    _blurGroup(settings) {
        const bms = readBlurMyShell();
        let status;
        if (!bms.installed)
            status = 'Blur my Shell não está instalado.';
        else if (!bms.popups)
            status = 'Esta versão do Blur my Shell não desfoca menus.';
        else if (bms.settings.get_boolean('blur'))
            status = 'Detectado: o desfoque de menus está ligado.';
        else
            status = 'Detectado, mas o desfoque de menus está desligado nele.';

        const group = new Adw.PreferencesGroup({
            title: 'Blur my Shell',
            description: status,
        });

        const row = new Adw.SwitchRow({
            title: 'Integrar com o Blur my Shell',
            subtitle: 'Usa o fundo desfocado, o estilo claro/escuro e o raio dos cantos ' +
                'configurados nele para menus',
        });
        settings.bind('follow-blur-my-shell', row, 'active', Gio.SettingsBindFlags.DEFAULT);
        row.sensitive = !!bms.popups;
        group.add(row);
        return group;
    }

    _cacheGroup() {
        const group = new Adw.PreferencesGroup({
            title: 'Cache',
            description: 'Capas e letras ficam salvas em ~/.cache/wavebar-music para abrir mais rápido.',
        });
        const row = new Adw.ActionRow({title: 'Limpar capas e letras salvas'});
        const button = new Gtk.Button({
            label: 'Limpar',
            valign: Gtk.Align.CENTER,
            css_classes: ['destructive-action'],
        });
        button.connect('clicked', () => {
            const dir = GLib.build_filenamev([GLib.get_user_cache_dir(), 'wavebar-music']);
            for (const sub of ['covers', 'lyrics']) {
                const folder = Gio.File.new_for_path(GLib.build_filenamev([dir, sub]));
                try {
                    const en = folder.enumerate_children('standard::name',
                        Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
                    let info;
                    while ((info = en.next_file(null)))
                        folder.get_child(info.get_name()).delete(null);
                } catch {
                    // pasta ainda não existe
                }
            }
            button.label = 'Limpo';
            button.sensitive = false;
        });
        row.add_suffix(button);
        group.add(row);
        return group;
    }
}
