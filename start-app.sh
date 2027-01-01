#!/bin/bash
# One command: installs packages if needed, starts the backend and serves the whole web app at http://localhost:5000
cd "$(dirname "$0")/backend" || exit 1
[ -d node_modules ] || npm install
( sleep 2; (command -v xdg-open >/dev/null && xdg-open http://localhost:5000) || (command -v open >/dev/null && open http://localhost:5000) ) >/dev/null 2>&1 &
(command -v python3 >/dev/null && python3 -m pip install -q -r ../ai-model/requirements.txt) || true
npm start
