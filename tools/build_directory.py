# Builds the Michigan cemetery directory from public data:
#   USGS GNIS (Aug 2021 archive, public domain): every named cemetery, county, coordinates, elevation, quad map.
#   Census TIGER 2025 county subdivisions: the township or city each cemetery sits in.
#   GNIS populated places: the nearest town.
import csv, json, math, re, sys, unicodedata
import shapefile
from shapely.geometry import shape, Point
from shapely.strtree import STRtree

GNIS, TIGER, PLACES, OUT = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
slug = lambda s: re.sub(r'-+', '-', re.sub(r'[^a-z0-9]+', '-', unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower().replace('&', ' and '))).strip('-')[:80]
rows = list(csv.DictReader(open(GNIS, encoding='utf-8-sig'), delimiter='|'))
cems = [r for r in rows if r['FEATURE_CLASS'] == 'Cemetery' and r['PRIM_LAT_DEC'] not in ('', '0', '0.0')]
towns = [r for r in rows if r['FEATURE_CLASS'] == 'Populated Place' and r['PRIM_LAT_DEC'] not in ('', '0')]

sf = shapefile.Reader(TIGER)
polys, meta = [], []
for sr in sf.iterShapeRecords():
    rec = sr.record.as_dict()
    if rec['COUSUBFP'] == '00000': continue  # water / undefined
    polys.append(shape(sr.shape.__geo_interface__)); meta.append(rec)
tree = STRtree(polys)
psf = shapefile.Reader(PLACES)
places, pmeta = [], []
for sr in psf.iterShapeRecords():
    places.append(shape(sr.shape.__geo_interface__)); pmeta.append(sr.record.as_dict())
ptree = STRtree(places)
def pretty_sub(n):
    m = re.match(r'^(.*?) (charter township|township|city|village)$', n)
    if not m: return n
    name, kind = m.groups()
    return f'City of {name}' if kind == 'city' else f'Village of {name}' if kind == 'village' else f'{name} {kind.title()}'

def miles(a, b, c, d):
    p = math.pi / 180; x = (d - b) * p * math.cos((a + c) / 2 * p); y = (c - a) * p
    return math.hypot(x, y) * 3958.8

out, seen = [], {}
for r in cems:
    lat, lng = float(r['PRIM_LAT_DEC']), float(r['PRIM_LONG_DEC']); pt = Point(lng, lat)
    sub = None
    for i in tree.query(pt):
        if polys[i].contains(pt): sub = meta[i]; break
    township = pretty_sub(sub['NAMELSAD']) if sub else ''
    # the city, village or community it's in, or the nearest one
    j = int(ptree.nearest(pt)); poly = places[j]
    near = pmeta[j]['NAME']; near_kind = {'25': 'city', '47': 'village'}.get(pmeta[j]['LSAD'], 'community')
    if poly.contains(pt): near_mi = 0.0
    else:
        from shapely.ops import nearest_points
        q = nearest_points(poly, pt)[0]; near_mi = miles(lat, lng, q.y, q.x)
    county = r['COUNTY_NAME']
    tw = re.sub(r'^(city|village) of (.*)$', r'\2', township.lower()).replace('charter township', 'township') if township else ''
    base = slug(r['FEATURE_NAME'] + (' ' + tw if tw and slug(tw) not in slug(r['FEATURE_NAME']) else ''))
    key = (county, base)
    if key in seen: base = f"{base}-{r['FEATURE_ID']}"
    seen[key] = 1
    out.append({ 'gnis_id': int(r['FEATURE_ID']), 'name': r['FEATURE_NAME'], 'slug': base, 'state': 'MI', 'county': county, 'county_slug': slug(county + ' county'),
      'township': township, 'near': near, 'near_kind': near_kind, 'near_mi': round(near_mi, 1), 'lat': round(lat, 6), 'lng': round(lng, 6),
      'elev_ft': int(r['ELEV_IN_FT']) if r['ELEV_IN_FT'].strip().lstrip('-').isdigit() else None, 'quad': r['MAP_NAME'] })
json.dump(out, open(OUT, 'w'))
print(len(out), 'cemeteries;', sum(1 for o in out if o['township']), 'matched to a township or city;', len(set(o['county'] for o in out)), 'counties')
for o in [x for x in out if x['county'] == 'Washtenaw'][:6]: print(o)
