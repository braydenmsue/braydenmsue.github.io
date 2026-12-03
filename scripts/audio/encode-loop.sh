#!/bin/sh
# Encode the disco ball's loop for the site: a Strudel WAV export in, a small AAC file out.
#
#   sh scripts/audio/encode-loop.sh ~/Downloads/strudeltech.wav public/audio/strudeltech.m4a
#
# The file is laid out as [bar 8] [bars 1-8] [bar 1], and the site loops bars 1-8 (from 1 bar
# in to 9 bars in; see `music` in src/pages/index.astro). Decoders differ in whether they skip
# the AAC encoder's ~21 ms of padding at the start, which shifts the file slightly; with a bar
# of the loop's own audio on each side, any small shift still lands on a clean 8-bar cycle.
#
# BPM and BARS must match the track (and the loop points in index.astro).
set -eu
BPM=${BPM:-132}
BARS=${BARS:-8}
RATE=48000

# Sample counts for one bar and for the whole loop, rounded.
bar=$(awk "BEGIN { printf \"%d\", $RATE * 240 / $BPM + 0.5 }")
loop=$(awk "BEGIN { printf \"%d\", $RATE * 240 / $BPM * $BARS + 0.5 }")
last=$((loop - bar))

ffmpeg -v error -y -i "$1" -ar "$RATE" -filter_complex "
  [0]asplit=3[x][y][z];
  [x]atrim=start_sample=$last:end_sample=$loop,asetpts=N/SR/TB[pre];
  [y]atrim=end_sample=$loop,asetpts=N/SR/TB[body];
  [z]atrim=end_sample=$bar,asetpts=N/SR/TB[post];
  [pre][body][post]concat=n=3:v=0:a=1" \
  -c:a aac -b:a 160k -movflags +faststart "$2"
