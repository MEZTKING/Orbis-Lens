"""Bundle browser tools and their shared scripts once, with no external build dependencies."""
from pathlib import Path
import base64, json, re, sys
root = Path(__file__).resolve().parents[1]
def read(path):
    return (root / path).read_text(encoding="utf-8")
def uri(path, mime):
    return "data:" + mime + ";base64," + base64.b64encode((root/path).read_bytes()).decode()
pages = {key: read(key+".html") for key in ("guild","rta","gear","pve","summon","cards")}
scripts = {src: read(src) for page in pages.values() for src in re.findall(r'<script src="(js/[^"]+)"',page)}
css = read("css/styles.css").replace('fonts/cinzel-latin-wght-normal.woff2',uri('css/fonts/cinzel-latin-wght-normal.woff2','font/woff2'))
data = dict(pages=pages, scripts=scripts, css=css+read("mobile/modules.css"), license=read("css/fonts/Cinzel-OFL.txt"))
html = read("mobile/shell.html").replace("ICON_URI",uri("icon.svg","image/svg+xml"))
for src in ("js/roster.js","js/sources/official-heroes.js","js/sources/fribbels-data.js","js/sources/all-heroes.js"):
    html = html.replace("/* roster */",scripts[src]+"\n/* roster */")
out = Path(sys.argv[1] if len(sys.argv)>1 else "OrbisLens-Mobile.html")
out.write_text(html.replace("/* bundle */",json.dumps(data,ensure_ascii=False).replace("<",r"\u003c")),encoding="utf-8")
