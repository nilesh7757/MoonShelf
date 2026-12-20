#!/usr/bin/env bash
set -e
cd /home/nilesh7757/MoonShelf
exec ./node_modules/.bin/electron . "$@"
