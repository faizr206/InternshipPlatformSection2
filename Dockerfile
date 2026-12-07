# The whole platform in one container: the React build is served by the FastAPI process (docs/hosting.md,
# "Hosted link"). Used by Render (render.yaml); also runs anywhere with Docker:
#   docker build -t coop-platform . && docker run -p 8000:8000 coop-platform    -> http://127.0.0.1:8000

FROM node:22-slim AS frontend
WORKDIR /srv/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund --loglevel=error
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.9.26 /uv /usr/local/bin/uv
ENV UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv/backend
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY backend/app ./app
COPY --from=frontend /srv/frontend/dist /srv/frontend/dist
COPY deploy/start.sh /srv/deploy/start.sh
# Some hosts run the container as a non-root user: the database folder must be writable by any user.
RUN mkdir -p /srv/data && chmod 777 /srv/data

# Hosted defaults (override in the host's environment settings):
#   APP_DB         the SQLite file; on free hosting the disk is wiped when the app restarts or redeploys
#   DEMO_SCENARIO  loaded when the database is new, so the demo date is a scenario date (fresh/reviewed/midpoint/end)
#   DEMO_CONTROLS  on = anyone with the link can reset the demo and move its clock (a team testing link)
ENV APP_DB=/srv/data/app.db DEMO_SCENARIO=fresh DEMO_CONTROLS=on TZ=Asia/Dubai PORT=8000
EXPOSE 8000
CMD ["/srv/deploy/start.sh"]
