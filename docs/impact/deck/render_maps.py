import json, math
from PIL import Image, ImageDraw, ImageFont
W,H,SC=1280,800,2
def proj(lon,lat,c):
    clon,clat,z=c; ws=512*2**z
    def m(lo,la): return ((lo+180)/360*ws, (1-math.log(math.tan(math.radians(la))+1/math.cos(math.radians(la)))/math.pi)/2*ws)
    x,y=m(lon,lat); cx,cy=m(clon,clat)
    return ((x-cx)*SC+W*SC/2, (y-cy)*SC+H*SC/2)
def lines(gj):
    for f in json.load(open(gj))['features']:
        g=f['geometry']; t=g['type']; cs=g['coordinates']
        if t=='LineString': yield cs
        elif t=='MultiLineString': yield from cs
        elif t=='Polygon': yield from cs
        elif t=='MultiPolygon':
            for p in cs: yield from p
def font(s):
    for p in ['/System/Library/Fonts/Supplemental/Arial Bold.ttf','/System/Library/Fonts/Helvetica.ttc']:
        try: return ImageFont.truetype(p,s)
        except: pass
    return ImageFont.load_default()
def label(d,xy,txt,s=34,fill=(255,255,255)):
    f=font(s); x,y=xy
    for dx in(-3,0,3):
        for dy in(-3,0,3): d.text((x+dx,y+dy),txt,font=f,fill=(0,0,0))
    d.text((x,y),txt,font=f,fill=fill)
D='data/'
def render(name,c,layers,labels):
    im=Image.open(f'deck/img/base_{name}.jpg').convert('RGBA'); ov=Image.new('RGBA',im.size,(0,0,0,0)); d=ImageDraw.Draw(ov)
    for gj,kind,col,w in layers:
        for ring in lines(D+gj):
            pts=[proj(lo,la,c) for lo,la in ring]
            if kind=='fill': d.polygon(pts,fill=col[:3]+(110,),outline=col[:3]+(255,)); d.line(pts+[pts[0]],fill=col[:3]+(255,),width=w)
            else: d.line(pts,fill=col,width=w,joint='curve')
    im=Image.alpha_composite(im,ov); d=ImageDraw.Draw(im)
    for (lo,la),txt,s in labels: label(d,proj(lo,la,c),txt,s)
    im.convert('RGB').save(f'deck/img/map_{name}.jpg',quality=86); print(name,'ok')
units='decatur-clearing-areas-v3.geojson'; parcels='decatur-solar-parcels.geojson'
fr=[('friends_eelgrass_edge.geojson','line',(80,220,120,255),6),('friends_potential_spawning.geojson','line',(255,214,0,255),7),('friends_documented_spawning.geojson','line',(255,120,0,255),10)]
render('island',(-122.812,48.505,13.2),fr+[('opalco-project-area-postBLA.geojson','line',(255,150,0,255),4),(units,'fill',(255,60,60),4)],[((-122.833,48.522),'Decatur Island',44),((-122.800,48.5085),'Proposed clearing',30)])
render('site',(-122.8040,48.5055,16.3),[('opalco-project-area-postBLA.geojson','line',(255,150,0,255),6),(units,'fill',(255,60,60),5)],[((-122.8054,48.5038),'Area A (~6 ac)',34),((-122.8036,48.5062),'Area B (~2 ac)',34),((-122.8060,48.5073),'existing solar',26),((-122.8028,48.5052),'project area',26)])
render('drain',(-122.810,48.5025,14.8),fr+[('opalco-project-area-postBLA.geojson','line',(255,150,0,255),4),(units,'fill',(255,60,60),4),('decatur-flowpaths-lidar.geojson','line',(0,220,255,255),7)],[((-122.8170,48.4975),'drains to shore here',30),((-122.8019,48.5052),'proposed clearing',30)])
