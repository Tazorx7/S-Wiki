#!/usr/bin/env python3
"""Take a Wayland screenshot through xdg-desktop-portal.

Usage: python3 capture-portal.py OUTPUT [interactive]

No third-party Python packages: uses the system Gio/GLib bindings (python3-gi)
already present on GNOME desktops. Prints nothing on success; exits 1 on
failure so the Node caller can try the next capture method.
"""

import glob
import os
import shutil
import sys
import time

import gi

gi.require_version('Gio', '2.0')
gi.require_version('GLib', '2.0')
from gi.repository import Gio, GLib  # noqa: E402

SHOTS = os.path.expanduser('~/Pictures/Screenshots')


def screenshot_since(started):
    """GNOME's screenshot UI saves the portal result here before registering it."""
    if not os.path.isdir(SHOTS):
        return None
    candidates = [
        p for p in glob.glob(os.path.join(SHOTS, 'Screenshot*.png'))
        if os.path.getmtime(p) >= started - 1
    ]
    return max(candidates, key=os.path.getmtime) if candidates else None


def main():
    if len(sys.argv) < 2:
        print('usage: capture-portal.py OUTPUT [interactive]', file=sys.stderr)
        return 1
    output = sys.argv[1]
    interactive = len(sys.argv) > 2 and sys.argv[2] == 'interactive'
    started = time.time()

    bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
    proxy = Gio.DBusProxy.new_sync(
        bus, Gio.DBusProxyFlags.NONE, None,
        'org.freedesktop.portal.Desktop',
        '/org/freedesktop/portal/desktop',
        'org.freedesktop.portal.Screenshot', None,
    )
    token = 'swiki'
    sender = bus.get_unique_name()[1:].replace('.', '_')
    request_path = '/org/freedesktop/portal/desktop/request/%s/%s' % (sender, token)
    state = {}
    loop = GLib.MainLoop()

    def on_response(conn, sender_name, object_path, iface, signal, params, user_data=None):
        if object_path != request_path:
            return
        response, results = params.unpack()
        state['response'] = response
        if response == 0 and 'uri' in results:
            state['uri'] = results['uri']
        loop.quit()

    bus.signal_subscribe(
        None, 'org.freedesktop.portal.Request', 'Response', request_path,
        None, Gio.DBusSignalFlags.NONE, on_response, None,
    )
    proxy.call_sync(
        'Screenshot', GLib.Variant('(sa{sv})', ('', {
            'handle_token': GLib.Variant('s', token),
            'interactive': GLib.Variant('b', interactive),
            'label': GLib.Variant('s', 'S-Wiki'),
        })), Gio.DBusCallFlags.NONE, 5000, None,
    )
    # Don't wait forever: GNOME sometimes fails to register the document URI
    # even though it has already written the screenshot to disk.
    GLib.timeout_add(10000 if interactive else 5000, loop.quit)
    loop.run()

    uri = state.get('uri')
    if uri:
        source = Gio.File.new_for_uri(uri)
        ok, contents, _ = source.load_contents(None)
        if ok:
            with open(output, 'wb') as handle:
                handle.write(contents)
            source.delete(None)
            return 0

    saved = screenshot_since(started)
    if saved:
        shutil.copyfile(saved, output)
        os.unlink(saved)
        return 0
    print('portal screenshot failed (response=%s)' % state.get('response'), file=sys.stderr)
    return 1


if __name__ == '__main__':
    sys.exit(main())
