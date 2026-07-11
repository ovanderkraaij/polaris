#!/bin/bash

echo "Starting in development mode..."

docker-compose -f docker-compose.yml -f docker-compose.dev.yml build --no-cache
docker-compose -f docker-compose.yml -f docker-compose.dev.yml down -v --remove-orphans
docker-compose -f docker-compose.yml -f docker-compose.dev.yml up --build
