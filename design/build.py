# Builds index.html from src.html by putting the fonts and logo inside it, so one file opens anywhere.
import base64, pathlib
d = pathlib.Path(__file__).parent
b64 = lambda p: base64.b64encode((d / p).read_bytes()).decode()
html = (d / "src.html").read_text(encoding="utf-8")
for key, value in {
    "{{SORA}}": b64("fonts/sora-latin-wght-normal.woff2"),
    "{{MANROPE}}": b64("fonts/manrope-latin-wght-normal.woff2"),
    "{{LOGODOC}}": "data:image/webp;base64," + b64("assets/logo-doc.webp"),
    "{{MARKDOC}}": "data:image/webp;base64," + b64("assets/mark-doc.webp"),
}.items():
    html = html.replace(key, value)
(d / "index.html").write_text(html, encoding="utf-8")
print("index.html", len(html) // 1024, "KB")
