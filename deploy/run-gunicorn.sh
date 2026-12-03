#!/bin/bash
# Gunicorn + daphne launcher for Online Laundry UKM
# Run as a systemd service (see laundry.service).

set -e
cd /opt/laundry/backend

# Environment (see .env.example)
set -a; source /opt/laundry/.env; set +a

# Gunicorn: 3 workers x 2 threads is plenty for 300 concurrent users
# behind Nginx (status polling is light).
exec gunicorn config.wsgi:application \
    --bind 127.0.0.1:8001 \
    --workers 3 \
    --threads 2 \
    --timeout 30 \
    --access-logfile - \
    --error-logfile -

# For Django Channels (realtime /ws/), run daphne alongside:
#   daphne -b 127.0.0.1 -p 8002 config.asgi:application
# and point nginx /ws/ at port 8002.
