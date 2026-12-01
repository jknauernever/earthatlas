#!/usr/bin/env python3
"""
Fetch the elevation GeoTIFF of Natural Resources Canada's "Canada west coast topo-bathymetric digital elevation model"
(version 2, 2025) for the seafloor bake.

The model is published only as one 12 GB zip (elevation, its overviews, a relief picture and a source map). The elevation
GeoTIFF is 7.9 GB inside it and is deflate-compressed, so no part of it can be read without reading all of it. This script
reads the zip's file table with small range requests, then downloads only the elevation member (7.3 GB) and inflates it as
it arrives. Nothing else in the zip is downloaded.

  python3 scripts/bake-seafloor/fetch_nrcan.py --out /path/WestCoastDEM_Version2_Elevation.tif

Record: https://open.canada.ca/data/en/dataset/e6e11b99-f0cc-44f7-f5eb-3b995fb1637e (Open Government Licence - Canada).
10 m cells, NAD83 BC Albers (EPSG:3005), heights relative to the Canadian Hydrographic Service chart datum (the record's
processing step 5), no-data -3.4028231e+38.
"""
import argparse
import io
import os
import struct
import sys
import time
import urllib.request
import zipfile
import zlib

ZIP_URL = ('https://ftp.maps.canada.ca/pub/nrcan_rncan/Topography_Topographie/'
           'canada_west_coast_DEM-MNA_cote_ouest_canada/west_coast_dem_v2.zip')
MEMBER = 'GeoTIFF/WestCoastDEM_Version2_Elevation.tif'


class RangeFile(io.RawIOBase):
    """A remote file read with HTTP range requests; just enough for zipfile to read the file table."""
    def __init__(self, url):
        self.url, self.pos = url, 0
        with urllib.request.urlopen(urllib.request.Request(url, method='HEAD')) as r:
            self.size = int(r.headers['Content-Length'])

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, off, whence=0):
        self.pos = off if whence == 0 else self.pos + off if whence == 1 else self.size + off
        return self.pos

    def readinto(self, b):
        if not len(b) or self.pos >= self.size:
            return 0
        req = urllib.request.Request(self.url, headers={'Range': f'bytes={self.pos}-{min(self.size, self.pos + len(b)) - 1}'})
        with urllib.request.urlopen(req) as r:
            data = r.read()
        b[:len(data)] = data
        self.pos += len(data)
        return len(data)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    args = ap.parse_args()

    remote = RangeFile(ZIP_URL)
    info = zipfile.ZipFile(io.BufferedReader(remote, 1 << 16)).getinfo(MEMBER)
    if info.compress_type != zipfile.ZIP_DEFLATED:
        raise SystemExit(f'{MEMBER}: unexpected compression {info.compress_type}')
    if os.path.exists(args.out) and os.path.getsize(args.out) == info.file_size:
        print(f'{args.out} is already complete ({info.file_size} bytes)')
        return
    remote.seek(info.header_offset)
    head = remote.read(30)
    name_len, extra_len = struct.unpack('<HH', head[26:30])
    start = info.header_offset + 30 + name_len + extra_len
    end = start + info.compress_size - 1
    print(f'{MEMBER}: {info.compress_size / 1e9:.2f} GB to download, {info.file_size / 1e9:.2f} GB on disk', flush=True)

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    part = args.out + '.part'
    inflate = zlib.decompressobj(-15)
    got = written = 0
    t0 = last = time.time()
    with open(part, 'wb') as dst:
        while got < info.compress_size:
            # One request per run of the connection; a dropped connection picks up at the byte it reached.
            req = urllib.request.Request(ZIP_URL, headers={'Range': f'bytes={start + got}-{end}'})
            try:
                with urllib.request.urlopen(req, timeout=120) as r:
                    while True:
                        chunk = r.read(1 << 22)
                        if not chunk:
                            break
                        got += len(chunk)
                        out = inflate.decompress(chunk)
                        dst.write(out)
                        written += len(out)
                        if time.time() - last > 30:
                            last = time.time()
                            print(f'  {got / info.compress_size * 100:.0f}%  {got / 1e9:.2f} GB  {got / (last - t0) / 1e6:.0f} MB/s', flush=True)
            except OSError as e:
                print(f'  connection dropped at {got / 1e9:.2f} GB ({e}); resuming', flush=True)
                time.sleep(5)
        out = inflate.flush()
        dst.write(out)
        written += len(out)
    if written != info.file_size:
        raise SystemExit(f'inflated {written} bytes, expected {info.file_size}')
    os.replace(part, args.out)
    print(f'done in {time.time() - t0:.0f} s: {args.out}', flush=True)


if __name__ == '__main__':
    sys.exit(main())
