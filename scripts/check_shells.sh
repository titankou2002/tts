#!/usr/bin/env bash
# 部署前檢查：bigt.cc 外殼頁必須仍有 Google 登入中繼。
# 這些檔不是 GAS 範本，Sync from GAS 不得覆蓋它們。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
fail=0

check_relay() {
  local f="$1"
  if [[ ! -f "$f" ]]; then
    echo "FAIL: missing $f"
    fail=1
    return
  fi
  local sz
  sz=$(wc -c < "$f" | tr -d ' ')
  if [[ "$sz" -lt 4000 ]]; then
    echo "FAIL: $f is only ${sz} bytes (thin iframe without login relay?)"
    fail=1
  fi
  local kw
  for kw in tts-google-login tts-google-pending tts-google-ack; do
    if ! grep -q -- "$kw" "$f"; then
      echo "FAIL: $f missing $kw"
      fail=1
    fi
  done
}

check_relay OS.html
check_relay DRIVER.html
check_relay QC.html
check_relay Analytics.html

# index.html 是 bigt.cc/tts/ 選單與 glogin 返回頁，不是 iframe 中繼；
# 也不可被 GAS 的 Index.html 覆寫（Mac 大小寫不敏感會撞檔名）。
if [[ ! -f index.html ]]; then
  echo "FAIL: missing index.html"
  fail=1
else
  sz=$(wc -c < index.html | tr -d ' ')
  if [[ "$sz" -gt 50000 ]]; then
    echo "FAIL: index.html is ${sz} bytes — looks like GAS Index.html overwrote the landing shell (Mac Index.html/index.html case collision)"
    fail=1
  fi
  if ! grep -q 'gcred' index.html; then
    echo "FAIL: index.html missing glogin return handling (gcred)"
    fail=1
  fi
fi

if [[ ! -f glogin.php ]]; then
  echo "FAIL: missing glogin.php"
  fail=1
fi

if [[ "$fail" -ne 0 ]]; then
  echo "Shell page check failed."
  echo "OS.html / DRIVER.html / QC.html / Analytics.html / index.html / glogin.php are bigt.cc shells, not GAS templates."
  echo "Do not overwrite them when syncing from GAS to GitHub Pages."
  exit 1
fi

echo "OK: shell pages still contain Google login relay."
