#!/bin/zsh
# EarthAtlas data-import health check (READ ONLY). Run by the daily scheduled task "earthatlas-data-alerts" (Josh 2026-10-10)
# as ONE allow-listed command, so the check never stops for permission prompts. It only reads: GitHub run history and
# alert issues (gh), the published GFW index and changelog counts, public status feeds (HTTPS). It prints a plain report:
#   - open data-alert issues (opened by .github/workflows/data-watchdog.yml)
#   - per data workflow: failed / timed-out runs in the last 24 h and runs stuck > 6 h, with the failed log's last lines
#   - whether the watchdog itself ran in the last 2 h
#   - freshness: GFW positions (stale > 6 days), changelog numbers (stale > 2 days)
#   - services: whether earthatlas.org answers, and open incidents / maintenance / degraded parts from the public status
#     feeds of Vercel, GitHub, Neon, Mapbox, Fly.io and Google Cloud (also listed under Problems, prefixed "SERVICE:")
# GitHub is read with REST only (`gh api`, `gh run`): GraphQL (`gh issue list`) is refused in Claude cloud sessions.
#   zsh scripts/data-check.sh
set -uo pipefail
cd "${0:A:h}/.."
python3 - <<'EOF'
import datetime as dt, glob, json, os, subprocess, urllib.error, urllib.request

now = dt.datetime.now(dt.timezone.utc)
BAD = {'failure', 'timed_out', 'startup_failure'}
SKIP = {'gisis-monthly-reminder.yml'}
problems = []
notes = []  # extra lines under Problems that are not counted as separate problems

def gh(*a):
    r = subprocess.run(['gh', *a], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr.strip()[:300])
    return r.stdout

def age(ts):
    return now - dt.datetime.fromisoformat(ts.replace('Z', '+00:00'))

def hit_time_limit(run_id):
    # GitHub reports a job stopped by its time limit as "cancelled"; only the job's annotation says so.
    try:
        jobs = json.loads(gh('api', f'repos/{{owner}}/{{repo}}/actions/runs/{run_id}/jobs?per_page=100'))['jobs']
        return any('exceeded the maximum execution time' in (a.get('message') or '')
                   for j in jobs if j['conclusion'] == 'cancelled'
                   for a in json.loads(gh('api', f'repos/{{owner}}/{{repo}}/check-runs/{j["id"]}/annotations')))
    except Exception as e:
        notes.append(f'run {run_id}: could not read why it was cancelled ({e})')
        return False

print(f'EarthAtlas data check — {now:%Y-%m-%d %H:%M} UTC\n')

# Open alert issues
try:
    issues = [i for i in json.loads(gh('api', '-X', 'GET', 'repos/{owner}/{repo}/issues', '-f', 'labels=data-alert',
                                       '-f', 'state=open', '-f', 'per_page=100')) if 'pull_request' not in i]
    print(f'Open data-alert issues: {len(issues)}')
    for i in issues:
        who = ', '.join(a['login'] for a in i['assignees']) or 'nobody'
        labels = ', '.join(l['name'] for l in i['labels'] if l['name'] != 'data-alert')
        print(f'  #{i["number"]} {i["title"]} (opened {i["created_at"][:16]}; assigned to {who}{"; " + labels if labels else ""}) {i["html_url"]}')
except Exception as e:
    print(f'Open data-alert issues: could not read ({e})')
print()

# Runs per workflow
watchdog_ok = None
for path in sorted(glob.glob('.github/workflows/*.yml')):
    wf = os.path.basename(path)
    if wf in SKIP:
        continue
    try:
        runs = json.loads(gh('run', 'list', '--workflow', wf, '--limit', '15', '--json',
                             'databaseId,conclusion,status,createdAt,displayTitle,url,event,attempt'))
    except Exception as e:
        problems.append(f'{wf}: could not list runs ({e})')
        continue
    if wf == 'data-watchdog.yml':
        watchdog_ok = any(r['conclusion'] == 'success' and age(r['createdAt']) < dt.timedelta(hours=2) for r in runs)
    for r in runs:
        if r['conclusion'] == 'cancelled' and age(r['createdAt']) < dt.timedelta(hours=24) and hit_time_limit(r['databaseId']):
            r['conclusion'] = 'timed_out'
    newest = {}
    for r in runs:
        if r['status'] == 'completed':
            newest.setdefault(r['displayTitle'], r)
    earlier = {}  # title -> earlier failures in the last 24 h with no success after them
    for n, r in enumerate(runs):  # runs are newest first
        if r['status'] == 'completed' and r['conclusion'] in BAD and age(r['createdAt']) < dt.timedelta(hours=24):
            title = r['displayTitle']
            still = newest[title] is r
            fixed = any(x['displayTitle'] == title and x['conclusion'] == 'success' for x in runs[:n])
            if not still and not fixed:
                earlier.setdefault(title, []).append(r)
                continue
            text = (f'{wf}: "{title}" {r["conclusion"]} at {r["createdAt"][:16]} UTC ({r["event"]}, attempt {r.get("attempt", 1)})'
                    f' — {"STILL FAILING (newest run of this title)" if still else "since succeeded"} — {r["url"]} [run id {r["databaseId"]}]')
            if still:
                try:
                    ok = json.loads(gh('run', 'list', '--workflow', wf, '--status', 'success', '--limit', '1', '--json', 'createdAt'))
                    text += f'\n      last successful run of this workflow: {ok[0]["createdAt"][:16] + " UTC" if ok else "none found"}'
                except Exception as e:
                    text += f'\n      (last successful run unknown: {e})'
                try:
                    tail = [l.split('\t', 2)[-1][29:] for l in gh('run', 'view', str(r['databaseId']), '--log-failed').splitlines()]
                    keep = [l for l in tail if 'DeprecationWarning' not in l and any(k in l for k in ('rror', 'Traceback', 'rows', 'exit code', 'failed', 'FAIL', 'Did not'))][-12:]
                    text += '\n      log: ' + '\n      log: '.join(keep or tail[-8:])
                except Exception as e:
                    text += f'\n      (log unavailable: {e})'
            problems.append(text)
        elif r['status'] != 'completed' and age(r['createdAt']) > dt.timedelta(hours=6):
            problems.append(f'{wf}: "{r["displayTitle"]}" {r["status"]} for {age(r["createdAt"])} — {r["url"]}')
    for title, rs in earlier.items():
        notes.append(f'{wf}: "{title}" also failed {len(rs)} more time(s) in the last 24 h with no success in between '
                     f'(oldest listed {rs[-1]["createdAt"][:16]} UTC; only the newest {len(runs)} runs are read)')
if watchdog_ok is False:
    problems.append('data-watchdog.yml: no successful run in the last 2 hours (alerts may not be firing)')
elif watchdog_ok is None:
    problems.append('data-watchdog.yml: not found or never ran (alerts are not live)')

# Freshness
def fetch(url):
    with urllib.request.urlopen(f'{url}?t={int(now.timestamp())}', timeout=60) as r:
        return json.load(r)
fresh = []
for name, url, key, limit in (
        ('GFW positions published through', 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com/ships/tracks/gfw-v1/index.json', 'fetched_through', 6),
        ('Changelog numbers as of', 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com/ships/changelog-counts.json', 'asOf', 2)):
    try:
        d = fetch(url)
        day = d.get(key)
        days = (now.date() - dt.date.fromisoformat(day)).days
        extra = ''
        if key == 'fetched_through':
            m = d['months'][sorted(d['months'])[-1]]
            extra = f' (newest month {sorted(d["months"])[-1]} built {m.get("built", "?")})'
        fresh.append(f'{name} {day} — {days} days ago{extra}')
        if days > limit:
            problems.append(f'STALE: {name} {day} ({days} days; limit {limit})')
    except Exception as e:
        problems.append(f'{name}: could not read {url} ({e})')

for name, file, limit in [   # updated through the day, so timed in hours
    ('River flooding (/inmotion)', 'floods.json', 4),
    ('Rainfall totals (/inmotion)', 'rain-total-7d-meta.json', 10),
    ('Soil wetness (/inmotion)', 'soil-wetness-meta.json', 16),
]:
    url = 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com/systems/' + file
    try:
        hours = (now.timestamp() - fetch(url)['fetched_ms'] / 1000) / 3600
        fresh.append(f'{name} updated {hours:.1f} hours ago')
        if hours > limit:
            problems.append(f'STALE: {name} {hours:.0f} hours (limit {limit})')
    except Exception as e:
        problems.append(f'{name}: could not read {url} ({e})')

# Services: does the site answer, and what do the providers' public status feeds say
UA = {'User-Agent': 'data-check'}
def get(url, timeout=20):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.status, r.read()
services = []
try:
    code, _ = get('https://earthatlas.org/')
    services.append(f'earthatlas.org: answering (HTTP {code})')
except urllib.error.HTTPError as e:
    services.append(f'earthatlas.org: HTTP {e.code}')
    problems.append(f'SERVICE: earthatlas.org answered HTTP {e.code}')
except Exception as e:
    if 'Tunnel connection failed' in str(e):  # this machine's own proxy refused the host; says nothing about the site
        services.append(f'earthatlas.org: could not check from here ({e})')
    else:
        services.append(f'earthatlas.org: NOT ANSWERING ({e})')
        problems.append(f'SERVICE: earthatlas.org is not answering ({e})')

# Statuspage-format feeds (/api/v2/summary.json)
for name, base, part in (
        ('Vercel', 'https://www.vercel-status.com', 'site hosting, API functions, Blob data files'),
        ('GitHub', 'https://www.githubstatus.com', 'Actions data imports'),
        ('Neon', 'https://neonstatus.com', 'ships / whales / accounts databases'),
        ('Mapbox', 'https://status.mapbox.com', 'every map'),
        ('Fly.io', 'https://status.flyio.net', 'live AIS recorder')):
    try:
        d = json.loads(get(f'{base}/api/v2/summary.json')[1])
        found = []
        for i in d.get('incidents', []):
            parts = ', '.join(c['name'] for c in i.get('components', [])) or 'parts not listed'
            found.append(f'incident "{i["name"]}" ({i.get("impact", "?")} impact, {i["status"]}, since {i["created_at"][:16]}; {parts}) {i.get("shortlink", base)}')
        for m in d.get('scheduled_maintenances', []):
            if m.get('status') in ('in_progress', 'verifying'):
                found.append(f'maintenance under way "{m["name"]}" (since {(m.get("scheduled_for") or "?")[:16]}) {m.get("shortlink", base)}')
        bad = [f'{c["name"]} ({c["status"]})' for c in d.get('components', []) if c.get('status') not in ('operational', None) and not c.get('group')]
        if bad:
            found.append('degraded parts: ' + ', '.join(bad[:10]) + (f' and {len(bad) - 10} more' if len(bad) > 10 else ''))
        if found:
            for f in found:
                services.append(f'{name} ({part}): {f}')
                problems.append(f'SERVICE: {name} ({part}): {f}')
        else:
            services.append(f'{name}: no open incidents')
    except Exception as e:
        services.append(f'{name}: status feed could not be read ({str(e)[:120]}) — see {base}')

# Google Cloud publishes its own format: a list of incidents, open ones have no "end"
try:
    found = []
    for i in json.loads(get('https://status.cloud.google.com/incidents.json', 40)[1]):
        if not i.get('end'):
            prods = ', '.join(p['title'] for p in i.get('affected_products', [])[:8]) or 'products not listed'
            found.append(f'incident "{(i.get("external_desc") or "")[:140]}" ({i.get("severity", "?")} severity, since {(i.get("begin") or "?")[:16]}; {prods}) '
                         f'https://status.cloud.google.com/{i.get("uri", "")}')
    if found:
        for f in found:
            services.append(f'Google Cloud (Earth Engine tiles, forest monitor function): {f}')
            problems.append(f'SERVICE: Google Cloud (Earth Engine tiles, forest monitor function): {f}')
    else:
        services.append('Google Cloud: no open incidents')
except Exception as e:
    services.append(f'Google Cloud: status feed could not be read ({str(e)[:120]}) — see https://status.cloud.google.com')

print(f'Problems: {len(problems)}')
for p in problems:
    print(f'  - {p}')
for n in notes:
    print(f'    note: {n}')
print('\nFreshness:')
for f in fresh:
    print(f'  - {f}')
print('\nServices:')
for x in services:
    print(f'  - {x}')
EOF
