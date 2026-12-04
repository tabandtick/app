#!/usr/bin/env python3
"""How Tab & Tick is doing in App Store Connect, without signing in to the website.

    python3 tools/app-store-status.py

It shows each App Store version and its review, and the latest builds with their
processing and TestFlight review. It only reads.

It uses an App Store Connect API key (a Team key with the Developer role), kept on
this Mac, not in the repo:

    ~/.appstoreconnect/private_keys/AuthKey_<key ID>.p8   the key Apple lets you download once
    ~/.appstoreconnect/tabandtick.json                   {"key_id": "…", "issuer_id": "…"}

The key never leaves this Mac: it signs a token here (with openssl), and only the
token, which lasts 20 minutes, goes to Apple.
"""
import base64, json, os, subprocess, sys, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timezone
from pathlib import Path

APP_ID = '6841678687'  # Tab & Tick, com.tabandtick.app
API = 'https://api.appstoreconnect.apple.com'
HOME = Path(os.environ.get('ASC_DIR', Path.home() / '.appstoreconnect'))


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=')


def der_to_raw(der):
    # openssl signs in DER, SEQUENCE { INTEGER r, INTEGER s }; JWT's ES256 wants r and s,
    # 32 bytes each.
    def integer(at):
        assert der[at] == 2
        size = der[at + 1]
        value = der[at + 2:at + 2 + size].lstrip(b'\0')
        return value.rjust(32, b'\0'), at + 2 + size
    assert der[0] == 0x30
    at = 3 if der[1] & 0x80 else 2
    r, at = integer(at)
    s, _ = integer(at)
    return r + s


def token():
    config = HOME / 'tabandtick.json'
    if not config.exists():
        sys.exit(f'No {config}. Make it with your key ID and issuer ID: see this script\'s top.')
    ids = json.loads(config.read_text())
    key = HOME / 'private_keys' / f'AuthKey_{ids["key_id"]}.p8'
    if not key.exists():
        sys.exit(f'No {key}. Move the key you downloaded from App Store Connect there.')
    now = int(time.time())
    head = b64(json.dumps({'alg': 'ES256', 'kid': ids['key_id'], 'typ': 'JWT'}).encode())
    body = b64(json.dumps({'iss': ids['issuer_id'], 'iat': now, 'exp': now + 1200,
                           'aud': 'appstoreconnect-v1'}).encode())
    signing = head + b'.' + body
    der = subprocess.run(['openssl', 'dgst', '-sha256', '-sign', str(key)], input=signing,
                         capture_output=True, check=True).stdout
    return (signing + b'.' + b64(der_to_raw(der))).decode()


def get(path, auth, **query):
    url = API + path + ('?' + urllib.parse.urlencode(query) if query else '')
    request = urllib.request.Request(url, headers={'Authorization': 'Bearer ' + auth})
    try:
        with urllib.request.urlopen(request, timeout=30) as answer:
            return json.load(answer)
    except urllib.error.HTTPError as error:
        if error.code == 401:
            sys.exit('Apple refused the key (401): check the key ID and issuer ID.')
        if error.code == 403:
            return None  # this key's role can't read it
        raise


def day(stamp):
    # Apple gives Pacific time, such as 2026-12-03T18:22:01-08:00; this shows UTC
    if not stamp:
        return ''
    return datetime.fromisoformat(stamp).astimezone(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')


def main():
    auth = token()

    print('App Store versions')
    versions = get(f'/v1/apps/{APP_ID}/appStoreVersions', auth, limit=5,
                   **{'fields[appStoreVersions]': 'versionString,platform,appVersionState,appStoreState,createdDate'})
    for v in (versions or {}).get('data', []):
        a = v['attributes']
        print(f"  {a['versionString']:8} {a.get('appVersionState') or a.get('appStoreState')}")
    if versions is None:
        print("  (this key's role can't read versions)")

    print('Review submissions')
    reviews = get('/v1/reviewSubmissions', auth, limit=5, **{
        'filter[app]': APP_ID, 'fields[reviewSubmissions]': 'platform,state,submittedDate'})
    for r in (reviews or {}).get('data', []):
        a = r['attributes']
        print(f"  {a.get('platform', ''):8} {a['state']:20} submitted {day(a.get('submittedDate'))}")
    if reviews is None:
        print("  (this key's role can't read review submissions)")

    print('Builds (newest first)')
    builds = get('/v1/builds', auth, limit=5, sort='-uploadedDate', include='preReleaseVersion,buildBetaDetail', **{
        'filter[app]': APP_ID,
        'fields[builds]': 'version,uploadedDate,processingState,expired,preReleaseVersion,buildBetaDetail',
        'fields[preReleaseVersions]': 'version',
        'fields[buildBetaDetails]': 'internalBuildState,externalBuildState'})
    found = {(x['type'], x['id']): x['attributes'] for x in (builds or {}).get('included', [])}
    for b in (builds or {}).get('data', []):
        a, links = b['attributes'], b['relationships']
        version = found.get(('preReleaseVersions', (links['preReleaseVersion']['data'] or {}).get('id')), {})
        beta = found.get(('buildBetaDetails', (links['buildBetaDetail']['data'] or {}).get('id')), {})
        print(f"  {version.get('version', '?')} ({a['version']})  {a['processingState']:10}"
              f"  TestFlight: {beta.get('externalBuildState', '?')}  uploaded {day(a['uploadedDate'])}"
              + ('  expired' if a.get('expired') else ''))
    if builds is None:
        print("  (this key's role can't read builds)")


if __name__ == '__main__':
    main()
