#!/usr/bin/env sh
# Starts DocXtractor Lab and opens the ABBYY FineReader page: upload a PDF and get Word, HTML and Markdown.
# It uses start.sh, so a portable Node.js is downloaded into .tools if the system has none that is recent enough.
# The engine is not part of this repository: the page uses a local copy kept in the folder vendor-abbyy (ignored by
# git) or the engine of a machine with ELO installed. The local copy and Hyper-V machines need Windows; elsewhere the
# page can only use a machine reached from here. See "Direct conversion with ABBYY FineReader" in README.md.
set -eu
cd "$(dirname "$0")"
LAB_PAGE=finereader.html
export LAB_PAGE
exec sh ./start.sh
