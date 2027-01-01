"""Assemble "The Prescription" from 8 Flow clips: captions, crossfades, end card.

Usage: python video/assemble.py <takes_dir> <logo.png> <out.mp4> [music.wav]
Takes are named by their Flow id (<id>.mp4); SHOTS picks and trims them.
"""
import json
import subprocess
import sys
import tempfile
import textwrap
from pathlib import Path

FFMPEG = r"C:\ProgramData\chocolatey\bin\ffmpeg.exe"
FFPROBE = r"C:\ProgramData\chocolatey\bin\ffprobe.exe"
FONT = "C\\:/Windows/Fonts/georgia.ttf"
FONT_I = "C\\:/Windows/Fonts/georgiai.ttf"
W, H, FPS = 1080, 1920, 24
XF = 0.6  # crossfade seconds
END = 6.0  # end card seconds

HL = "Holt-Lunstad et al., PLoS Medicine, 2010"
# (take id, max seconds or None, caption or None, source or None)
SHOTS = [
    ("28c17e4f", None, "Scientists studied 308,849 people to learn what keeps us alive.", HL),
    ("8bab1d53", None, "His blood pressure kept climbing.", None),
    ("27ecc64f", None, "The answer wasn't a pill.", None),
    ("25392704", None, "Loneliness harms the body as much as smoking.", HL),
    ("78b2dc61", 4.0, None, None),
    ("742e52b8", None, "Love found a way in.", None),
    ("aa271683", None, "Laughter and company calm stress in the body.", None),
    ("927194d8", None, "A loved one's touch calms the brain's response to fear.", "Coan et al., Psychological Science, 2006"),
    ("bfbb4804", None, "People with strong relationships have 50% better odds of survival.", HL),
    ("d1f7d374", None, "It's a prescription anyone can fill.", None),
    ("733c2d64", None, "Love is medicine.", None),
]
# One grade across every take so the shots read as one film.
GRADE = "eq=saturation=0.9:contrast=1.04:gamma=0.98,colorbalance=rm=0.03:bm=-0.03"
END_LINES = [
    ("\u201cAnd now these three remain: faith, hope and love.", FONT_I, 42, 0.66),
    ("But the greatest of these is love.\u201d", FONT_I, 42, 0.66 + 0.035),
    ("1 Corinthians 13:13", FONT, 38, 0.66 + 0.09),
    ("Science confirms what faith has long taught.", FONT, 40, 0.83),
]


def duration(p):
    out = subprocess.run([FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "json", str(p)],
                         capture_output=True, text=True, check=True).stdout
    return float(json.loads(out)["format"]["duration"])


def has_audio(p):
    out = subprocess.run([FFPROBE, "-v", "error", "-select_streams", "a", "-show_entries", "stream=index",
                          "-of", "csv=p=0", str(p)], capture_output=True, text=True, check=True).stdout
    return bool(out.strip())


def textfile(tmp, name, text):
    f = Path(tmp) / name
    f.write_text(text, encoding="utf-8")
    return str(f).replace("\\", "/").replace(":", "\\:")


def caption_filters(tmp, i, text, source, dur):
    if not text:
        return []
    lines = textwrap.wrap(text, 24)
    # Rewrap to even line lengths so no line is left with a single word.
    w = -(-len(text) // len(lines))
    while len(textwrap.wrap(text, w)) > len(lines):
        w += 1
    lines = textwrap.wrap(text, w)
    t0, t1 = 0.7, dur - XF
    alpha = f"if(lt(t,{t0}),0,if(lt(t,{t0 + 0.5}),(t-{t0})/0.5,if(lt(t,{t1 - 0.4}),1,max(0,({t1}-t)/0.4))))"
    fs, lh = 64, 82
    top = int(H * 0.68) - (len(lines) * lh) // 2
    out = []
    for j, line in enumerate(lines):
        tf = textfile(tmp, f"c{i}_{j}.txt", line)
        out.append(f"drawtext=fontfile='{FONT}':textfile='{tf}':expansion=none:fontsize={fs}:fontcolor=white:borderw=3:bordercolor=black@0.55:"
                   f"shadowcolor=black@0.75:shadowx=3:shadowy=3:x=(w-tw)/2:y={top + j * lh}:alpha='{alpha}'")
    if source:
        tf = textfile(tmp, f"s{i}.txt", source)
        out.append(f"drawtext=fontfile='{FONT_I}':textfile='{tf}':fontsize=30:fontcolor=white@0.85:"
                   f"shadowcolor=black@0.7:shadowx=2:shadowy=2:x=(w-tw)/2:y={top + len(lines) * lh + 18}:alpha='{alpha}'")
    return out


def main():
    takes_dir, logo, out = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
    music = sys.argv[4] if len(sys.argv) > 4 else None
    clips = [takes_dir / f"{take}.mp4" for take, *_ in SHOTS]
    durs = [min(duration(c), cap or 1e9) for c, (_, cap, *_) in zip(clips, SHOTS)]
    n = len(clips)
    tmp = tempfile.mkdtemp()

    args = [FFMPEG, "-y"]
    for c in clips:
        args += ["-i", str(c)]
    args += ["-loop", "1", "-t", str(END), "-i", logo]
    if music:
        args += ["-i", music]

    fc = []
    # Grade + caption each shot; a soft vignette ties the shots together.
    for i, (c, d) in enumerate(zip(clips, durs)):
        cap = "".join("," + f for f in caption_filters(tmp, i, *SHOTS[i][2:], d))
        fc.append(f"[{i}:v]trim=0:{d},setpts=PTS-STARTPTS,"
                  f"scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},fps={FPS},"
                  f"setsar=1,{GRADE},vignette=PI/5,format=yuv420p{cap}[v{i}]")
        if has_audio(c):
            fc.append(f"[{i}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:{d},asetpts=N/SR/TB[a{i}]")
        else:
            fc.append(f"anullsrc=r=48000:cl=stereo,atrim=0:{d}[a{i}]")

    # End card: maroon field, logo, verse.
    fc.append(f"color=c=0x2a0a0c:s={W}x{H}:r={FPS}:d={END}[bg]")
    fc.append(f"[{n}:v]fps={FPS},scale=640:-1,format=rgba,fade=t=in:d=0.8:alpha=1[logo]")
    ec = [f"[bg][logo]overlay=(W-w)/2:H*0.17:shortest=1,format=yuv420p"]
    for k, (txt, font, fs, y) in enumerate(END_LINES):
        tf = textfile(tmp, f"e{k}.txt", txt)
        color = "0xf3d27a" if k < 3 else "white"
        ec.append(f"drawtext=fontfile='{font}':textfile='{tf}':fontsize={fs}:fontcolor={color}:"
                  f"x=(w-tw)/2:y=h*{y}:alpha='min(1,max(0,(t-{0.8 + 0.4 * k})/0.6))'")
    fc.append(",".join(ec) + ",setsar=1[vend]")
    fc.append(f"anullsrc=r=48000:cl=stereo,atrim=0:{END}[aend]")

    # Crossfade chain.
    vids = [f"v{i}" for i in range(n)] + ["vend"]
    auds = [f"a{i}" for i in range(n)] + ["aend"]
    all_durs = durs + [END]
    cur_v, cur_a, acc = vids[0], auds[0], all_durs[0]
    for k in range(1, len(vids)):
        off = acc - XF
        trans = "fadeblack" if k == len(vids) - 1 else "fade"
        fc.append(f"[{cur_v}][{vids[k]}]xfade=transition={trans}:duration={XF}:offset={off:.3f}[xv{k}]")
        fc.append(f"[{cur_a}][{auds[k]}]acrossfade=d={XF}[xa{k}]")
        cur_v, cur_a = f"xv{k}", f"xa{k}"
        acc = off + all_durs[k]
    total = acc

    if music:
        mi = n + 1
        fc.append(f"[{cur_a}]volume=0.45[amb]")
        fc.append(f"[{mi}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:{total},"
                  f"afade=t=in:d=1.5,afade=t=out:st={total - 3}:d=3,volume=0.8[mus]")
        fc.append("[amb][mus]amix=inputs=2:normalize=0[aout]")
    else:
        fc.append(f"[{cur_a}]afade=t=out:st={total - 3}:d=3[aout]")

    args += ["-filter_complex", ";".join(fc), "-map", f"[{cur_v}]", "-map", "[aout]",
             "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p",
             "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", f"{total:.3f}", out]
    # Argument list, no shell: paths come from the person running the script.
    subprocess.run(args, check=True)  # nosemgrep: python.lang.security.audit.dangerous-subprocess-use-audit, python.lang.security.audit.dangerous-subprocess-use-tainted-env-args
    print(f"wrote {out} ({total:.1f}s)")


if __name__ == "__main__":
    main()
