"""Spill scenarios: fetch Southern Resident killer whale critical habitat (both countries) and B.C.'s protected areas.
Washington's protected areas are PAD-US 4.1, already in data/spillrisk/impact/padus.geojson (prep_impacts.py).

  orca-us   ESA critical habitat, 2006 and 2021 rules      NOAA Fisheries              public domain
  orca-ca   SARA critical habitat                          Fisheries and Oceans Canada Open Government Licence - Canada
  parks     provincial parks, ecological reserves, protected areas    B.C. government  Open Government Licence - British Columbia
  wildlife  wildlife management areas                      B.C. government             same licence
  national  national parks and park reserves               B.C. government copy of Canada's    same licence

usage: python3 -I scripts/spillrisk/fetch_protected.py     (standard library only)
out:   data/spillrisk/protected/raw/*.geojson   (gitignored)
"""
import concurrent.futures as cf, json, os, time, urllib.parse, urllib.request

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'data/spillrisk/protected/raw')
NMFS = 'https://maps.fisheries.noaa.gov/server/rest/services/All_NMFS_Critical_Habitat/MapServer/195/query'
DFO = 'https://egisp.dfo-mpo.gc.ca/arcgis/rest/services/open_data_donnees_ouvertes/dfo_sara_critical_habitat/MapServer/0/query'
WFS = 'https://openmaps.gov.bc.ca/geo/pub/wfs'
esri = lambda where: dict(where=where, outFields='*', returnGeometry='true', outSR=4326, geometryPrecision=6, f='geojson')
bc = lambda t: dict(service='WFS', version='2.0.0', request='GetFeature', typeNames='pub:' + t, srsName='EPSG:4326', outputFormat='application/json',
                    bbox='-126.21,48.2,-122.7,49.61,EPSG:4326')
JOBS = {'orca-us': (NMFS, esri('1=1')), 'orca-ca': (DFO, esri("POP_E = 'Northeast Pacific Southern Resident'")),
        'parks': (WFS, bc('WHSE_TANTALIS.TA_PARK_ECORES_PA_SVW')), 'wildlife': (WFS, bc('WHSE_TANTALIS.TA_WILDLIFE_MGMT_AREAS_SVW')),
        'national': (WFS, bc('WHSE_ADMIN_BOUNDARIES.CLAB_NATIONAL_PARKS'))}


def get(job):
    url, q = job
    for i in range(3):
        try:
            return json.loads(urllib.request.urlopen(urllib.request.Request(url + '?' + urllib.parse.urlencode(q), headers={'User-Agent': 'Mozilla/5.0'}), timeout=90).read())
        except OSError:
            if i == 2:
                raise
            time.sleep(2)


os.makedirs(OUT, exist_ok=True)
with cf.ThreadPoolExecutor(5) as ex:
    for k, d in zip(JOBS, ex.map(get, JOBS.values())):
        n = len(d.get('features') or [])
        if not n or d.get('exceededTransferLimit') or n < d.get('numberMatched', 0):
            raise SystemExit(f'{k}: {n} features, {str(d)[:200]}')
        json.dump(dict(type='FeatureCollection', features=d['features']), open(os.path.join(OUT, k + '.geojson'), 'w'), separators=(',', ':'))
        print(f'{k:9} {n} features', flush=True)
