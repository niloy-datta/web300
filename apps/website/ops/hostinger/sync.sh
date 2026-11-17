#!/bin/sh
set -eu
repo=/srv/shl-global-site
/usr/bin/git -C "$repo" fetch --depth=1 origin hostinger-dist
/usr/bin/git -C "$repo" reset --hard FETCH_HEAD
