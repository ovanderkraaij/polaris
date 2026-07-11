#!/bin/bash

echo "🧹 Cleaning up containers, networks, and volumes..."
docker-compose down -v --remove-orphans
docker system prune -f