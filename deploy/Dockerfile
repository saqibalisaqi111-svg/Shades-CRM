FROM python:3.12-slim
WORKDIR /srv/shades-crm
COPY app ./app
COPY server ./server
COPY data ./data
RUN useradd --system --uid 10001 crm && mkdir -p /var/lib/crm && chown crm /var/lib/crm
USER crm
ENV CRM_HOST=0.0.0.0 CRM_PORT=8000 CRM_DB=/var/lib/crm/crm.sqlite PYTHONUNBUFFERED=1
EXPOSE 8000
HEALTHCHECK CMD python3 -c "import os,urllib.request;p=os.environ.get('PORT') or os.environ.get('CRM_PORT') or '8000';urllib.request.urlopen(f'http://127.0.0.1:{p}/health',timeout=3)"
CMD ["python3", "server/server.py"]
