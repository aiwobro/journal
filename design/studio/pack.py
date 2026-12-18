"""Build one self-contained, offline V7.4.1 design preview from repository samples."""
import base64
import io
import json
import sys
from pathlib import Path
from PIL import Image, ImageOps, ImageEnhance

HERE = Path(__file__).resolve().parent
SAMPLES = HERE.parents[1] / 'samples'


def photo(name, width):
    source = Image.open(SAMPLES / (('lake' if name == 'ridge' else name) + '.jpg')).convert('RGB')
    source.thumbnail((width, width))
    if name == 'ridge':
        # Quiet duotone mountain panorama under the workspace heading.
        source = ImageOps.colorize(ImageOps.autocontrast(source.convert('L')), '#406357', '#fcf5d9', '#a1b5a3')
    else:
        source = ImageEnhance.Color(source).enhance(.84)
    buf = io.BytesIO()
    source.save(buf, format='JPEG', quality=85, optimize=True)
    return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()


images = {name: photo(name, width) for name, width in dict(
    lake=1500, ridge=1300, road=1180, italy=960, coast=960, forest=920, kyoto=780, boat=720, sun=900, tent=720).items()}
html = (HERE / 'page.html').read_text()
html = html.replace('/*STYLE*/', (HERE / 'studio.css').read_text())
html = html.replace('/*SCRIPT*/', (HERE / 'studio.js').read_text()).replace('/*IMAGES*/', json.dumps(images)[1:-1])
credits = json.loads((SAMPLES / 'credits.json').read_text())
html = html.replace('<!--CREDITS-->', '<!-- Unsplash sample IDs: ' + ', '.join(credits[key] for key in images if key != 'ridge') + ' -->')
output = Path(sys.argv[1]) / '山外手记-创作工作室.html'
output.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
with output.open('x') as stream:
    stream.write(html)
print(output.name, output.stat().st_size)
