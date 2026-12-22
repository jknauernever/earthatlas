"""
Take the PHMSA zips a person attached to the reminder issue (.github/workflows/phmsa-update.yml) into
data/national/phmsa/raw/, where build.py reads them. phmsa.dot.gov refuses scripted downloads, so a person fetches them.

  python scripts/national/phmsa/pickup.py comments.txt report.md     links in the text are downloaded and checked
  python scripts/national/phmsa/pickup.py --files a.zip b.zip … report.md     (test: local files)

Each zip is recognised by the data file inside it, so a renamed download ("… (1).zip") still works. Only that one text file
is taken out. A file is refused when it is not one of the five, has lost columns or more than 5% of its reports, or ends
earlier than the one we hold; and any form we hold no copy of must be attached. All or nothing: any refusal leaves raw/ as it was. The report is written for the issue.
Exit 0 = taken in; 4 = refused, or nothing attached (report.md says why); anything else = a fault.
"""
import csv, io, os, re, sys, tempfile, urllib.request, zipfile
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from lib import ds  # noqa: E402

FORMS = {
    'accident_hazardous_liquid_jan2010_present': 'Hazardous liquid accidents, 2010 to present',
    'accident_gravity_reporting_regulated_jul2020_present': 'Gravity and reporting-regulated liquid lines, 2021 to present',
    'incident_gas_transmission_gathering_jan2010_present': 'Gas transmission and gathering incidents, 2010 to present',
    'incident_gas_distribution_jan2010_present': 'Gas distribution incidents, 2010 to present',
    'incident_liquefied_natural_gas_jan2011_present': 'Liquefied natural gas incidents, 2011 to present',
}
# Files attached to an issue. Nothing else in a comment is ever fetched.
LINK = re.compile(r'https://github\.com/(?:user-attachments/files/\d+|jknauernever/earthatlas/files/\d+)/[A-Za-z0-9._%-]+\.zip')
MAX_ZIP, MAX_TXT = 30_000_000, 300_000_000
csv.field_size_limit(10 ** 8)


class Refused(Exception):
    pass


def stats(raw):
    """(reports, newest accident date, columns) of a PHMSA text file."""
    rd = csv.DictReader(io.StringIO(raw.decode('cp1252'), newline=''), delimiter='\t')
    ids, newest = set(), ''
    for r in rd:
        if r.get('REPORT_NUMBER'):
            ids.add(r['REPORT_NUMBER'])
        m = re.match(r'(\d{1,2})/(\d{1,2})/(\d{4})', r.get('LOCAL_DATETIME') or '')
        if m:
            newest = max(newest, f'{m[3]}-{int(m[1]):02d}-{int(m[2]):02d}')
    return len(ids), newest, set(rd.fieldnames or [])


def read_zip(data, label):
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
        for info in z.infolist():
            name = os.path.basename(info.filename)
            if name.endswith('.txt') and name[:-4] in FORMS:
                if info.file_size > MAX_TXT:
                    raise Refused(f'`{label}`: the data file inside is far larger than expected')
                return name[:-4], z.read(info)
    except zipfile.BadZipFile:
        raise Refused(f'`{label}` is not a readable zip; download it again')
    raise Refused(f'`{label}` is not one of the five PHMSA files listed above')


def fetch(url):
    with urllib.request.urlopen(url, timeout=120) as r:
        data = r.read(MAX_ZIP + 1)
    if len(data) > MAX_ZIP:
        raise Refused(f'`{url.rsplit("/", 1)[-1]}` is far larger than expected')
    return data


def main(args):
    report = args[-1]
    if args[0] == '--files':
        items = [(os.path.basename(p), lambda p=p: open(p, 'rb').read()) for p in args[1:-1]]
    else:
        text = open(args[0], encoding='utf-8').read()
        items = [(u.rsplit('/', 1)[-1], lambda u=u: fetch(u)) for u in dict.fromkeys(LINK.findall(text))]
    lines, problems, take = [], [], {}
    for label, get in items:          # later attachments replace earlier ones of the same form
        try:
            form, raw = read_zip(get(), label)
            take[form] = (raw, stats(raw))
        except Refused as e:
            problems.append(str(e))
    for form, (raw, (n, newest, cols)) in take.items():
        path = ds('phmsa', 'raw', form, f'{form}.txt')
        if not n or not newest:
            problems.append(f'{FORMS[form]}: no reports found in the file')
            continue
        note = ''
        if os.path.exists(path):
            n0, newest0, cols0 = stats(open(path, 'rb').read())
            gone = sorted(cols0 - cols)
            if gone:
                problems.append(f'{FORMS[form]}: columns are missing ({", ".join(gone[:5])}); PHMSA may have changed the file')
            if n < n0 * 0.95:
                problems.append(f'{FORMS[form]}: {n:,} reports, down from {n0:,}')
            if newest < newest0:
                problems.append(f'{FORMS[form]}: ends {newest}, but we already hold reports through {newest0}. This looks like an older download')
            note = f' ({n - n0:+,})'
        lines.append(f'- {FORMS[form]}: {n:,} reports{note}, through {newest}')
    if not items:
        problems.append('No zip files were attached')
    # build.py quietly builds with less when a form is absent, so every form must be attached now or already held.
    lost = [f for f in FORMS if f not in take and not os.path.exists(ds('phmsa', 'raw', f, f'{f}.txt'))]
    if items and not problems and lost:
        problems += [f'{FORMS[f]}: attach `{f}.zip` too; we have no earlier copy of it' for f in lost]
    ok = not problems
    if ok:
        for form, (raw, _) in take.items():
            d = ds('phmsa', 'raw', form)
            os.makedirs(d, exist_ok=True)
            fd, tmp = tempfile.mkstemp(dir=d)
            with os.fdopen(fd, 'wb') as fh:
                fh.write(raw)
            os.replace(tmp, os.path.join(d, f'{form}.txt'))
        lines += [f'- {t}: not attached, so the copy we hold is kept' for f, t in FORMS.items() if f not in take]
    with open(report, 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(lines if ok else [f'- {p}' for p in problems]) + '\n')
    print(open(report, encoding='utf-8').read())
    return 0 if ok else 4


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
