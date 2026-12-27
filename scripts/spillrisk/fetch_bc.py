"""Spill scenarios: fetch the British Columbia habitat layers for the area the oil can reach (BOX), as published.

  shore units   ShoreZone Shore Unit Classifications - Line   B.C. government   Open Government Licence - British Columbia
  bio bands     ShoreZone Biobanding Lines (eelgrass)         B.C. government   same licence
  kelp beds     CRIMS Kelp Beds                               B.C. government   same licence
  herring       CRIMS Herring Spawn                           B.C. government   same licence
  eelgrass      Eelgrass Inventory 2012-2014                  Islands Trust Conservancy, via the Strait of Georgia Data Centre, same licence

usage: python3 -I scripts/spillrisk/fetch_bc.py     (standard library only; the model env has no CA certificates)
out:   data/spillrisk/bc/raw/*.geojson   (gitignored)
"""
import concurrent.futures as cf, json, os, re, time, urllib.parse, urllib.request

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'data/spillrisk/bc/raw')
BOX = '-126.21,48.2,-122.7,49.61'   # the B.C. part of every scenario's cells
BC, SOG = 'https://openmaps.gov.bc.ca/geo/pub/wfs', 'https://soggy.zoology.ubc.ca/geoserver/wfs'
SZ, CR = 'pub:WHSE_ENVIRONMENTAL_MONITORING.', 'pub:WHSE_WILDLIFE_MANAGEMENT.'
PAGE = 5000
LAYERS = {
    'shore-units': (BC, SZ + 'SHZN_SHORE_UNIT_CLASS_LINES_SV', dict(propertyName='PHYIDENT,REP_TYPE_NAME,OIL_RESIDENCY_NAME,FEATURE_LENGTH_M,OBJECTID,SHAPE', sortBy='OBJECTID'), None),
    'eelgrass-bands': (BC, SZ + 'SHZN_BIOBANDING_LINES_SV', dict(propertyName='PHYIDENT,ZOS,OBJECTID', sortBy='OBJECTID'), 'ZOS IS NOT NULL'),
    'kelp': (BC, CR + 'CRIMS_KELP_BEDS', dict(sortBy='OBJECTID'), None),
    'herring': (BC, CR + 'CRIMS_HERRING_SPAWN', dict(sortBy='OBJECTID'), None),
    'eelgrass-beds': (SOG, 'psf:itc_eelgrass', dict(sortBy='objectid'), None),
}


def get(base, layer, **k):
    q = dict(service='WFS', version='2.0.0', request='GetFeature', typeNames=layer, srsName='EPSG:4326', **k)
    for i in range(3):
        try:
            return urllib.request.urlopen(urllib.request.Request(base + '?' + urllib.parse.urlencode(q), headers={'User-Agent': 'Mozilla/5.0'}), timeout=60).read()
        except OSError:
            if i == 2:
                raise
            time.sleep(2)


def where(base, layer, cql):
    if base == SOG:
        return {}
    return dict(CQL_FILTER=f"BBOX({'GEOMETRY' if 'CRIMS' in layer else 'SHAPE'},{BOX},'EPSG:4326')" + (f' AND {cql}' if cql else ''))


os.makedirs(OUT, exist_ok=True)
with cf.ThreadPoolExecutor(4) as ex:
    n = {k: int(re.search(r'numberMatched="(\d+)"', get(b, l, resultType='hits', **where(b, l, c)).decode()).group(1)) for k, (b, l, _, c) in LAYERS.items()}
    jobs = {k: [ex.submit(get, b, l, outputFormat='application/json', count=PAGE, startIndex=i, **p, **where(b, l, c)) for i in range(0, n[k], PAGE)] for k, (b, l, p, c) in LAYERS.items()}
    for k, pages in jobs.items():
        feats = [f for p in pages for f in json.loads(p.result())['features']]
        if len(feats) != n[k]:
            raise SystemExit(f'{k}: got {len(feats)} of {n[k]}')
        json.dump(dict(type='FeatureCollection', features=feats), open(os.path.join(OUT, k + '.geojson'), 'w'), separators=(',', ':'))
        print(f'{k:15} {len(feats)} features', flush=True)
