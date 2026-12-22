FROM python:3.12-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOST=0.0.0.0 \
    PORT=8765

COPY server.py seed_data.py xlsx_parser.py warehouse.db ./
COPY static ./static

EXPOSE 8765

CMD ["python", "server.py"]
