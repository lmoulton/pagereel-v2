# syntax=docker/dockerfile:1.7
FROM node:20-bookworm-slim

# Install system dependencies and Chrome
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
     ffmpeg wget gnupg ca-certificates \
     fonts-liberation libasound2 libatk-bridge2.0-0 libatk1.0-0 libatspi2.0-0 \
     libdrm2 libgbm1 libgtk-3-0 libnss3 libxcomposite1 libxdamage1 \
     libxfixes3 libxrandr2 xdg-utils \
  && wget -q -O /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb \
  && apt-get install -y /tmp/chrome.deb \
  && rm /tmp/chrome.deb \
  && rm -rf /var/lib/apt/lists/* \
  && which google-chrome-stable

ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome-stable
WORKDIR /app

# Install deps
COPY package*.json ./
RUN npm ci --no-audit --no-fund

# App
COPY . .

# Expose port (Render will set PORT env var)
EXPOSE 3000

# Use the PORT environment variable
CMD ["npm", "start"]