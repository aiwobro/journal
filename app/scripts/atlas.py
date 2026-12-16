"""Build local derivatives from vetted upstream ZIPs. No network or user files."""
import hashlib, json, pathlib, re, struct, sys, zipfile

source = pathlib.Path(sys.argv[1])
root = pathlib.Path(__file__).resolve().parents[1]
def archive(name, digest):
    path = source / (name + '.zip')
    assert hashlib.sha256(path.read_bytes()).hexdigest() == digest
    return zipfile.ZipFile(path)

# Natural Earth 1:110m physical land. No political boundaries. WGS84 -> 3600 x 1800.
with archive('land','1926c621afd6ac67c3f36639bb1236134a48d82226dc675d3e3df53d02d2a3de') as z:
    shp = z.read('ne_110m_land.shp')
    assert b'GCS_WGS_1984' in z.read('ne_110m_land.prj')
i, paths = 100, []
while i < len(shp):
    size = struct.unpack_from('>i',shp,i+4)[0]*2
    i += 8
    assert struct.unpack_from('<i',shp,i)[0] == 5
    n, count = struct.unpack_from('<ii',shp,i+36)
    offsets = [*struct.unpack_from('<%di'%n,shp,i+44),count]
    points = list(struct.iter_unpack('<dd',shp[i+44+n*4:i+size]))
    assert len(points)==count
    for a,b in zip(offsets, offsets[1:]):
        paths.append('M'+' '.join(f'{round((180+x)*10)},{round((90-y)*10)}' for x,y in points[a:b-1])+'Z')
    i += size
(root/'src/land.json').write_text(json.dumps(''.join(paths))+'\n')

# GeoNames cities15000, reduced to identifiers, display names and city points.
# Region mode uses a fixed capital reference, never a centroid of user pins.
cities = []
with archive('cities','a45646a430584d3d1d2019e7c6a9deda70ad96cfd31341fd5537377e1583cf0d') as z:
    for row in z.open('cities15000.txt'):
        f=row.decode().split('\t')
        code=f[8]
        if not re.fullmatch('[A-Z]{2}',code) or f[7]=='PPLX': continue
        if code in ('TW','HK','MO'): code='CN'
        zh=next((x for x in f[3].split(',') if re.fullmatch('[一-龥]{2,15}',x)),'')
        cities.append(dict(id=int(f[0]),code=code,name=f[1],zh=zh,lat=round(float(f[4]),4),
                           lon=round(float(f[5]),4),capital=f[7]=='PPLC' and code==f[8]))
cities.sort(key=lambda c:c['id'])
# Server/admin only, not embedded in the reader.
(root/'src/cities.dat').write_text('\n'.join(json.dumps(c,ensure_ascii=False,separators=(',',':')) for c in cities)+'\n')
print(len(cities),'cities;',len(''.join(paths)),'land path bytes')
