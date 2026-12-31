#!/bin/zsh
set -eu
cd "$(dirname "$0")"
runtime="$PWD/.tmp/bun"
if [[ ! -x "$runtime" ]]; then
  runtime="$(command -v bun || true)"
fi
if [[ -z "$runtime" || "$("$runtime" --version)" != 1.4.5 ]]; then
  echo "请使用 Bun 1.4.5，安装方法见 docs/dreamLoom.md。"
  exit 1
fi
if [[ ! -f build/server/index.js || ! -f build/web/index.html ]]; then
  echo "缺少构建产物，请先按 docs/dreamLoom.md 构建。"
  exit 1
fi

export PATH="$(dirname "$runtime"):$PATH"
export TOONFLOW_MODE=standalone
export TOONFLOW_SERVER_LOOPBACK=1
export TOONFLOW_SERVER_PORT="${TOONFLOW_SERVER_PORT:-43671}"
export TOONFLOW_DATA_DIR="${TOONFLOW_DATA_DIR:-$PWD/data}"
url="http://127.0.0.1:$TOONFLOW_SERVER_PORT"
if /usr/bin/nc -z 127.0.0.1 "$TOONFLOW_SERVER_PORT" 2>/dev/null; then
  echo "端口 $TOONFLOW_SERVER_PORT 已占用。如已启动，请访问 $url"
  exit 1
fi
echo "织梦工坊 DreamLoom · $url"
echo "保留这个终端窗口。按 Control+C 停止本地服务。"
if [[ "${DREAMLOOM_OPEN:-1}" == 1 ]]; then
  (
    for attempt in {1..60}; do
      if /usr/bin/curl -fsS --max-time 1 "$url/" >/dev/null 2>&1; then
        /usr/bin/open "$url"
        break
      fi
      sleep 0.5
    done
  ) &
fi
exec "$runtime" build/server/index.js
