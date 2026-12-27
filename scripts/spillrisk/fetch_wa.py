"""Spill scenarios: fetch the Washington habitat and shoreline layers beyond San Juan County, as published (whole state).

  shore-types    Beach Strategies Phase 2 (2023), shoreforms   hosted by WDFW   Puget Sound and the Strait of Juan de Fuca
  shorezone      ShoreZone Inventory 1994-2000, shoreline type  Washington DNR   all saltwater shoreline
  eelgrass       ShoreZone Inventory 1994-2000, eelgrass        Washington DNR   same units
  kelp           Floating kelp, five most recent survey years   Washington DNR   outer coast, Strait, three aquatic reserves
  herring, smelt, sand-lance   Forage fish spawning (live)      WDFW
  san-juan-county   the county's boundary, water included       U.S. Census Bureau   (to leave its shoreline out)

usage: python3 -I scripts/spillrisk/fetch_wa.py     (standard library only; the model env has no CA certificates)
out:   data/spillrisk/wa/raw/*.geojson   (gitignored)
"""
import concurrent.futures as cf, json, os, time, urllib.parse, urllib.request

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'data/spillrisk/wa/raw')
SZ = 'https://gis.dnr.wa.gov/site3/rest/services/Aquatics/ShoreZone_Inventory/MapServer/'
FF = 'https://geodataservices.wdfw.wa.gov/arcgis/rest/services/ApplicationServices/ForageFishSpawningData/MapServer/'
LAYERS = {   # name: (layer, fields, where, page size)
    'shore-types': ('https://services.arcgis.com/rcya3vExsaVBGUDp/arcgis/rest/services/BeachStrategiesPhase2_2023/FeatureServer/3', 'Shoretype', '1=1', 1000),
    'shorezone': (SZ + '2', 'UNIT_ID,BC_CLASS,BC_NAME', '1=1', 1000),
    'eelgrass': (SZ + '10', 'UNIT_ID,EELGRASS', '1=1', 1000),
    'kelp': ('https://services.arcgis.com/4x406oNViizbGo13/arcgis/rest/services/WA_State_Floating_Kelp_Inventory_1989_2024/FeatureServer/3', 'kelp_5yr', 'kelp_5yr > 0', 100),
    'sand-lance': (FF + '0', 'Survey_Date', '1=1', 1000),
    'smelt': (FF + '1', 'Survey_Date', '1=1', 1000),
    'herring': (FF + '3', '*', '1=1', 50),
    'san-juan-county': ('https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/1', 'GEOID,NAME', "GEOID='53055'", 1),
}


def get(url, **q):
    body = urllib.parse.urlencode(q).encode()
    for i in range(3):
        try:
            d = json.loads(urllib.request.urlopen(urllib.request.Request(url + '/query', data=body, headers={'User-Agent': 'Mozilla/5.0'}), timeout=60).read())
            if 'error' in d:
                raise OSError(str(d['error']))
            return d
        except OSError:
            if i == 2:
                raise
            time.sleep(2)


os.makedirs(OUT, exist_ok=True)
with cf.ThreadPoolExecutor(6) as ex:
    n = dict(zip(LAYERS, ex.map(lambda l: get(l[0], where=l[2], returnCountOnly='true', f='json')['count'], LAYERS.values())))
    jobs = {k: [ex.submit(get, u, where=w, outFields=f, outSR=4326, geometryPrecision=6, resultOffset=o, resultRecordCount=p, f='geojson') for o in range(0, n[k], p)]
            for k, (u, f, w, p) in LAYERS.items()}
    for k, pages in jobs.items():
        feats = [f for p in pages for f in p.result()['features']]
        if len(feats) != n[k] or not feats:
            raise SystemExit(f'{k}: got {len(feats)} of {n[k]}')
        json.dump(dict(type='FeatureCollection', features=feats), open(os.path.join(OUT, k + '.geojson'), 'w'), separators=(',', ':'))
        print(f'{k:16} {len(feats)} features', flush=True)
