// Wavebar Music
// Copyright (c) 2026 Vinícius de Souza Bispo
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
// see LICENSE file
//
// Monta cada cena da Wavebar Music num GNOME Shell de teste e tira a captura
// já recortada. Usada só por scripts/screenshots.sh. A letra é de exemplo.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const UUID = 'wavebar-music@vinicius';
const OUT = GLib.getenv('WAVEBAR_SHOTS_OUT');
const LYRICS = [
    [0, 'The city hums a softer tune'],
    [24, 'Paper lights beneath the moon'],
    [52, 'We follow waves along the shore'],
    [76, 'And hear the quiet ask for more'],
    [100, 'Stay a while, the night is slow'],
    [124, 'Let the evening overflow'],
    [150, 'Every colour finds its sound'],
    [176, 'Turning gently, round and round'],
];

const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log('WAVESHOT', ...a);

// Monitor virtual em escala 2: capturas nítidas (a pílula tem só 22 px).
async function setScale2() {
    const call = (method, params) => new Promise((resolve, reject) => {
        Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig',
            'org.gnome.Mutter.DisplayConfig', method, params, null, 0, 5000, null, (c, res) => {
                try {
                    resolve(c.call_finish(res));
                } catch (e) {
                    reject(e);
                }
            });
    });
    const [serial, monitors] = (await call('GetCurrentState', null)).recursiveUnpack();
    const connector = monitors[0][0][0];
    const mode = monitors[0][1].find(m => m[6]['is-current'])[0];
    await call('ApplyMonitorsConfig', new GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})',
        [serial, 1, [[0, 0, 2, 0, true, [[connector, mode, {}]]]], {}]));
    await sleep(2000);
}

async function shot(name, x, y, w, h) {
    x = Math.round(Math.max(0, Math.min(global.stage.width - w, x)));
    const stream = Gio.File.new_for_path(`${OUT}/${name}.png`)
        .replace(null, false, Gio.FileCreateFlags.NONE, null);
    await new Promise((resolve, reject) => {
        new Shell.Screenshot().screenshot_area(x, Math.round(y), w, h, stream, (o, res) => {
            try {
                o.screenshot_area_finish(res);
                resolve();
            } catch (e) {
                reject(e);
            }
        });
    });
    stream.close(null);
    log('captura', name);
}

function rectOf(actor) {
    const [x, y] = actor.get_transformed_position();
    const [w, h] = actor.get_transformed_size();
    return {x, y, w, h, cx: x + w / 2};
}

async function scenes() {
    await sleep(2500);
    Main.overview.hide();
    await setScale2();
    const ext = Main.extensionManager.lookup(UUID).stateObj;
    const settings = ext._settings;
    ext._services.lyrics.fetch = () => Promise.resolve({
        kind: 'synced',
        lines: LYRICS.map(([s, text]) => ({time: s * 1e6, text})),
    });
    settings.set_string('panel-mode', 'expanded');
    for (let i = 0; i < 40 && !ext._manager.current; i++)
        await sleep(250);
    ext._manager.current.setPosition(106e6);
    await sleep(2500);

    const ind = () => Main.panel.statusArea[UUID];
    let r = rectOf(ind()._pill);
    await shot('panel', r.cx - 320, 0, 640, 165);

    for (const theme of ['dark', 'light']) {
        settings.set_string('theme', theme);
        ind().menu.open(false);
        await sleep(3000);
        r = rectOf(ind().menu.box);
        await shot(`card-${theme}`, r.cx - 300, 0, 600, Math.round(r.y + r.h + 30));
        ind().menu.close(false);
        await sleep(600);
    }
}

export default class WavebarShots extends Extension {
    enable() {
        if (!OUT)
            return;
        scenes().catch(e => log('FAIL', e.message, e.stack)).finally(() => {
            GLib.file_set_contents(`${OUT}/done`, '');
        });
    }

    disable() {}
}
