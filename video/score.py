"""Synthesize the original score for "The Prescription": piano + pad, 60 bpm.

Usage: python video/score.py <out.wav>
Arc: lonely minor (0-24s), pad enters at the knock (24s), melody at the heart drawing (32s),
plagal "amen" (F -> C) under the end card. Pure stdlib, no samples, no licensing.
"""
import array
import math
import sys
import wave

SR = 32000
LEN = 86.0
N = int(SR * LEN)

NOTE = {"C": 0, "C#": 1, "D": 2, "D#": 3, "E": 4, "F": 5, "F#": 6, "G": 7, "G#": 8, "A": 9, "A#": 10, "B": 11}


def freq(name):
    pitch, octave = name[:-1], int(name[-1])
    return 440.0 * 2 ** ((NOTE[pitch] + 12 * (octave + 1) - 69) / 12)


# (start beat, bass, arpeggio notes) -- one chord per 4 seconds, timed to the 11-shot cut:
# knock ~22s, drawing ~31s, end card ~77s.
CHORDS = [
    (0, "A2", ["E3", "A3", "C4", "E4"]), (4, "F2", ["C3", "F3", "A3", "C4"]),
    (8, "C3", ["G3", "C4", "E4", "G4"]), (12, "G2", ["D3", "G3", "B3", "D4"]),
    (16, "A2", ["E3", "A3", "C4", "E4"]), (20, "F2", ["C3", "F3", "A3", "C4"]),
    (24, "A2", ["E3", "A3", "C4", "E4"]), (28, "F2", ["C3", "F3", "A3", "C4"]),
    (32, "D3", ["A3", "D4", "F4", "A4"]), (36, "E2", ["B2", "E3", "G#3", "B3"]),
    (40, "F2", ["C3", "F3", "A3", "C4"]), (44, "C3", ["G3", "C4", "E4", "G4"]),
    (48, "G2", ["D3", "G3", "B3", "D4"]), (52, "A2", ["E3", "A3", "C4", "E4"]),
    (56, "F2", ["C3", "F3", "A3", "C4"]), (60, "C3", ["G3", "C4", "E4", "G4"]),
    (64, "G2", ["D3", "G3", "B3", "D4"]), (68, "A2", ["E3", "A3", "C4", "E4"]),
    (72, "F2", ["C3", "F3", "A3", "C4"]), (76, "C3", ["G3", "C4", "E4", "G4"]),
    (80, "F2", ["C3", "F3", "A3", "C4"]), (82, "C2", ["G3", "C4", "E4", "G4"]),
]
MELODY = [
    (32, "A4", 2), (34, "F4", 2), (36, "G#4", 2), (38, "B4", 2), (40, "C5", 2), (42, "A4", 2),
    (44, "G4", 2), (46, "E4", 2), (48, "D5", 2), (50, "B4", 2), (52, "C5", 2), (54, "E5", 2),
    (56, "F5", 2), (58, "C5", 2), (60, "E5", 2), (62, "G4", 2), (64, "D5", 2), (66, "B4", 2),
    (68, "C5", 2), (70, "A4", 2), (72, "A4", 2), (74, "C5", 2), (76, "C5", 4), (80, "A4", 2), (82, "C5", 5),
]
LONELY, PAD_IN, AMEN, LAST = 24, 24, 80, 82

buf = array.array("d", bytes(8 * N))


def piano(t0, f, vel, dur=4.5):
    start, n = int(t0 * SR), int(dur * SR)
    harm = [(1, 1.0), (2, 0.42), (3, 0.2), (4, 0.09), (5, 0.04)]
    w = [2 * math.pi * f * k * (1 + 0.0004 * k * k) / SR for k, _ in harm]
    for i in range(min(n, N - start)):
        t = i / SR
        env = min(1.0, t / 0.006) * math.exp(-t * 1.1)
        s = 0.0
        for (k, a), wk in zip(harm, w):
            s += a * math.exp(-t * 0.5 * k) * math.sin(wk * i)
        buf[start + i] += vel * env * s


def pad(t0, f, vel, dur):
    start, n = int(t0 * SR), int((dur + 1.5) * SR)
    w1, w2 = 2 * math.pi * f / SR, 2 * math.pi * f * 1.003 / SR
    for i in range(min(n, N - start)):
        t = i / SR
        env = min(1.0, t / 1.5) * (1.0 if t < dur else max(0.0, 1 - (t - dur) / 1.5))
        buf[start + i] += vel * env * (math.sin(w1 * i) + 0.6 * math.sin(w2 * i))


for beat, bass, arp in CHORDS:
    lonely = beat < LONELY
    v = 0.16 if lonely else 0.22
    piano(beat, freq(bass), v * 1.2, 5)
    step = 1.0 if beat < LAST else 0.35
    for j, note in enumerate(arp):
        piano(beat + j * step, freq(note), v * (0.8 if j else 1.0))
    if beat >= PAD_IN:
        hold = 2 if beat == AMEN else (5 if beat == LAST else 4)
        for note in arp[1:3]:
            pad(beat, freq(note), 0.035, hold)

for beat, note, d in MELODY:
    piano(beat, freq(note), 0.3, max(d + 1.5, 3.5))

# Schroeder reverb: parallel combs then series allpasses.
dry = buf
wet = array.array("d", bytes(8 * N))
for d, g in ((1557, 0.82), (1617, 0.81), (1491, 0.83), (1422, 0.84)):
    line = array.array("d", bytes(8 * N))
    for i in range(N):
        line[i] = dry[i] + (g * line[i - d] if i >= d else 0.0)
        wet[i] += line[i] * 0.25
for d, g in ((225, 0.5), (556, 0.5)):
    out = array.array("d", bytes(8 * N))
    for i in range(N):
        x = wet[i]
        y_d = out[i - d] if i >= d else 0.0
        x_d = wet[i - d] if i >= d else 0.0
        out[i] = -g * x + x_d + g * y_d
    wet = out

mix = [dry[i] * 0.75 + wet[i] * 0.35 for i in range(N)]
peak = max(abs(s) for s in mix) or 1.0
scale = 0.7 / peak
fade = int(3 * SR)
offset = int(0.012 * SR)  # tiny right-channel delay for width
frames = array.array("h")
for i in range(N):
    g = scale * min(1.0, (N - i) / fade)
    left = mix[i] * g
    right = (mix[i - offset] if i >= offset else 0.0) * g
    frames.append(int(max(-1, min(1, left)) * 32767))
    frames.append(int(max(-1, min(1, right)) * 32767))

with wave.open(sys.argv[1], "wb") as f:
    f.setnchannels(2)
    f.setsampwidth(2)
    f.setframerate(SR)
    f.writeframes(frames.tobytes())
print("wrote", sys.argv[1])
