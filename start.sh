#!/usr/bin/env sh
# Starts DocXtractor Lab and opens it in the default browser.
# Downloads a portable Node.js into .tools if the system has none that is recent enough.
set -eu
cd "$(dirname "$0")"
NODE_VERSION=24.12.0
CHECK="const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=5)?0:1)"
PORTABLE=.tools/node/bin/node

download_node() {
  case "$(uname -s)" in
    Linux) os=linux ;;
    Darwin) os=darwin ;;
    *) echo "Unsupported system: $(uname -s). On Windows use start.bat." >&2; exit 1 ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) arch=x64 ;;
    arm64 | aarch64) arch=arm64 ;;
    *) echo "Unsupported processor: $(uname -m)." >&2; exit 1 ;;
  esac
  name="node-v$NODE_VERSION-$os-$arch"
  base="https://nodejs.org/dist/v$NODE_VERSION"
  mkdir -p .tools
  echo "Downloading Node.js $NODE_VERSION ($os-$arch) into .tools ..."
  for file in "$name.tar.gz" SHASUMS256.txt; do
    if command -v curl >/dev/null 2>&1; then
      curl -fsSL -o ".tools/$file" "$base/$file"
    else
      wget -q -O ".tools/$file" "$base/$file"
    fi
  done
  if command -v sha256sum >/dev/null 2>&1; then
    actual=$(sha256sum ".tools/$name.tar.gz" | cut -d ' ' -f 1)
  else
    actual=$(shasum -a 256 ".tools/$name.tar.gz" | cut -d ' ' -f 1)
  fi
  expected=$(grep " $name.tar.gz\$" .tools/SHASUMS256.txt | cut -d ' ' -f 1)
  if [ -z "$expected" ] || [ "$actual" != "$expected" ]; then
    rm -f ".tools/$name.tar.gz"
    echo "Checksum mismatch; the download was discarded." >&2
    exit 1
  fi
  rm -rf .tools/node ".tools/$name"
  tar -xzf ".tools/$name.tar.gz" -C .tools
  mv ".tools/$name" .tools/node
  rm -f ".tools/$name.tar.gz" .tools/SHASUMS256.txt
}

# A copy made on another system or processor does not run here and is replaced.
if [ -x "$PORTABLE" ] && "$PORTABLE" -e "$CHECK" >/dev/null 2>&1; then
  NODE=$PORTABLE
elif [ -z "${LAB_FORCE_PORTABLE:-}" ] && command -v node >/dev/null 2>&1 && node -e "$CHECK" >/dev/null 2>&1; then
  NODE=node
else
  download_node
  NODE=$PORTABLE
fi
exec "$NODE" scripts/launch.mjs
