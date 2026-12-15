"""Build a portable offline demo (Python 3 + Pillow, curl for uncached font subsets)."""
import base64, concurrent.futures, hashlib, io, json, re, subprocess, urllib.parse
from pathlib import Path
from PIL import Image
D = Path(__file__).resolve().parent
ROOT = D.parent
S = ROOT/'samples'
F = D/'fonts'

def uri(mime,b):
    return 'data:'+mime+';base64,'+base64.b64encode(b).decode('ascii')

def photo(key, width):
    im=Image.open(S/(key+'.jpg')).convert('RGB')
    im.thumbnail((width,width),Image.Resampling.LANCZOS)
    out=io.BytesIO()
    im.save(out,'WEBP',quality=83)
    return uri('image/webp',out.getvalue())

def fetch(url):
    return subprocess.check_output(['curl','-fsSL','--max-time','24',url])

def subset(job):
    name,family,weight,chars=job
    url='https://fonts.googleapis.com/css2?family='+family+'&text='+urllib.parse.quote(chars)
    path=F/(name+'-'+hashlib.sha1(url.encode()).hexdigest()[:10]+'.font')
    if not path.exists():
        css=fetch(url).decode()
        data=fetch(re.search(r'url\(([^)]+)',css)[1])
        assert data[:4] in [b'\0\1\0\0',b'OTTO',b'wOF2',b'wOFF']
        path.write_bytes(data)
    data=path.read_bytes()
    ranges=','.join('U+%04x'%ord(c) for c in chars)
    return '@font-face{font-family:%s;font-weight:%s;src:url(%s);unicode-range:%s}'%(name,weight,uri('font/ttf',data),ranges)

def build(version='original'):
    v2 = version == 'v2'
    src = D/'v2' if v2 else D
    html=(src/'page.html').read_text()
    js=(src/'site.js').read_text().replace('/*COMMON*/\n',(D/'common.js').read_text())
    css=(src/'styles.css').read_text()
    ink='你好呀嗨，我是林舟。山外手记在路上写点日常生活旅行的碎片寄给以后的自己去远方看一场晨雾最近几页明信片从湖边到林间慢慢走把日子过成诗风吹过傍晚的海多洛米蒂随手记这里收藏我的旅途和灵感'
    if v2:
        ink+='山川湖海皆是生活。你好，我是林舟在多洛米蒂等一场晨雾靠岸的风沿着灯亮方向走京都记录过路也思考问题关于我山外手记最近更新光影相册留言板技术笔记旅途日常把傍晚装进口袋夏夜营地和老朋友们'
    chars=''.join(sorted(set(re.findall('[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]',html+css+js))))
    jobs=[]
    for name,family,weight in [('Song','Noto+Serif+SC:wght@600',600),('Ink','Ma+Shan+Zheng',400),('Hei','Noto+Sans+SC:wght@400',400),('Hei','Noto+Sans+SC:wght@700',700)]:
        letters=chars if name!='Ink' else ''.join(sorted(set(ink)))
        for i in range(0,len(letters),165): jobs.append((name,family,weight,letters[i:i+165]))
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        fonts='\n'.join(pool.map(subset,jobs))
    widths=dict(lake=1600,italy=1280,boat=1440,forest=780,kyoto=1440,depth=900,coast=1480,work=900,tent=800,sun=900)
    if v2:
        widths.update(boat=1600,kyoto=1600,sun=1600,road=1150)
    assets={k:photo(k,w) for k,w in widths.items()}
    ids=json.loads((S/'credits.json').read_text())
    credits='Photos: Unsplash\n'+'\n'.join(k+': https://images.unsplash.com/photo-'+ids[k] for k in assets)+'\n'+'\n'.join(p.read_text() for p in sorted(F.glob('*license.txt')))
    html=html.replace('/*FONT*/',fonts).replace('/*CSS*/',css).replace('/*ASSETS*/',json.dumps(assets)).replace('/*SCRIPT*/',js).replace('CREDITS',credits.replace('--','—'))
    target=ROOT/('v2.html' if v2 else 'index.html')
    target.write_text(html)
    print(target.name, len(html.encode()),'bytes;',len(chars),'CJK glyphs')

if __name__=='__main__':
    import sys
    build('v2' if '--v2' in sys.argv else 'original')
