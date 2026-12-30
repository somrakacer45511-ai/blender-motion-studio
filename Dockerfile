FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    xz-utils \
    ffmpeg \
    libxrender1 \
    libxi6 \
    libgl1 \
    libxkbcommon0 \
    libsm6 \
    libxext6 \
    libxxf86vm1 \
    libxfixes3 \
    libglu1-mesa \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Install Blender 5.0.1 official Linux x64 build
RUN curl -fL --retry 3 -o /tmp/blender.tar.xz https://download.blender.org/release/Blender5.0/blender-5.0.1-linux-x64.tar.xz \
    && mkdir -p /opt/blender \
    && tar -xf /tmp/blender.tar.xz -C /opt/blender --strip-components=1 \
    && rm -f /tmp/blender.tar.xz \
    && ln -sf /opt/blender/blender /usr/local/bin/blender

WORKDIR /app

COPY requirements.txt requirements-local.txt ./
RUN pip install --no-cache-dir -r requirements-local.txt

COPY server.py .
COPY static/ ./static/
COPY skill/ ./skill/
COPY showcase/ ./showcase/

ENV SKILL_DIR=/app/skill \
    SHOWCASE_DIR=/app/showcase \
    FILMS_DIR=/tmp/films \
    PORT=8080

EXPOSE 8080

CMD ["sh", "-c", "uvicorn server:app --host 0.0.0.0 --port ${PORT:-8080}"]
