"""Two small original landscape studies for the public static preview. No external inputs."""
import base64
import io
import json
import math
import os
import random
import subprocess
from PIL import Image, ImageDraw, ImageColor

os.umask(0o077)


def mix(a, b, t):
    return tuple(round(x*(1-t)+y*t) for x,y in zip(ImageColor.getrgb(a), ImageColor.getrgb(b)))


def sketch(vertical):
    w,h = (360,640) if vertical else (768,432)
    horizon = int(h*.65)
    palette = (['#183a56','#e4b5aa','#948ea1','#6e7086','#38495e','#1c2c42','#ffedcc'] if vertical else
               ['#72bac2','#ffe1ad','#b9b699','#7f9b8b','#386c6b','#153f44','#fff7ca'])
    sky,light,far,mid,dark,ink,sun = palette
    bg = Image.new('RGB',(w,h))
    canvas = ImageDraw.Draw(bg)
    for y in range(h):
        color = mix(sky,light,(y/horizon)**.83) if y<horizon else mix(mid,dark,(y-horizon)/(h-horizon))
        canvas.line((0,y,w,y),fill=color)
    rng=random.Random(352+vertical)
    if vertical:
        for _ in range(50):
            canvas.point((rng.randrange(w),rng.randrange(h//4)),fill=sun)
    sx = int(w*(.41 if vertical else .65))
    sy = int(h*(.32 if vertical else .31))
    radius=int(min(w,h)*.081)
    canvas.ellipse((sx-radius,sy-radius,sx+radius,sy+radius),fill=sun)
    for layer,color in enumerate((far,mid,dark,ink)):
        points=[]
        for x in range(-1,w+3,2):
            k=x/w
            edge=(.55+.43*math.cos((k*.97+layer*.13)*math.tau))
            rise=(.25-.052*layer)*(.53+edge)+.025*math.sin(k*16+layer*5)+.013*math.cos(k*27+layer)
            rise+=.004*math.sin(x/5)+.003*math.cos(x/9)+rng.uniform(-.005,.005)
            if layer==3:
                rise=.20*(abs(k-.48)*2)**3-.025+rng.uniform(0,.02)
            points.append((x,min(horizon,round(horizon-h*rise))))
        canvas.polygon(points+[(w,horizon),(0,horizon)],fill=color)
    reflected=bg.crop((0,2*horizon-h,w,horizon)).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    bg.paste(Image.blend(bg.crop((0,horizon,w,h)),reflected,.38),(0,horizon))
    ripples=[(rng.randrange(w),rng.randrange(horizon+1,h),rng.randrange(5,42),rng.random()*6) for _ in range(84)]
    def frame(n):
        t=n/96
        image=bg.copy()
        draw=ImageDraw.Draw(image,'RGBA')
        for x,y,length,offset in ripples:
            dx=12*math.sin(offset+t*6)
            draw.line((x+dx,y,x+dx+length,y),fill=light+'45')
        for row in range(22):
            y=horizon+3+row*4
            x=sx+int(math.sin(row*7+t*9)*12)
            line=4+int(14*(1+math.cos(row*16+t*6)))
            draw.line((x-line,y,x+line,y),fill=sun+'85',width=2)
        for i in range(5):
            x=int(w*(.19+.30*t)+i*12)
            y=int(h*(.235-.05*t)+9*math.sin(i))
            s=round(math.sin(t*22+i*.9)*3)
            draw.line([(x-5,y-s),(x,y+1),(x+5,y-s)],fill=ink,width=1)
        x=int(w*(.17+.26*t))
        y=int(h*.79+math.sin(t*14)*1.5)
        draw.polygon([(x-25,y),(x+29,y),(x+16,y+6),(x-18,y+6)],fill=ink)
        draw.line((x,y-49,x,y),fill=ink,width=2)
        draw.polygon([(x+2,y-46),(x+2,y-4),(x+22,y-5)],fill=sun)
        draw.polygon([(x-2,y-39),(x-2,y-4),(x-16,y-4)],fill=light)
        draw.line((x-64,y+7,x-12,y+7),fill=sun+'74')
        return image
    args=['/usr/bin/ffmpeg','-v','error','-nostdin','-filter_threads','1','-threads','1','-f','rawvideo',
          '-pix_fmt','rgb24','-s',f'{w}x{h}','-r','16','-i','pipe:0']
    if not vertical:
        tune='aevalsrc=0.048*sin(2*PI*(220+55*floor(t/2))*t)*pow(sin(PI*t/2)\\,2):s=24000:d=6'
        args+=['-f','lavfi','-i',tune,'-c:a','aac','-b:a','32k','-threads:a','1']
    args+=['-c:v','libx264','-pix_fmt','yuv420p','-preset','medium','-crf','24','-threads:v','1','-g','32',
           '-moov_size','8192','-map_metadata','-1','-fflags','+bitexact','-f','mp4']
    # Anonymous seekable output with room for the six-second index.
    with os.fdopen(os.open('.runs',os.O_TMPFILE|os.O_RDWR,0o600),'w+b') as dest:
        with subprocess.Popen([*args,'fd:'],stdin=subprocess.PIPE,stdout=dest) as proc:
            for n in range(96):
                proc.stdin.write(frame(n).tobytes())
            proc.stdin.close()
            if proc.wait(timeout=40):
                raise RuntimeError('sample encoding failed')
        dest.seek(0)
        data=dest.read(160001)
        assert len(data)<=160000 and data[4:8]==b'ftyp'
    cover=io.BytesIO()
    frame(0).save(cover,'WEBP',quality=88)
    encode=lambda b:base64.b64encode(b).decode('ascii')
    return dict(width=w,height=h,seconds=6,video=encode(data),poster=encode(cover.getvalue()))


print(json.dumps([sketch(False),sketch(True)]))
