"""
Download the recordings the other scripts build from into .sources (about 2 GB; git ignores it).
All of them are public domain (CC0); authors are in SOURCES.md. Needs git, unzip, 7z.
"""
import os, re, subprocess, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.environ.get('VOIDFRONT_SOURCES', os.path.join(HERE, '.sources'))
PAGES = """100-cc0-sfx 25-cc0-bang-firework-sfx battle-at-sea chunky-explosion defect-motor-loop electricity-game-sound-pack
electronic-device-loop engine-sounds2 enginemechanic-working-sound generator-loop helicopter-sounds machine-shutting-down
mechanical-sounds metal-impact-sounds muffled-distant-explosion overloading-sound rocket-engine steamboat-engine-sound
underwater-or-space-engine-rumble""".split()
ORCHESTRAS = {
    'VSCO-2-CE': ['Strings', 'Brass', 'Woodwinds', 'Percussion', 'VSCO 1 Percussion'],
    'VCSL': ['Aerophones', 'Chordophones', 'Idiophones', 'Membranophones'],
}
VOICE = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/'


def get(url, path):
    if os.path.exists(path):
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with urllib.request.urlopen(url) as r, open(path + '.part', 'wb') as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)
    os.rename(path + '.part', path)


def page(slug):
    """Every sound attached to an OpenGameArt page."""
    folder = os.path.join(OUT, 'oga', slug)
    text = urllib.request.urlopen(f'https://opengameart.org/content/{slug}').read().decode(errors='ignore')
    for path in sorted(set(re.findall(r'sites/default/files/([^"\'?/]+\.(?:wav|ogg|mp3|flac|zip|7z))', text))):
        file = os.path.join(folder, urllib.parse.unquote(path))
        get(f'https://opengameart.org/sites/default/files/{path}', file)
        if file.endswith('.zip'):
            subprocess.run(['unzip', '-qq', '-o', '-j', file, '-d', folder], check=True)
        elif file.endswith('.7z'):
            subprocess.run(['7z', 'e', '-y', '-bso0', '-bsp0', file, '-o' + folder], check=True)
    print(slug, len(os.listdir(folder)))


def orchestra(name):
    folder = os.path.join(OUT, name)
    if not os.path.exists(folder):
        subprocess.run(['git', 'clone', '-q', '--depth', '1', '--filter=blob:none', '--sparse', f'https://github.com/sgossner/{name}.git', folder], check=True)
    subprocess.run(['git', '-C', folder, 'sparse-checkout', 'set', *ORCHESTRAS[name]], check=True)
    print(name)


if __name__ == '__main__':
    with ThreadPoolExecutor(6) as pool:
        jobs = [pool.submit(page, p) for p in PAGES] + [pool.submit(orchestra, o) for o in ORCHESTRAS]
        jobs += [pool.submit(get, VOICE + 'kokoro-v1.0.onnx', os.path.join(OUT, 'kokoro', 'kokoro.onnx')), pool.submit(get, VOICE + 'voices-v1.0.bin', os.path.join(OUT, 'kokoro', 'voices.bin'))]
        for job in jobs:
            job.result()
