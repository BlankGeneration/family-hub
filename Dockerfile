# Multi-stage build for React frontend
FROM node:18 AS frontend-builder

WORKDIR /frontend

# Copy frontend package files
COPY frontend/package*.json ./
RUN npm install

# Copy frontend source
COPY frontend/ ./

# Build frontend
RUN npm run build

# Backend + Serve frontend
FROM node:18-slim

# Install dependencies for SQLite
RUN apt-get update && apt-get install -y \
    python3 \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy backend package files and install
COPY backend/package*.json ./
RUN npm install --production

# Copy backend source
COPY backend/ ./

# Copy built frontend
COPY --from=frontend-builder /frontend/build ./public

# Create data directory for persistence
RUN mkdir -p /data/uploads

# Expose port
EXPOSE 3001

# Start the server
CMD ["node", "server.js"]
