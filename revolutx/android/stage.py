"""Match a signed Android release to the web studio before staging it."""
import argparse
import hashlib
import io
import json
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

root = Path(__file__).resolve().parent.parent
ns = "{http://schemas.android.com/apk/res/android}"
bridge = b'    <script src="./bridge.js"></script>\n'


def shared_files(base):
    paths = {base / name for name in ("index.html", "icon.svg", "manifest.webmanifest")}
    paths.update(base.glob("icon-*.png"))
    paths.update(base.glob("*.css"))
    for folder in ("art", "fonts", "vendor", "js"):
        paths.update(path for path in (base / folder).rglob("*") if path.is_file())
    legacy = {"art/mark.bin", "art/nucleus.webp", "art/nucleus-motion.webp"}
    return {name: path for path in paths
            if (name := path.relative_to(base).as_posix()) not in legacy
            and not (name.startswith("art/companions/") and "-" in path.name and not name.endswith("-rig.webp"))}


def verify_assets(base, data):
    files = shared_files(base)
    files["bridge.js"] = base / "android" / "bridge.js"
    prefix = "assets/studio/"
    with ZipFile(io.BytesIO(data)) as bundle:
        names = [item.filename for item in bundle.infolist() if not item.is_dir()]
        if len(names) != len(set(names)):
            raise ValueError("O APK contém arquivos duplicados.")
        diff = {name for name in names if name.startswith("assets/")} ^ {
            prefix + name for name in files
        }
        if diff:
            raise ValueError("Lista de recursos divergente: " + ", ".join(sorted(diff)))
        for name, path in files.items():
            expected = path.read_bytes()
            actual = bundle.read(prefix + name)
            if name == "index.html":
                # Only the native launch flag and the bridge differ from the site.
                marker = b'    <script type="module" id="rx-entry"'
                if expected.count(marker) != 1 or bridge in expected:
                    raise ValueError("Não foi possível localizar o início do aplicativo.")
                opening = b'<html lang="pt-BR">'
                if expected.count(opening) != 1:
                    raise ValueError("O marcador da abertura mudou.")
                expected = expected.replace(opening, b'<html lang="pt-BR" data-native-intro>')
                expected = expected.replace(marker, bridge + marker)
            if actual != expected:
                raise ValueError(f"O APK e o site divergem em {name}. Recompile o APK.")
    return len(files) - 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path, nargs="?")
    parser.add_argument("--check", action="store_true", help="Verificar sem gravar arquivos")
    args = parser.parse_args()
    if not args.apk and not args.check:
        parser.error("Indique o APK assinado ou use --check.")
    manifest = ET.parse(root / "android" / "AndroidManifest.xml").getroot()
    version = manifest.attrib[ns + "versionName"]
    code = int(manifest.attrib[ns + "versionCode"])
    target = root / "downloads" / f"Revolutx-{version}.apk"
    descriptor = root / "android-release.json"
    data = (args.apk or target).read_bytes()
    count = verify_assets(root, data)
    page = (root / "index.html").read_text(encoding="utf-8")
    distribution = (root / "js" / "distribution.js").read_text(encoding="utf-8")
    worker = (root / "sw.js").read_text(encoding="utf-8")
    if (f'name="rx-release" content="{version}"' not in page or
            f'buildCode = {code};' not in distribution or
            f'const release = "{version}";' not in worker):
        raise ValueError("A versão do site não corresponde ao AndroidManifest.")
    release = dict(applicationId=manifest.attrib["package"], versionCode=code,
                   versionName=version, minSdk=int(manifest.find("uses-sdk").attrib[ns + "minSdkVersion"]),
                   bytes=len(data), sha256=hashlib.sha256(data).hexdigest())
    if args.check:
        if (json.loads(descriptor.read_text(encoding="utf-8")) != release or
                (args.apk and target.read_bytes() != data)):
            raise ValueError("O APK não corresponde ao download ou ao descritor.")
    else:
        target.parent.mkdir(exist_ok=True)
        for path, content in [(target, data), (descriptor, (json.dumps(release, indent=2) + "\n").encode())]:
            temp = path.with_suffix(".tmp")
            temp.write_bytes(content)
            temp.replace(path)
    print(f"Revolutx {version} · {count} recursos compartilhados conferidos · {len(data)} bytes")


if __name__ == "__main__":
    main()
