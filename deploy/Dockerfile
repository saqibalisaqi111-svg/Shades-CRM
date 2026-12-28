FROM python:3.12-slim
WORKDIR /app
COPY app/ app/
COPY server/ server/
COPY data/ data/
RUN mkdir -p /app/var
ENV CRM_HOST=0.0.0.0
ENV CRM_PORT=8000
EXPOSE 8000
CMD ["python3", "server/server.py"]
