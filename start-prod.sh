#!/bin/bash

echo "Deploying production..."
# Step 1: Stop and clean everything (volumes, orphans, etc.)
docker-compose -f docker-compose.yml -f docker-compose.prod.yml down -v --remove-orphans
# Step 2: Rebuild images *without cache*
docker-compose -f docker-compose.yml -f docker-compose.prod.yml build --no-cache
# Step 3: Start up containers
docker-compose -f docker-compose.yml -f docker-compose.prod.yml up -d