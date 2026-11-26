import json, math
from PIL import Image, ImageDraw, ImageFont
from geo import toxy
W,H,SC=1280,800,2; C=(-122.8040,48.5055,16.3)
def proj(lon,lat):
    clon,clat,z=C; ws=512*2**z
    m=lambda lo,la:((lo+180)/360*ws,(1-math.log(math.tan(math.radians(la))+1/math.cos(math.radians(la)))/math.pi)/2*ws)
    x,y=m(lon,lat); cx,cy=m(clon,clat); return ((x-cx)*SC+W*SC/2,(y-cy)*SC+H*SC/2)
D='/mnt/user-data/uploads/impact/'
base=Image.open(D+'deck/img/base_site.jpg').convert('RGBA')
F='/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'
font=lambda s:ImageFont.truetype(F,s)
g12=json.load(open('geo12.json')); g26=json.load(open('geo26.json'))
qq=[(-122.805402,48.507191),(-122.799953,48.507167),(-122.799852,48.503852),(-122.805303,48.50384)]
cl=[f['geometry']['coordinates'][0] for f in json.load(open(D+'data/decatur-clearing-areas-v3.geojson'))['features']]
xs=[proj(*c)[0] for c in qq]; ys=[proj(*c)[1] for c in qq]
pad=150; box=(int(min(xs))-pad,int(min(ys))-pad-40,int(max(xs))+pad,int(max(ys))+pad+20)
def dashed(d,pts,col,w,dash=22,gap=14):
    pts=pts+[pts[0]]
    for (x1,y1),(x2,y2) in zip(pts,pts[1:]):
        L=math.hypot(x2-x1,y2-y1)
        if L<1: continue
        n=int(L//(dash+gap))+1
        for i in range(n):
            a=i*(dash+gap)/L; b=min((i*(dash+gap)+dash)/L,1)
            d.line([(x1+(x2-x1)*a,y1+(y2-y1)*a),(x1+(x2-x1)*b,y1+(y2-y1)*b)],fill=col,width=w)
def label(d,xy,t,s,fill=(255,255,255),anchor='la'):
    f=font(s); x,y=xy
    for dx in(-3,0,3):
        for dy in(-3,0,3): d.text((x+dx,y+dy),t,font=f,fill=(0,0,0),anchor=anchor)
    d.text((x,y),t,font=f,fill=fill,anchor=anchor)
OS=(46,214,120)
def panel(os_polys,title,name,show_nga=True):
    im=base.copy(); ov=Image.new('RGBA',im.size,(0,0,0,0)); d=ImageDraw.Draw(ov)
    dim=Image.new('RGBA',im.size,(0,0,0,70)); im=Image.alpha_composite(im,dim)
    for p in os_polys:
        pts=[proj(*c) for c in p]; d.polygon(pts,fill=OS+(150,)); d.line(pts+[pts[0]],fill=OS+(255,),width=7)
    im=Image.alpha_composite(im,ov); d=ImageDraw.Draw(im)
    if show_nga: dashed(d,[proj(*c) for c in g26['nga']],(255,214,0,255),7)
    dashed(d,[proj(*c) for c in cl[0]],(255,70,60,255),6,14,10)
    d.line([proj(*c) for c in qq+[qq[0]]],fill=(255,255,255,230),width=4)
    lb=lambda lo,la,t,s,**k: label(d,proj(lo,la),t,s,**k)
    lb(-122.8026,48.50735,'Decatur Head Dr',30,anchor='mb')
    lb(-122.8046,48.50655,'existing solar',26,anchor='mm')
    lb(-122.8039,48.5044,'Area A',30,fill=(255,200,195),anchor='mm')
    im2=im.crop(box)
    # rotated road labels
    def vlabel(img,lo,la,t,ang):
        f=font(30); tw=int(d.textlength(t,font=f))+20
        tl=Image.new('RGBA',(tw,50),(0,0,0,0)); td=ImageDraw.Draw(tl)
        for dx in(-3,0,3):
            for dy in(-3,0,3): td.text((10+dx,8+dy),t,font=f,fill=(0,0,0))
        td.text((10,8),t,font=f,fill=(255,255,255)); tl=tl.rotate(ang,expand=True)
        x,y=proj(lo,la); img.alpha_composite(tl,(int(x-box[0]-tl.width/2),int(y-box[1]-tl.height/2)))
    vlabel(im2,-122.80575,48.5055,'Armitage Rd',90)
    vlabel(im2,-122.79955,48.5055,'Thatcher Pass Rd',-90)
    d2=ImageDraw.Draw(im2)
    label(d2,(30,24),title,46)
    im2.convert('RGB').save(name,quality=90); return im2
p12=panel([g12['green']],'2012 open space','os_2012.jpg')
p26=panel([g26['red'],g26['os_west_unshaded'],g26['os_east_unshaded']],'2026 revision','os_2026.jpg')
print(p12.size)
# combined preview with legend
gapw=30; Wc=p12.width*2+gapw; leg=110
out=Image.new('RGB',(Wc,p12.height+leg),(255,255,255)); out.paste(p12.convert('RGB'),(0,0)); out.paste(p26.convert('RGB'),(p12.width+gapw,0))
d=ImageDraw.Draw(out); f=font(30); y=p12.height+38; x=20
def sw(x,kind,col,t):
    if kind=='fill': d.rectangle([x,y,x+46,y+30],fill=col,outline=col)
    else:
        for k in range(0,46,16): d.line([(x+k,y+15),(x+k+10,y+15)],fill=col,width=6)
    d.text((x+58,y+1),t,font=f,fill=(30,30,30)); return x+58+int(d.textlength(t,font=f))+50
x=sw(x,'fill',OS,'30% open space'); x=sw(x,'dash',(220,180,0),'Native Growth Area (2010 covenant)'); x=sw(x,'dash',(230,60,50),'Area A proposed clearing')
d.text((Wc-20,y+4),'Traced from county survey drawings; approximate',font=font(24),fill=(110,110,110),anchor='ra')
out.save('os_compare_preview.jpg',quality=88); print(out.size)
