#!/bin/sh
cd "$(dirname "$0")"
PORT="${1:-3000}"
echo "Serving on http://localhost:$PORT (Ctrl+C to stop)"
exec python3 -m http.server "$PORT" --bind 127.0.0.1
