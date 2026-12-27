"""Download SSCOFS archive hours with plain HTTPS byte ranges (h5py + requests), into the parts folder fetch_sscofs.py
assembles. Use it when the pygnome env's netCDF4 cannot open S3 URLs ("NetCDF: HDF error", seen 2026-12-25 for files that
opened in November; the files themselves are fine). Same values as fetch_sscofs.py (checked bit for bit on one hour).

  uv run --no-project --with h5py --with requests --with numpy python -I scripts/spillrisk/fetch_sscofs_h5.py 2025-12-17T08 360 [from to]
  data/spillrisk/env/bin/python -I scripts/spillrisk/fetch_sscofs.py archive 2025-12-17T08 360     # then assembles

from/to limit the hours fetched, so a few processes can share one window. Hours already in the folder are skipped; mesh.npz must exist (copy it from any other window's parts folder).
"""
import datetime as dt, io, os, sys, time
import h5py, numpy as np, requests

S3 = 'https://noaa-nos-ofs-pds.s3.amazonaws.com/sscofs/netcdf'


def archive_url(t):   # as in fetch_sscofs.py
    n = (t.hour - 3) % 6
    cyc = t - dt.timedelta(hours=n) + dt.timedelta(hours=6)
    return f'{S3}/{cyc:%Y/%m/%d}/sscofs.t{cyc:%H}z.{cyc:%Y%m%d}.fields.n{n:03d}.nc'


class RangeFile(io.RawIOBase):
    """read-only file over HTTP ranges, in 1 MB blocks"""
    B = 1 << 20

    def __init__(self, url, session):
        self.url, self.s, self.pos, self.blocks = url, session, 0, {}
        r = session.head(url, timeout=60); r.raise_for_status()
        self.size = int(r.headers['Content-Length'])

    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.pos

    def seek(self, o, whence=0):
        self.pos = o + (0, self.pos, self.size)[whence]
        return self.pos

    def readinto(self, b):
        n = min(len(b), self.size - self.pos)
        if n <= 0:
            return 0
        a, z = self.pos // self.B, (self.pos + n - 1) // self.B
        miss = [k for k in range(a, z + 1) if k not in self.blocks]
        if miss:
            lo, hi = miss[0] * self.B, min(self.size, (miss[-1] + 1) * self.B) - 1
            r = self.s.get(self.url, headers={'Range': f'bytes={lo}-{hi}'}, timeout=120); r.raise_for_status()
            assert len(r.content) == hi - lo + 1, 'short read'
            for i, k in enumerate(range(miss[0], miss[-1] + 1)):
                self.blocks[k] = r.content[i * self.B:(i + 1) * self.B]
        d = b''.join(self.blocks[k] for k in range(a, z + 1))
        o = self.pos - a * self.B
        b[:n] = d[o:o + n]
        self.pos += n
        return n


def get(url, out, session):
    raw = RangeFile(url, session)
    with h5py.File(raw, 'r') as f:
        np.savez(out + '.tmp.npz', time=f['time'][:], u=f['u'][0, 0, :], v=f['v'][0, 0, :], uw=f['uwind_speed'][0, :],
                 vw=f['vwind_speed'][0, :], time_units=f['time'].attrs['units'].decode())
    os.replace(out + '.tmp.npz', out)


if __name__ == '__main__':
    start, last = dt.datetime.strptime(sys.argv[1], '%Y-%m-%dT%H'), int(sys.argv[2])
    parts = f'data/spillrisk/forcing/sscofs-nowcast-{start:%Y%m%dT%H}z-{last}h-parts'
    assert os.path.exists(os.path.join(parts, 'mesh.npz')), 'copy mesh.npz into ' + parts
    s, t0 = requests.Session(), time.time()
    lo, hi = (int(x) for x in sys.argv[3:5]) if len(sys.argv) > 3 else (0, last)
    for h in range(lo, hi + 1):
        out = os.path.join(parts, f'f{h:03d}.npz')
        if os.path.exists(out):
            continue
        for k in range(4):
            try:
                get(archive_url(start + dt.timedelta(hours=h)), out, s)
                break
            except (OSError, AssertionError) as e:
                if k == 3:
                    raise
                print('retry', h, e, flush=True); time.sleep(5 * (k + 1))
        print(f'h{h:03d} {time.time() - t0:.0f}s', flush=True)
