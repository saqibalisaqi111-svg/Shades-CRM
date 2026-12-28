FROM python:3.12-slim

WORKDIR /app

COPY app/ app/
COPY server/ server/
COPY database/ database/
COPY data/ data/
COPY passenger_wsgi.py requirements.txt runtime.txt .env.example ./

RUN mkdir -p /app/var/uploads /app/var/backups

ENV CRM_HOST=0.0.0.0
ENV CRM_PORT=8000
ENV CRM_DB=/app/var/crm.sqlite
ENV PYTHONUNBUFFERED=1

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python3 -c "import os, urllib.request; p = os.environ.get('CRM_PORT', '8000'); urllib.request.urlopen(f'http://127.0.0.1:{p}/health', timeout=4).read()"

CMD ["python3", "server/server.py"]
