#!/bin/zsh
# Download and unpack the national inputs of build.py into data/national/rivers/raw (21.6 GB, about 90 GB unpacked).
# Safe to run again: finished files are kept, partial ones resume. Public domain, no sign-in.
set -e
cd "${0:A:h}/../../.."; D=data/national/rivers/raw; mkdir -p $D
U=https://prd-tnm.s3.amazonaws.com/StagedProducts/Hydrography/3DHP/Annual/GDB
E=https://dmap-data-commons-ow.s3.amazonaws.com/NHDPlusV21/Data/NationalData
get() {   # url
  local f=$D/${1:t} want=$(curl -sfI -m 60 "$1" | tr -d '\r' | awk 'tolower($1)=="content-length:"{print $2}')
  [[ -n $want ]] || { echo "no size for $1"; return 1 }
  [[ $(stat -f %z $f 2>/dev/null) == $want ]] || curl -sf --retry 5 --retry-delay 10 -C - -o $f "$1"
  [[ $(stat -f %z $f) == $want ]] || { echo "${1:t}: size is wrong"; return 1 }
  echo "$(date +%H:%M) downloaded ${1:t}"
  [[ -e $f.unpacked ]] || { mkdir -p $D/${1:t:r}; if [[ $f == *.zip ]]; then ditto -xk $f $D/${1:t:r}; else bsdtar -xf $f -C $D/${1:t:r}; fi; touch $f.unpacked }
  echo "$(date +%H:%M) unpacked ${1:t}"
}
pids=()
for u in $U/3dhp_all_GDB_FY26_CONUS_20260112/3dhp_all_CONUS_20260112_GDB.zip $U/3dhp_all_GDB_FY26_Alaska_20260112/3dhp_all_Alaska_20260112_GDB.zip \
  $E/NHDPlusV21_NationalData_Seamless_Geodatabase_Lower48_07.7z $E/NHDPlusV21_NationalData_Seamless_Geodatabase_HI_PR_VI_PI_03.7z; do get $u & pids+=$!; done
for p in $pids; do wait $p || bad=1; done
[[ -z $bad ]] || { echo FAILED; exit 1 }
echo ALL DONE; du -sh $D
