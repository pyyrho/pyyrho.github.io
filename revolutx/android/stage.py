"""Prepare the verified release for the Pages download and APK updater."""
import hashlib
import json
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

android = Path(__file__).resolve().parent
root = android.parent
manifest = ET.parse(android / "AndroidManifest.xml").getroot()
ns = "{http://schemas.android.com/apk/res/android}"
version = manifest.attrib[ns + "versionName"]
code = int(manifest.attrib[ns + "versionCode"])
apk = Path(sys.argv[1])
with ZipFile(apk) as bundle:
    page = bundle.read("assets/studio/index.html").decode()
    distribution = bundle.read("assets/studio/js/distribution.js").decode()
if f'name="rx-release" content="{version}"' not in page or f'buildCode = {code};' not in distribution:
    raise ValueError("A versão da interface não corresponde ao AndroidManifest.")
data = apk.read_bytes()
target = root / "downloads" / f"Revolutx-{version}.apk"
target.parent.mkdir(exist_ok=True)
release = dict(applicationId=manifest.attrib["package"], versionCode=code,
               versionName=version, minSdk=int(manifest.find("uses-sdk").attrib[ns + "minSdkVersion"]),
               bytes=len(data), sha256=hashlib.sha256(data).hexdigest())
for path, content in [(target, data), (root / "android-release.json",
                                      (json.dumps(release, indent=2) + "\n").encode())]:
    temp = path.with_suffix(".tmp")
    temp.write_bytes(content)
    temp.replace(path)
