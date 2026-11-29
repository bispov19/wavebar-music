// Wavebar Music
// Copyright (c) 2026 Vinícius de Souza Bispo
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
// see LICENSE file
//
// Abre a janela de preferências de verdade, passa por todas as páginas e
// salva uma captura de cada. Também serve de teste: falha se alguma não abrir.
//
// Uso: gjs -m render-prefs.js <pasta-da-extensão> <pasta-de-saída>

import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import System from 'system';

const [extensionDir, outDir] = ARGV;
String.prototype.format = imports.format.format;
Gio.resources_register(Gio.Resource.load(
    '/usr/share/gnome-shell/org.gnome.Shell.Extensions.src.gresource'));
Adw.init();
Adw.StyleManager.get_default().color_scheme = Adw.ColorScheme.FORCE_DARK;

const metadata = JSON.parse(new TextDecoder().decode(
    GLib.file_get_contents(`${extensionDir}/metadata.json`)[1]));
metadata.path = extensionDir;
metadata.dir = Gio.File.new_for_path(extensionDir);
const prefs = new (await import(`file://${extensionDir}/prefs.js`)).default(metadata);

const window = new Adw.PreferencesWindow();
const pages = [];
const add = window.add.bind(window);
window.add = page => {
    pages.push(page);
    add(page);
};
await prefs.fillPreferencesWindow(window);
window.set_default_size(760, 900);
window.present();

// Callbacks, e não await: dentro do MainLoop as continuações não rodariam.
// As abas têm de ficar embaixo em qualquer largura.
function find(widget, test) {
    for (let c = widget.get_first_child(); c; c = c.get_next_sibling()) {
        const found = test(c) ? c : find(c, test);
        if (found)
            return found;
    }
    return null;
}
function checkTabs() {
    const bar = find(window, w => w instanceof Adw.ViewSwitcherBar);
    const top = find(window, w => w instanceof Adw.ViewSwitcher && w.get_parent() instanceof Gtk.Stack);
    const ok = bar?.reveal && bar.get_mapped() && bar.get_height() > 20 && !top.get_mapped();
    print(`${ok ? 'PASS' : 'FAIL'} abas embaixo com ${window.get_width()}px`);
    failed ||= !ok;
}
const WIDTHS = [1000, 420, 600, 760];
function resize(i) {
    if (i >= WIDTHS.length) {
        capture(0);
        return;
    }
    window.set_default_size(WIDTHS[i], 900);
    after(900, () => {
        checkTabs();
        resize(i + 1);
    });
}

const loop = new GLib.MainLoop(null, false);
let failed = pages.length === 0;
const after = (ms, fn) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    try {
        fn();
    } catch (e) {
        print(`FAIL ${e}\n${e.stack}`);
        failed = true;
        loop.quit();
    }
    return GLib.SOURCE_REMOVE;
});
function capture(i) {
    if (i >= pages.length) {
        loop.quit();
        return;
    }
    window.set_visible_page(pages[i]);
    after(1200, () => {
        const snapshot = new Gtk.Snapshot();
        snapshot.scale(2, 2);
        new Gtk.WidgetPaintable({widget: window}).snapshot(snapshot, window.get_width(), window.get_height());
        window.get_native().get_renderer().render_texture(snapshot.to_node(), null)
            .save_to_png(`${outDir}/prefs-${i + 1}.png`);
        print(`PASS página "${pages[i].title}"`);
        capture(i + 1);
    });
}
after(1500, () => resize(0));
loop.run();
System.exit(failed ? 1 : 0);
