#!/usr/bin/env python3
"""Install the latest HAPanel release from GitHub into Home Assistant's web folder.

Runs inside Home Assistant through shell_command (see README):

    python3 /config/scripts/hapanel_update.py check    # compare installed and latest release
    python3 /config/scripts/hapanel_update.py update   # download and install the latest release

It always prints exactly one JSON line and exits 0, so the panel can read the answer:
    {"ok": true, "installed": "1.0.1", "latest": "1.0.2", "available": true}
    {"ok": false, "error": "..."}

The GitHub token is read from hapanel_github_token in /config/secrets.yaml and is never printed.
Every path and address can be overridden with environment variables, which the tests use.
"""

import json
import os
import re
import shutil
import sys
import tarfile
import tempfile
import urllib.error
import urllib.parse
import urllib.request

REPO = os.environ.get('HAPANEL_REPO', 'TrueCapslock/hapanel')
API = os.environ.get('HAPANEL_API', 'https://api.github.com').rstrip('/')
HTDOCS = os.environ.get('HAPANEL_HTDOCS', '/share/htdocs')
SECRETS = os.environ.get('HAPANEL_SECRETS', '/config/secrets.yaml')
ASSET_NAME = 'hapanel-dist.tar.gz'
MAX_DOWNLOAD = 50 * 1024 * 1024
TIMEOUT = 40
BUILD_IN_NAME = re.compile(r'-(\d{10,})-')


class UpdateError(Exception):
    pass


def read_token():
    token = os.environ.get('HAPANEL_GITHUB_TOKEN')
    if token:
        return token.strip()
    try:
        with open(SECRETS, encoding='utf-8') as file:
            for line in file:
                match = re.match(r'''^hapanel_github_token:\s*(["']?)([^"'\s#]+)\1''', line)
                if match:
                    return match.group(2)
    except OSError:
        pass
    raise UpdateError('hapanel_github_token is missing from secrets.yaml')


class DropAuthOnOtherHost(urllib.request.HTTPRedirectHandler):
    """GitHub sends asset downloads on to a storage host that rejects our token header."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new is not None and urllib.parse.urlsplit(newurl).netloc != urllib.parse.urlsplit(req.full_url).netloc:
            new.remove_header('Authorization')
        return new


OPENER = urllib.request.build_opener(DropAuthOnOtherHost)


def github(url, token, accept='application/vnd.github+json'):
    request = urllib.request.Request(url, headers={
        'Accept': accept,
        'Authorization': 'Bearer ' + token,
        'User-Agent': 'hapanel-updater',
        'X-GitHub-Api-Version': '2022-11-28',
    })
    try:
        return OPENER.open(request, timeout=TIMEOUT)
    except urllib.error.HTTPError as error:
        if error.code == 401:
            raise UpdateError('GitHub rejected the token (401)') from None
        if error.code == 404:
            raise UpdateError('No release found, or the token cannot read the repository (404)') from None
        raise UpdateError(f'GitHub answered {error.code}') from None
    except urllib.error.URLError as error:
        raise UpdateError(f'Could not reach GitHub: {error.reason}') from None


def latest_release(token):
    with github(f'{API}/repos/{REPO}/releases/latest', token) as response:
        release = json.load(response)
    version = str(release.get('tag_name', '')).lstrip('v')
    asset = next((item for item in release.get('assets', []) if item.get('name') == ASSET_NAME), None)
    if not version or asset is None:
        raise UpdateError(f'The latest release has no {ASSET_NAME}')
    return version, asset


def installed_info():
    try:
        with open(os.path.join(HTDOCS, 'version.json'), encoding='utf-8') as file:
            info = json.load(file)
        return str(info.get('version') or ''), str(info.get('build') or '')
    except (OSError, ValueError):
        return '', ''


def download(asset, token, target):
    with github(asset['url'], token, accept='application/octet-stream') as response, open(target, 'wb') as file:
        size = 0
        while chunk := response.read(1 << 16):
            size += len(chunk)
            if size > MAX_DOWNLOAD:
                raise UpdateError('The release file is unexpectedly large')
            file.write(chunk)


def unpack(archive, folder):
    try:
        with tarfile.open(archive, 'r:gz') as tar:
            tar.extractall(folder, filter='data')
    except (tarfile.TarError, OSError) as error:
        raise UpdateError(f'The release file could not be unpacked: {error}') from None
    for required in ('index.html', 'version.json'):
        if not os.path.isfile(os.path.join(folder, required)):
            raise UpdateError(f'The release file has no {required}')
    with open(os.path.join(folder, 'version.json'), encoding='utf-8') as file:
        info = json.load(file)
    return str(info.get('version') or ''), str(info.get('build') or '')


def install(folder):
    """Copy everything except index.html first, so the new index.html never points at missing files."""
    for root, _dirs, files in os.walk(folder):
        relative = os.path.relpath(root, folder)
        destination = os.path.normpath(os.path.join(HTDOCS, relative))
        os.makedirs(destination, exist_ok=True)
        for name in files:
            if relative == '.' and name == 'index.html':
                continue
            shutil.copy2(os.path.join(root, name), os.path.join(destination, name))
    staged = os.path.join(HTDOCS, '.index.html.new')
    shutil.copy2(os.path.join(folder, 'index.html'), staged)
    os.replace(staged, os.path.join(HTDOCS, 'index.html'))


def remove_old_assets(keep):
    """Remove files from builds other than the new and the previous one."""
    assets = os.path.join(HTDOCS, 'assets')
    if not os.path.isdir(assets):
        return
    for name in os.listdir(assets):
        match = BUILD_IN_NAME.search(name)
        if match and match.group(1) not in keep:
            try:
                os.remove(os.path.join(assets, name))
            except OSError:
                pass


def check():
    token = read_token()
    latest, _asset = latest_release(token)
    installed, build = installed_info()
    return {'installed': installed, 'build': build, 'latest': latest, 'available': latest != installed}


def update():
    token = read_token()
    if not os.path.isdir(HTDOCS):
        raise UpdateError(f'{HTDOCS} does not exist')
    latest, asset = latest_release(token)
    _old_version, old_build = installed_info()
    work = tempfile.mkdtemp(prefix='.hapanel-update-', dir=HTDOCS)
    try:
        archive = os.path.join(work, ASSET_NAME)
        folder = os.path.join(work, 'dist')
        download(asset, token, archive)
        version, build = unpack(archive, folder)
        if version != latest:
            raise UpdateError(f'The release file holds version {version or "?"}, expected {latest}')
        install(folder)
    finally:
        shutil.rmtree(work, ignore_errors=True)
    remove_old_assets({build, old_build} - {''})
    return {'installed': version, 'build': build, 'latest': latest, 'available': False}


def main(argv):
    actions = {'check': check, 'update': update}
    action = actions.get(argv[1] if len(argv) > 1 else '')
    try:
        if action is None:
            raise UpdateError('Usage: hapanel_update.py check|update')
        answer = {'ok': True, **action()}
    except UpdateError as error:
        answer = {'ok': False, 'error': str(error)}
    except Exception as error:  # noqa: BLE001 - the panel must always get an answer
        answer = {'ok': False, 'error': f'{type(error).__name__}: {error}'}
    print(json.dumps(answer))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
