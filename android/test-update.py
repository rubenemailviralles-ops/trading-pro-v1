"""Updates the app on a running emulator the way a user would, and checks its data survives.

Builds an old and a new version, serves the new one like a GitHub release, then taps
Update in the old one. Run from the android folder after "npm run build".
"""
import http.server
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import xml.etree.ElementTree as ET
from pathlib import Path

PACKAGE = 'com.tradingpro.v1.debug'
ACTIVITY = f'{PACKAGE}/com.tradingpro.v1.MainActivity'
OLD, NEW = 1, 2
TAG = f'android-v1.0.{NEW}'
APK = Path('app/build/outputs/apk/debug/app-debug.apk')


def adb(*args):
    return subprocess.run(['adb', *args], check=True, capture_output=True, text=True).stdout


def build(version, target, url):
    subprocess.run(['./gradlew', '-q', 'assembleDebug', f'-PreleasesUrl={url}'], check=True,
                   env={**os.environ, 'APP_VERSION_CODE': str(version)})
    shutil.copy(APK, target)


def screen():
    adb('shell', 'uiautomator', 'dump', '/sdcard/window.xml')
    return ET.fromstring(adb('exec-out', 'cat', '/sdcard/window.xml'))


def read_screen(timeout=90):
    """Everything on the screen. Reading it can fail while it is moving or the emulator is busy, so that is retried."""
    deadline = time.time() + timeout
    while True:
        try:
            return list(screen().iter('node'))
        except (subprocess.CalledProcessError, ET.ParseError) as error:
            if time.time() > deadline:
                raise SystemExit(f'The screen could not be read: {error}')
            time.sleep(1)


def tap(*labels, timeout=90):
    """Taps the first button with one of these labels, once it appears."""
    seen = []
    deadline = time.time() + timeout
    while time.time() < deadline:
        nodes = read_screen()
        seen = [n.get('text') for n in nodes if n.get('text')]
        for node in nodes:
            if node.get('text', '').lower() in labels and node.get('clickable') == 'true':
                left, top, right, bottom = map(int, re.findall(r'\d+', node.get('bounds')))
                adb('shell', 'input', 'tap', str((left + right) // 2), str((top + bottom) // 2))
                return
        time.sleep(1)
    raise SystemExit(f'No button {labels} appeared. On screen: {seen[:40]}')


def installed(field):
    return re.search(rf'{field}=(.+?)(?:\s\w+=|\n)', adb('shell', 'dumpsys', 'package', PACKAGE)).group(1)


def main():
    folder = Path(tempfile.mkdtemp())

    class Releases(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == '/releases/latest':
                self.send_response(302)
                self.send_header('Location', f'http://10.0.2.2:{server.server_port}/releases/tag/{TAG}')
                self.end_headers()
            elif self.path == f'/releases/download/{TAG}/trading-pro.apk':
                data = (folder / 'new.apk').read_bytes()
                self.send_response(200)
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            else:
                self.send_error(404)

    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Releases)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://10.0.2.2:{server.server_port}/releases'

    build(NEW, folder / 'new.apk', url)
    build(OLD, folder / 'old.apk', url)
    subprocess.run(['adb', 'uninstall', PACKAGE], capture_output=True)
    adb('install', str(folder / 'old.apk'))
    adb('shell', 'run-as', PACKAGE, 'mkdir', '-p', 'files')
    adb('shell', 'run-as', PACKAGE, 'touch', 'files/kept-by-update')
    first_install = installed('firstInstallTime')
    assert installed('versionCode') == str(OLD)

    # The phone owner allows this once, on a screen that Android opens by itself.
    adb('shell', 'appops', 'set', PACKAGE, 'REQUEST_INSTALL_PACKAGES', 'allow')
    adb('shell', 'am', 'start', '-W', '-n', ACTIVITY)
    tap('update')  # the app's own question
    tap('update', 'install')  # Android's install screen

    deadline = time.time() + 90
    while installed('versionCode') != str(NEW):
        if time.time() > deadline:
            raise SystemExit('The new version was never installed')
        time.sleep(1)
    assert installed('firstInstallTime') == first_install, 'The app was reinstalled, not updated'
    adb('shell', 'run-as', PACKAGE, 'ls', 'files/kept-by-update')

    adb('shell', 'am', 'start', '-W', '-n', ACTIVITY)
    time.sleep(10)
    texts = [n.get('text') for n in read_screen()]
    assert 'Update available' not in texts, 'The newest version still offers an update'
    assert adb('shell', 'pidof', PACKAGE).strip(), 'The updated app is not running'
    print(f'Updated from {OLD} to {NEW} and kept the data.')


if __name__ == '__main__':
    main()
