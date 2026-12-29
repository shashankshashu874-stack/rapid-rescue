# Builds the whole project as one online service (used by Render)

# Part 1: build the two web pages
FROM node:22-slim AS pages
WORKDIR /app
COPY admin admin
COPY driver driver
RUN cd admin && npm ci && npx vite build --base=/admin/
RUN cd driver && npm ci && npx vite build

# Part 2: the backend, the junctions and the MQTT broker
FROM python:3.13-slim
ENV TZ=Asia/Kolkata
WORKDIR /app
COPY backend backend
RUN python -m venv backend/venv \
 && backend/venv/bin/pip install --no-cache-dir fastapi==0.169.1 uvicorn==0.58.0 paho-mqtt==2.2.0 \
 && python -m venv backend/mqtt_venv \
 && backend/mqtt_venv/bin/pip install --no-cache-dir amqtt==0.12.2
COPY --from=pages /app/driver/dist pages
COPY --from=pages /app/admin/dist pages/admin
COPY start_online.sh .
CMD ["bash", "start_online.sh"]
