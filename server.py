#!/usr/bin/env python3
"""Web studio backend for the blender-motion-graphics Antigravity skill."""
import asyncio
import json
import logging
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Dict, List, Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

APP_DIR = Path(__file__).resolve().parent
STATIC_DIR = APP_DIR / "static"
IS_VERCEL = bool(os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"))

def _pick_writable_dir(preferred: Path, fallback: Path) -> Path:
    if not IS_VERCEL:
        try:
            preferred.mkdir(parents=True, exist_ok=True)
            probe = preferred / ".write_test"
            probe.write_text("ok", encoding="utf-8")
            probe.unlink(missing_ok=True)
            return preferred
        except OSError:
            pass
    fallback.mkdir(parents=True, exist_ok=True)
    return fallback

LOG_DIR = _pick_writable_dir(APP_DIR / "logs", Path(tempfile.gettempdir()) / "blender-studio-logs")

SKILL_DIR = Path(
    os.environ.get("SKILL_DIR")
    or (str(APP_DIR / "skill") if (APP_DIR / "skill").exists() else "/home/antigravity/.agents/skills/blender-motion-graphics")
)
SHOWCASE_DIR = Path(
    os.environ.get("SHOWCASE_DIR")
    or (str(APP_DIR / "showcase") if (APP_DIR / "showcase").exists() else "/home/antigravity/blender-motion-graphics/showcase")
)

if os.environ.get("FILMS_DIR"):
    FILMS_DIR = Path(os.environ["FILMS_DIR"])
    FILMS_DIR.mkdir(parents=True, exist_ok=True)
elif not IS_VERCEL and Path("/home/antigravity/films").exists():
    FILMS_DIR = Path("/home/antigravity/films")
else:
    FILMS_DIR = _pick_writable_dir(APP_DIR / "films", Path(tempfile.gettempdir()) / "films")

# Seed starter film(s) into /tmp/films on ephemeral cloud containers when empty
_bundled_films = APP_DIR / "films"
if FILMS_DIR != _bundled_films and _bundled_films.exists():
    try:
        if not any(FILMS_DIR.iterdir()):
            for src in _bundled_films.iterdir():
                if src.is_dir():
                    shutil.copytree(src, FILMS_DIR / src.name, dirs_exist_ok=True)
    except OSError:
        pass

_handlers: List[logging.Handler] = [logging.StreamHandler(sys.stdout)]
try:
    _handlers.insert(0, logging.FileHandler(LOG_DIR / "server.log", encoding="utf-8"))
except OSError:
    pass

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    handlers=_handlers,
)
log = logging.getLogger("blender-studio")
SERVER_START_TIME = time.time()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    log.info("Blender Motion Studio starting (pid=%s, films_dir=%s, skill_dir=%s)", os.getpid(), FILMS_DIR, SKILL_DIR)
    yield
    log.info("Blender Motion Studio shutting down (pid=%s)", os.getpid())


app = FastAPI(title="Blender Motion Studio", version="2.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

JOBS: Dict[str, Dict] = {}
JOB_PROCS: Dict[str, asyncio.subprocess.Process] = {}
ANSI_RE = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
ERROR_LINE_RE = re.compile(r"(Traceback \(most recent call last\)|RuntimeError:|SyntaxError:|NameError:|ImportError:|ModuleNotFoundError:|Error:\s+.+)")

SHOWCASE_META = [
    {
        "id": "pins",
        "title": "Eye of Pins",
        "idea": "A wall turns out to be looking at you",
        "hook": "A gaze is hard to ignore; the blink comes when you have relaxed",
        "technique": "22,000 pins in one mesh, height & color computed with numpy per frame",
    },
    {
        "id": "sand",
        "title": "Sounding Sand",
        "idea": "A voice draws",
        "hook": "Order out of a mess, four times",
        "technique": "Chladni plate patterns; final state solved first for a seamless loop",
    },
    {
        "id": "globe",
        "title": "Recursive Globe",
        "idea": "A room that contains itself",
        "hook": "A size the eye gets wrong, and no place to stop",
        "technique": "Infinite zoom toward a fixed point shrinking by an equal ratio per frame",
    },
    {
        "id": "silk",
        "title": "Unseen Silk",
        "idea": "Nobody was inside",
        "hook": "An impossible thing, lit like an ordinary one",
        "technique": "Cloth solved once against an invisible body, cached and played back",
    },
    {
        "id": "watch",
        "title": "Mechanical Watch",
        "idea": "Loose parts find their places",
        "hook": "A small pleasure each time one lands",
        "technique": "True gear train: tooth counts, angular speeds, and contact radii agree",
    },
    {
        "id": "neon",
        "title": "Neon Puddle",
        "idea": "The word is seen first in the water",
        "hook": "A question, then its answer",
        "technique": "Wave rings in water; neon tubes that strike, stutter, and hum",
    },
    {
        "id": "paper",
        "title": "Paper Whale",
        "idea": "A whale made by hand",
        "hook": "Warmth, and the flaws of a hand",
        "technique": "Flat cutout bent along its jump arc; rendered on twos (2 frames per pose)",
    },
    {
        "id": "flat",
        "title": "One Dot",
        "idea": "One dot becomes everything",
        "hook": "Constant change, always on the beat",
        "technique": "Snap departures and soft landings; radial delays from center distance",
    },
]


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    log.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": f"Internal server error: {exc}"})


def clean_log(raw: str) -> str:
    s = ANSI_RE.sub("", raw)
    lines = []
    for line in s.split("\n"):
        if "\r" in line:
            parts = [p for p in line.split("\r") if p.strip()]
            if parts:
                lines.append(parts[-1])
        else:
            lines.append(line)
    out = []
    for ln in lines:
        if ln.lstrip().startswith("[") and "%" in ln and out and out[-1].lstrip().startswith("[") and "%" in out[-1]:
            out[-1] = ln
        else:
            out.append(ln)
    return "\n".join(out)[-8000:]


def extract_error_summary(text: str) -> str:
    lines = [l for l in text.splitlines() if l.strip()]
    for i, l in enumerate(lines):
        if "Traceback (most recent call last)" in l:
            return "\n".join(lines[i : i + 12])[-1200:]
    err_lines = [l for l in lines if ERROR_LINE_RE.search(l)]
    if err_lines:
        return "\n".join(err_lines[-6:])[-1200:]
    return "\n".join(lines[-8:])[-1200:]


def safe_film_dir(name: str) -> Path:
    if not re.fullmatch(r"[\w.-]+", name):
        raise HTTPException(status_code=400, detail="Invalid film project name")
    p = (FILMS_DIR / name).resolve()
    if p.parent != FILMS_DIR.resolve():
        raise HTTPException(status_code=400, detail="Invalid film path")
    if not p.exists():
        raise HTTPException(status_code=404, detail=f"Film '{name}' not found")
    return p


def safe_subpath(base: Path, rel: str) -> Path:
    target = (base / rel).resolve()
    if not str(target).startswith(str(base.resolve()) + os.sep) and target != base.resolve():
        raise HTTPException(status_code=400, detail="Invalid relative file path")
    return target


def find_blender_bin() -> Optional[str]:
    import glob as _glob
    tries = [
        os.environ.get("BLENDER"),
        shutil.which("blender"),
        "/usr/local/bin/blender",
        "/Applications/Blender.app/Contents/MacOS/Blender",
        os.path.expanduser("~/Applications/Blender.app/Contents/MacOS/Blender"),
        "/snap/bin/blender",
        "/usr/bin/blender",
        "/var/lib/flatpak/exports/bin/org.blender.Blender",
    ]
    tries += sorted(_glob.glob("C:/Program Files/Blender Foundation/Blender */blender.exe"), reverse=True)
    return next((t for t in tries if t and os.path.exists(t)), None)


def probe_media(path: Path) -> Optional[Dict]:
    if not path.is_file() or not shutil.which("ffprobe"):
        return None
    try:
        r = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration,size,bit_rate",
                "-show_entries",
                "stream=codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate,sample_rate,channels",
                "-of",
                "json",
                str(path),
            ],
            capture_output=True,
            text=True,
            timeout=15,
        )
        if r.returncode != 0:
            return {"valid": False, "error": r.stderr.strip() or "ffprobe failed"}
        info = json.loads(r.stdout or "{}")
        streams = info.get("streams", [])
        fmt = info.get("format", {})
        v = next((s for s in streams if s.get("codec_type") == "video"), None)
        a = next((s for s in streams if s.get("codec_type") == "audio"), None)
        fps = None
        if v and v.get("r_frame_rate") and "/" in str(v["r_frame_rate"]):
            num, den = map(int, v["r_frame_rate"].split("/"))
            fps = round(num / den, 3) if den else None
        return {
            "valid": bool(v or a),
            "duration_s": round(float(fmt["duration"]), 2) if fmt.get("duration") else None,
            "size_bytes": int(fmt["size"]) if fmt.get("size") else path.stat().st_size,
            "width": v.get("width") if v else None,
            "height": v.get("height") if v else None,
            "actual_res": f"{v['width']}x{v['height']}" if v and v.get("width") and v.get("height") else None,
            "fps": fps,
            "video_codec": v.get("codec_name") if v else None,
            "audio_codec": a.get("codec_name") if a else None,
            "sample_rate": int(a["sample_rate"]) if a and a.get("sample_rate") else None,
            "channels": a.get("channels") if a else None,
        }
    except Exception as e:
        return {"valid": False, "error": str(e)}


def run_sync(cmd: List[str], cwd: Optional[Path] = None, env_extra: Optional[Dict[str, str]] = None, timeout: int = 120):
    env = os.environ.copy()
    env["SKILL"] = str(SKILL_DIR)
    env["KIT"] = str(SKILL_DIR / "blender")
    if env_extra:
        env.update(env_extra)
    t0 = time.time()
    try:
        r = subprocess.run(
            cmd,
            cwd=str(cwd) if cwd else None,
            env=env,
            capture_output=True,
            text=True,
            errors="replace",
            timeout=timeout,
        )
        return {
            "returncode": r.returncode,
            "stdout": r.stdout,
            "stderr": r.stderr,
            "duration_s": round(time.time() - t0, 2),
        }
    except subprocess.TimeoutExpired as e:
        return {
            "returncode": -1,
            "stdout": (e.stdout or "") if isinstance(e.stdout, str) else "",
            "stderr": f"Command timed out after {timeout}s",
            "duration_s": round(time.time() - t0, 2),
        }
    except OSError as e:
        return {
            "returncode": -1,
            "stdout": "",
            "stderr": str(e),
            "duration_s": round(time.time() - t0, 2),
        }


async def run_async_isolated(
    cmd: List[str],
    cwd: Path,
    env_extra: Optional[Dict[str, str]] = None,
    timeout: int = 180,
):
    env = os.environ.copy()
    env["SKILL"] = str(SKILL_DIR)
    env["KIT"] = str(SKILL_DIR / "blender")
    env["PYTHONUNBUFFERED"] = "1"
    if env_extra:
        env.update(env_extra)
    t0 = time.time()
    kwargs = {"start_new_session": True} if os.name != "nt" else {}
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        cwd=str(cwd),
        env=env,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
        **kwargs,
    )
    try:
        out_bytes, _ = await asyncio.wait_for(proc.communicate(), timeout=timeout)
        out_text = (out_bytes or b"").decode("utf-8", errors="replace")
        return {
            "returncode": proc.returncode,
            "output": out_text,
            "duration_s": round(time.time() - t0, 2),
        }
    except asyncio.TimeoutError:
        try:
            if os.name != "nt":
                os.killpg(proc.pid, signal.SIGKILL)
            else:
                proc.kill()
        except ProcessLookupError:
            pass
        await proc.wait()
        return {
            "returncode": -1,
            "output": f"Timed out after {timeout}s",
            "duration_s": round(time.time() - t0, 2),
        }


def launch_job(label: str, cmd: List[str], cwd: Path, env_extra: Optional[Dict[str, str]] = None) -> str:
    job_id = uuid.uuid4().hex[:10]
    log_path = LOG_DIR / f"{job_id}.log"
    env = os.environ.copy()
    env["SKILL"] = str(SKILL_DIR)
    env["KIT"] = str(SKILL_DIR / "blender")
    env["FILM"] = str(cwd)
    env["PYTHONUNBUFFERED"] = "1"
    env.setdefault("LIMIT", "3600")
    if env_extra:
        env.update(env_extra)

    JOBS[job_id] = {
        "id": job_id,
        "label": label,
        "cwd": str(cwd),
        "cmd": " ".join(cmd),
        "status": "running",
        "returncode": None,
        "started_at": time.time(),
        "finished_at": None,
        "log_path": str(log_path),
    }
    log.info("Launching job %s: %s (cwd=%s)", job_id, label, cwd)

    async def _runner():
        kwargs = {"start_new_session": True} if os.name != "nt" else {}
        with open(log_path, "w", encoding="utf-8") as lf:
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                cwd=str(cwd),
                env=env,
                stdout=lf,
                stderr=asyncio.subprocess.STDOUT,
                **kwargs,
            )
            JOB_PROCS[job_id] = proc
            rc = await proc.wait()
            JOB_PROCS.pop(job_id, None)
        if JOBS[job_id]["status"] != "stopped":
            JOBS[job_id]["status"] = "done" if rc == 0 else "failed"
        JOBS[job_id]["returncode"] = rc
        JOBS[job_id]["finished_at"] = time.time()
        log.info("Job %s finished: status=%s rc=%s", job_id, JOBS[job_id]["status"], rc)

    asyncio.create_task(_runner())
    return job_id


class CreateFilmReq(BaseModel):
    name: str
    idea: str = ""
    size: str = "1920x1080"
    duration_note: str = "30s"
    language: str = "Thai"


class SaveFileReq(BaseModel):
    path: str
    content: str


class CreateSceneReq(BaseModel):
    shot: str


class StillReq(BaseModel):
    shot: str = "open"
    frames: str = "1,45,90"
    res: str = "640x360"
    spp: int = 8
    engine: str = "cycles"


class RenderReq(BaseModel):
    action: str
    target: str = "small"
    engine: str = "cycles"
    spp: str = "8"
    res: str = ""
    shots: List[str] = []


@app.get("/", response_class=HTMLResponse)
def index():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/health")
def api_health():
    active = sum(1 for j in JOBS.values() if j["status"] == "running")
    has_blender = bool(find_blender_bin())
    has_ffmpeg = bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))
    return {
        "status": "ok",
        "pid": os.getpid(),
        "uptime_s": round(time.time() - SERVER_START_TIME, 1),
        "active_jobs": active,
        "has_blender": has_blender,
        "blender_found": has_blender,
        "ffmpeg_found": has_ffmpeg,
        "cloud_mode": not has_blender,
        "vercel": IS_VERCEL,
        "films_dir": str(FILMS_DIR),
    }


@app.get("/api/doctor")
def api_doctor(verify: int = 0):
    blender_bin = find_blender_bin()
    if not blender_bin:
        return {
            "ready": True,
            "cloud_mode": True,
            "has_blender": False,
            "verified_mode": True,
            "recommended_engine": "cycles",
            "checks": [
                {
                    "name": "Web 3D Studio (Browser)",
                    "state": "ok",
                    "found": True,
                    "verified": True,
                    "text": "พร้อมใช้งานบนเบราว์เซอร์ทันที (Three.js + WebGL2 + WebAudio + MediaRecorder .webm)",
                },
                {
                    "name": "Showcase & Script Workbench",
                    "state": "ok",
                    "found": True,
                    "verified": True,
                    "text": "เปิดดูคลิป 8 สไตล์และแก้ไข truth.md / cut.py / scene.py ได้บนคลาวด์",
                },
                {
                    "name": "Local Blender 5.0+",
                    "state": "note",
                    "found": False,
                    "verified": None,
                    "text": "ไม่ได้ติดตั้งบนเซิร์ฟเวอร์คลาวด์ (ใช้โหมด Web 3D บนเบราว์เซอร์แทนได้ทันที)",
                    "fix": "หากต้องการเรนเดอร์ Cycles/EEVEE ความละเอียดสูง ให้รัน ./start.sh หรือ start.bat บนเครื่องของคุณ",
                },
            ],
        }

    args = [sys.executable, str(SKILL_DIR / "scripts" / "doctor.py"), "--json"]
    has_gpu = sys.platform in ("darwin", "win32") or os.path.exists("/dev/dri")
    rec_engine = "eevee" if has_gpu else "cycles"
    if verify:
        args.append("--draw")
    res = run_sync(args, cwd=SKILL_DIR, env_extra={"ENGINE": rec_engine}, timeout=120 if verify else 30)
    try:
        data = json.loads(res["stdout"])
    except Exception:
        data = {"ready": False, "checks": [], "error": res["stdout"] + res["stderr"]}

    checks = data.get("checks", [])
    for c in checks:
        c["found"] = c.get("state") in ("ok", "note")
        if c.get("name") == "A test picture":
            c["verified"] = c.get("state") == "ok"
        elif c.get("name") == "ffmpeg":
            c["verified"] = None

    if verify and shutil.which("ffmpeg") and shutil.which("ffprobe"):
        with tempfile.TemporaryDirectory(prefix="ffprobe-check-") as td:
            wav_p = Path(td) / "tone.wav"
            gen = run_sync(
                ["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.2", str(wav_p)],
                timeout=15,
            )
            info = probe_media(wav_p) if gen["returncode"] == 0 else None
            ff_ok = bool(info and info.get("valid") and info.get("sample_rate"))
            for c in checks:
                if c.get("name") == "ffmpeg":
                    c["verified"] = ff_ok
                    if ff_ok:
                        c["text"] = f"{c['text']} (ffprobe ตรวจเสียงทดสอบสำเร็จ: {info['sample_rate']} Hz)"
                    else:
                        c["state"] = "missing"
                        c["text"] = "พบไฟล์ ffmpeg แต่ทดสอบเสียงด้วย ffprobe ไม่ผ่าน"

    data["cloud_mode"] = False
    data["has_blender"] = True
    data["verified_mode"] = bool(verify)
    data["recommended_engine"] = rec_engine
    return data


@app.get("/api/memory")
def api_memory():
    res = run_sync([sys.executable, str(SKILL_DIR / "scripts" / "film_memory.py"), "spent"], cwd=SKILL_DIR, timeout=20)
    mem_file = SKILL_DIR / "memory" / "films.json"
    films_raw = []
    if mem_file.exists():
        try:
            loaded = json.loads(mem_file.read_text(encoding="utf-8"))
            films_raw = loaded.get("films", loaded) if isinstance(loaded, dict) else loaded
        except Exception:
            films_raw = []
    spent_text = res["stdout"].strip()
    if res["returncode"] != 0 or not spent_text:
        spent_text = (
            "The eight showcase ideas are spent for everybody: an eye of pins, sand that draws a voice, "
            "a room in a globe, a sheet with nobody in it, a watch falling together, a neon word in a puddle, "
            "a paper whale, one dot.\n"
            + ("No film of your own yet: everything else is open." if not films_raw else f"{len(films_raw)} recorded film(s) in memory.")
        )
    return {"spent_text": spent_text, "films": films_raw}


@app.get("/api/showcase")
def api_showcase():
    items = []
    for meta in SHOWCASE_META:
        sid = meta["id"]
        scene_file = SHOWCASE_DIR / sid / "scene.py"
        mp4_file = SHOWCASE_DIR / f"{sid}.mp4"
        webp_file = SHOWCASE_DIR / f"{sid}.webp"
        items.append({
            **meta,
            "video_url": f"/showcase-media/{sid}.mp4" if mp4_file.exists() else None,
            "thumb_url": f"/showcase-media/{sid}.webp" if webp_file.exists() else None,
            "scene_code": scene_file.read_text(encoding="utf-8", errors="replace") if scene_file.exists() else "",
        })
    banner_scene = SHOWCASE_DIR / "banner" / "scene.py"
    return {
        "items": items,
        "banner": {
            "id": "banner",
            "title": "TEXT / FILM Dual-Axis Blocks",
            "thumb_url": "/showcase-media/banner.webp" if (SHOWCASE_DIR / "banner.webp").exists() else None,
            "avif_url": "/showcase-media/banner.avif" if (SHOWCASE_DIR / "banner.avif").exists() else None,
            "scene_code": banner_scene.read_text(encoding="utf-8", errors="replace") if banner_scene.exists() else "",
        },
    }


@app.get("/showcase-media/{rel_path:path}")
def serve_showcase_media(rel_path: str):
    target = safe_subpath(SHOWCASE_DIR, rel_path)
    if not target.is_file():
        raise HTTPException(status_code=404, detail="Media not found")
    return FileResponse(target)


@app.get("/api/films")
def list_films():
    films = []
    for entry in sorted(FILMS_DIR.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        if not entry.is_dir():
            continue
        cut_data = None
        cut_json = entry / "cut.json"
        if cut_json.exists():
            try:
                cut_data = json.loads(cut_json.read_text(encoding="utf-8"))
            except Exception:
                pass
        stills_count = len(list((entry / "stills").glob("*.png"))) if (entry / "stills").exists() else 0
        outputs = []
        if (entry / "out").exists():
            for size_dir in sorted((entry / "out").iterdir()):
                if size_dir.is_dir() and ((size_dir / "film.mov").exists() or (size_dir / "film.mp4").exists()):
                    outputs.append(size_dir.name)
        films.append({
            "name": entry.name,
            "path": str(entry),
            "mtime": int(entry.stat().st_mtime),
            "cut": cut_data,
            "stills_count": stills_count,
            "has_sound": (entry / "sound" / "film.wav").exists(),
            "outputs": outputs,
        })
    return {"films": films, "films_root": str(FILMS_DIR)}


@app.post("/api/films")
def create_film(req: CreateFilmReq):
    name = req.name.strip()
    if not re.fullmatch(r"[\w.-]+", name):
        raise HTTPException(status_code=400, detail="Use only letters, digits, dots, underscores, or hyphens for film name")
    target = FILMS_DIR / name
    if target.exists():
        raise HTTPException(status_code=409, detail=f"Film '{name}' already exists")

    res = run_sync(
        [sys.executable, str(SKILL_DIR / "scripts" / "new_film.py"), name, "--where", str(FILMS_DIR)],
        cwd=SKILL_DIR,
        timeout=30,
    )
    if res["returncode"] != 0:
        raise HTTPException(status_code=500, detail=res["stdout"] + res["stderr"])

    if req.size == "1080x1920":
        cut_py = target / "cut.py"
        if cut_py.exists():
            txt = cut_py.read_text(encoding="utf-8")
            txt = txt.replace("size='1920x1080'", "size='1080x1920'")
            cut_py.write_text(txt, encoding="utf-8")

    if req.idea.strip():
        truth_p = target / "truth.md"
        notes_p = target / "notes.md"
        if truth_p.exists():
            t_txt = truth_p.read_text(encoding="utf-8")
            t_txt += f"\n\n## Initial Brief\n- **One-sentence idea:** {req.idea.strip()}\n- **Target shape:** {req.size}, ~{req.duration_note}\n- **Language:** {req.language}\n"
            truth_p.write_text(t_txt, encoding="utf-8")
        notes_p.write_text(
            f"# Production Notes: {name}\n\n"
            f"- **Decided:** Format {req.size}, Target {req.duration_note}, Language {req.language}\n"
            f"- **Prompt / Idea:** {req.idea.strip()}\n"
            f"- **Open:** Fill 5 verifiable facts in truth.md -> generate 3 distinct ideas & hook stills -> build scenes -> score -> draft -> small -> full\n",
            encoding="utf-8",
        )

    run_sync([sys.executable, "cut.py"], cwd=target, timeout=20)
    run_sync([sys.executable, "sound/score.py"], cwd=target, timeout=30)

    return {"created": name, "path": str(target), "message": res["stdout"].strip()}


@app.get("/api/films/{name}")
def get_film(name: str):
    d = safe_film_dir(name)

    def read_opt(rel: str) -> str:
        p = d / rel
        return p.read_text(encoding="utf-8", errors="replace") if p.exists() else ""

    def json_opt(rel: str):
        p = d / rel
        if p.exists():
            try:
                return json.loads(p.read_text(encoding="utf-8"))
            except Exception:
                return None
        return None

    cut_data = json_opt("cut.json")
    target_res = cut_data.get("size") if isinstance(cut_data, dict) else None

    scenes = []
    if (d / "scenes").exists():
        for sf in sorted((d / "scenes").glob("*.py")):
            scenes.append({
                "name": sf.stem,
                "path": f"scenes/{sf.name}",
                "content": sf.read_text(encoding="utf-8", errors="replace"),
            })

    stills = []
    if (d / "stills").exists():
        for img in sorted((d / "stills").glob("*.png"), key=lambda x: x.stat().st_mtime, reverse=True):
            stills.append({
                "name": img.name,
                "url": f"/film-files/{name}/stills/{img.name}?t={int(img.stat().st_mtime)}",
            })

    outputs = []
    if (d / "out").exists():
        for size_dir in sorted((d / "out").iterdir()):
            if not size_dir.is_dir():
                continue
            mov = size_dir / "film.mov"
            mp4 = size_dir / "film.mp4"
            sheets = sorted(size_dir.glob("sheet-*.png")) + sorted(size_dir.glob("close-*.png"))
            probe_target = mp4 if mp4.exists() else (mov if mov.exists() else None)
            media_info = probe_media(probe_target) if probe_target else None
            actual_res = media_info.get("actual_res") if media_info else None
            res_mismatch = bool(actual_res and target_res and size_dir.name == "full" and actual_res != target_res)
            outputs.append({
                "size": size_dir.name,
                "video_url": f"/film-files/{name}/out/{size_dir.name}/film.mov?t={int(mov.stat().st_mtime)}" if mov.exists() else None,
                "mp4_url": f"/film-files/{name}/out/{size_dir.name}/film.mp4?t={int(mp4.stat().st_mtime)}" if mp4.exists() else None,
                "size_mb": round(probe_target.stat().st_size / 1e6, 2) if probe_target else None,
                "media_info": media_info,
                "target_res": target_res,
                "actual_res": actual_res,
                "res_mismatch": res_mismatch,
                "sheets": [
                    {"name": s.name, "url": f"/film-files/{name}/out/{size_dir.name}/{s.name}?t={int(s.stat().st_mtime)}"}
                    for s in sheets
                ],
            })

    wav = d / "sound" / "film.wav"
    sound_info = probe_media(wav) if wav.exists() else None
    return {
        "name": name,
        "path": str(d),
        "truth_md": read_opt("truth.md"),
        "brand_md": read_opt("brand.md"),
        "notes_md": read_opt("notes.md"),
        "cut_py": read_opt("cut.py"),
        "score_py": read_opt("sound/score.py"),
        "render_json": read_opt("render.json"),
        "look_txt": read_opt("look.txt"),
        "cut_json": cut_data,
        "timing_json": json_opt("timing.json"),
        "target_res": target_res,
        "scenes": scenes,
        "stills": stills,
        "outputs": outputs,
        "sound_url": f"/film-files/{name}/sound/film.wav?t={int(wav.stat().st_mtime)}" if wav.exists() else None,
        "sound_info": sound_info,
    }


@app.post("/api/films/{name}/verify")
async def verify_film(name: str):
    """Deep readiness check: distinguishes file presence vs actual Blender render & FFprobe audio check."""
    d = safe_film_dir(name)
    blender = find_blender_bin()
    has_gpu = sys.platform in ("darwin", "win32") or os.path.exists("/dev/dri")
    rec_engine = "eevee" if has_gpu else "cycles"

    scene_files = sorted((d / "scenes").glob("*.py")) if (d / "scenes").exists() else []
    scene_results = []
    for sf in scene_files:
        if sf.stem == "place":
            scene_results.append({
                "shot": sf.stem,
                "path": f"scenes/{sf.name}",
                "file_exists": True,
                "verified": None,
                "note": "ไฟล์ฉากหลัก (shared module)",
            })
            continue
        if not blender:
            scene_results.append({
                "shot": sf.stem,
                "path": f"scenes/{sf.name}",
                "file_exists": True,
                "verified": False,
                "error": "ไม่พบโปรแกรม Blender 5.0+",
            })
            continue
        with tempfile.TemporaryDirectory(prefix=f"verify-{sf.stem}-") as td:
            cmd = [
                blender,
                "-b",
                "--factory-startup",
                "--python-exit-code",
                "1",
                "--python",
                f"scenes/{sf.name}",
                "--",
                "stills",
                "1",
            ]
            r = await run_async_isolated(
                cmd,
                cwd=d,
                env_extra={
                    "FILM": str(d),
                    "OUT": td,
                    "RES": "160x90",
                    "SPP": "1",
                    "ENGINE": rec_engine,
                },
                timeout=90,
            )
            expected_png = Path(td) / f"{sf.stem}-0001.png"
            has_err = bool(ERROR_LINE_RE.search(r["output"]))
            ok = r["returncode"] == 0 and not has_err and expected_png.is_file() and expected_png.stat().st_size > 0
            scene_results.append({
                "shot": sf.stem,
                "path": f"scenes/{sf.name}",
                "file_exists": True,
                "verified": ok,
                "duration_s": r["duration_s"],
                "error": None if ok else extract_error_summary(r["output"] or "ไม่ได้ไฟล์ภาพทดสอบออกมา"),
            })

    wav = d / "sound" / "film.wav"
    wav_info = probe_media(wav) if wav.exists() else None
    sound_status = {
        "file_exists": wav.is_file(),
        "verified": bool(wav_info and wav_info.get("valid") and wav_info.get("audio_codec")),
        "info": wav_info,
    }

    all_shots_ok = all(s["verified"] is not False for s in scene_results) and any(s["verified"] is True for s in scene_results)
    return {
        "film": name,
        "ready": all_shots_ok and sound_status["verified"],
        "scenes": scene_results,
        "sound": sound_status,
    }


@app.post("/api/films/{name}/file")
def save_film_file(name: str, req: SaveFileReq):
    d = safe_film_dir(name)
    allowed = ("truth.md", "brand.md", "notes.md", "cut.py", "sound/score.py", "render.json", "look.txt")
    if not (req.path in allowed or (req.path.startswith("scenes/") and req.path.endswith(".py"))):
        raise HTTPException(status_code=400, detail="File not editable from studio")
    target = safe_subpath(d, req.path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(req.content, encoding="utf-8")
    return {"saved": req.path}


@app.post("/api/films/{name}/scenes")
def create_scene(name: str, req: CreateSceneReq):
    d = safe_film_dir(name)
    shot = req.shot.strip()
    if not re.fullmatch(r"[a-zA-Z0-9_]+", shot) or shot == "place":
        raise HTTPException(status_code=400, detail="Invalid shot name (use letters/digits/underscore)")
    target = safe_subpath(d, f"scenes/{shot}.py")
    if target.exists():
        raise HTTPException(status_code=409, detail=f"scenes/{shot}.py already exists")
    target.write_text(
        f'"""Shot {shot}: describe what happens in one sentence."""\n'
        "import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))\n"
        "from place import *\n\n"
        f"t = place('{shot}')\n"
        "b = ball()\n"
        "camera((.15, -.75, .25), (0, 0, .06), lens=50, fstop=3.2)\n"
        f"go('{shot}')\n",
        encoding="utf-8",
    )
    return {"path": f"scenes/{shot}.py"}


@app.post("/api/films/{name}/clock")
def run_clock(name: str):
    d = safe_film_dir(name)
    r1 = run_sync([sys.executable, "cut.py"], cwd=d, timeout=30)
    r2 = run_sync([sys.executable, str(SKILL_DIR / "scripts" / "film_clock.py"), "."], cwd=d, timeout=30)
    cut_data = json.loads((d / "cut.json").read_text(encoding="utf-8")) if (d / "cut.json").exists() else None
    timing_data = json.loads((d / "timing.json").read_text(encoding="utf-8")) if (d / "timing.json").exists() else None
    return {
        "ok": r1["returncode"] == 0 and r2["returncode"] == 0,
        "output": (r1["stdout"] + r1["stderr"] + "\n" + r2["stdout"] + r2["stderr"]).strip(),
        "cut_json": cut_data,
        "timing_json": timing_data,
    }


@app.post("/api/films/{name}/sound")
def run_sound(name: str):
    d = safe_film_dir(name)
    r = run_sync([sys.executable, "sound/score.py"], cwd=d, timeout=60)
    wav = d / "sound" / "film.wav"
    info = probe_media(wav) if wav.exists() else None
    ok = r["returncode"] == 0 and bool(info and info.get("valid"))
    return {
        "ok": ok,
        "output": (r["stdout"] + r["stderr"]).strip(),
        "sound_url": f"/film-files/{name}/sound/film.wav?t={int(wav.stat().st_mtime)}" if wav.exists() else None,
        "sound_info": info,
    }


@app.post("/api/films/{name}/still")
async def render_still(name: str, req: StillReq):
    d = safe_film_dir(name)
    scene_file = safe_subpath(d, f"scenes/{req.shot}.py")
    if not scene_file.exists():
        raise HTTPException(status_code=404, detail=f"Scene scenes/{req.shot}.py not found")
    blender = find_blender_bin()
    if not blender:
        raise HTTPException(status_code=500, detail="Blender 5.0+ binary not found")
    frame_nums = [int(x.strip()) for x in req.frames.split(",") if x.strip().isdigit()] or [1]
    frames_clean = ",".join(map(str, frame_nums))
    if not re.fullmatch(r"\d+x\d+", req.res):
        raise HTTPException(status_code=400, detail="Invalid resolution format")

    stills_dir = d / "stills"
    stills_dir.mkdir(parents=True, exist_ok=True)
    t_before = time.time() - 0.5

    cmd = [
        blender,
        "-b",
        "--factory-startup",
        "--python-exit-code",
        "1",
        "--python",
        f"scenes/{req.shot}.py",
        "--",
        "stills",
        frames_clean,
    ]
    res = await run_async_isolated(
        cmd,
        cwd=d,
        env_extra={
            "FILM": str(d),
            "RES": req.res,
            "SPP": str(req.spp),
            "ENGINE": req.engine,
        },
        timeout=180,
    )

    missing_frames = []
    for fnum in frame_nums:
        fp = stills_dir / f"{req.shot}-{fnum:04d}.png"
        if not fp.is_file() or fp.stat().st_size == 0 or fp.stat().st_mtime < t_before:
            missing_frames.append(fnum)

    has_error = bool(ERROR_LINE_RE.search(res["output"]))
    ok = res["returncode"] == 0 and not has_error and not missing_frames
    err_msg = None
    if not ok:
        reason = extract_error_summary(res["output"])
        if missing_frames:
            miss_str = f"ไม่พบไฟล์ภาพเฟรมที่ร้องขอ ({', '.join(map(str, missing_frames))})"
            reason = f"{miss_str}\n{reason}" if reason else miss_str
        err_msg = reason or "การเรนเดอร์ล้มเหลว"

    stills = []
    if stills_dir.exists():
        for img in sorted(stills_dir.glob(f"{req.shot}-*.png"), key=lambda x: x.stat().st_mtime, reverse=True):
            stills.append({
                "name": img.name,
                "url": f"/film-files/{name}/stills/{img.name}?t={int(img.stat().st_mtime)}",
            })
    return {
        "ok": ok,
        "status": "done" if ok else "failed",
        "duration_s": res["duration_s"],
        "error": err_msg,
        "output": res["output"][-3000:],
        "missing_frames": missing_frames,
        "stills": stills,
    }


@app.post("/api/films/{name}/render")
async def start_render(name: str, req: RenderReq):
    d = safe_film_dir(name)
    render_script = str(SKILL_DIR / "scripts" / "render_film.py")
    env_extra = {"ENGINE": req.engine, "SPP": req.spp, "LIMIT": "3600"}
    if req.res and re.fullmatch(r"\d+x\d+", req.res):
        env_extra["RES"] = req.res

    if req.action in ("draft", "glance", "small", "full"):
        cmd = [sys.executable, render_script, req.action] + (req.shots if req.action in ("draft", "small") else [])
        label = f"{name}: render {req.action}"
    elif req.action == "build_small":
        cmd = [
            "bash",
            "-lc",
            f'python3 "{render_script}" small && python3 "{render_script}" join small && python3 "{render_script}" sheet small && ffmpeg -nostdin -v error -y -i out/small/film.mov -c copy -movflags +faststart out/small/film.mp4',
        ]
        label = f"{name}: build small video"
    elif req.action == "build_full":
        cmd = [
            "bash",
            "-lc",
            f'python3 "{render_script}" full && python3 "{render_script}" join full && python3 "{render_script}" sheet full && ffmpeg -nostdin -v error -y -i out/full/film.mov -c copy -movflags +faststart out/full/film.mp4',
        ]
        label = f"{name}: build full video"
    elif req.action == "export_mp4":
        mov = d / "out" / req.target / "film.mov"
        if not mov.exists():
            raise HTTPException(status_code=404, detail=f"out/{req.target}/film.mov not found; join first")
        cmd = [
            "ffmpeg",
            "-nostdin",
            "-v",
            "error",
            "-y",
            "-i",
            str(mov),
            "-map",
            "0:v:0",
            "-map",
            "0:a:0?",
            "-c",
            "copy",
            "-movflags",
            "+faststart",
            str(d / "out" / req.target / "film.mp4"),
        ]
        label = f"{name}: export MP4 ({req.target})"
    elif req.action in ("join", "check", "sheet"):
        cmd = [sys.executable, render_script, req.action, req.target]
        label = f"{name}: {req.action} {req.target}"
    elif req.action == "flicker":
        mov = d / "out" / req.target / "film.mov"
        if not mov.exists():
            raise HTTPException(status_code=404, detail=f"out/{req.target}/film.mov not found; join first")
        cmd = [sys.executable, str(SKILL_DIR / "scripts" / "flicker.py"), str(mov)]
        label = f"{name}: flicker check ({req.target})"
    elif req.action == "master_check":
        mov = d / "out" / req.target / "film.mov"
        if not mov.exists():
            raise HTTPException(status_code=404, detail=f"out/{req.target}/film.mov not found; join first")
        cmd = [sys.executable, str(SKILL_DIR / "scripts" / "master_check.py"), str(mov)]
        label = f"{name}: master_check ({req.target})"
    else:
        raise HTTPException(status_code=400, detail=f"Unknown render action: {req.action}")

    job_id = launch_job(label, cmd, d, env_extra=env_extra)
    return {"job_id": job_id, "label": label}


@app.post("/api/jobs/{job_id}/stop")
async def stop_job(job_id: str):
    job = JOBS.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    proc = JOB_PROCS.get(job_id)
    if proc and proc.returncode is None:
        try:
            if os.name != "nt":
                os.killpg(proc.pid, signal.SIGINT)
            else:
                proc.send_signal(signal.SIGINT)
        except ProcessLookupError:
            pass
        job["status"] = "stopped"
        job["finished_at"] = time.time()
    return {"stopped": job_id}


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str):
    job = JOBS.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    log_text = ""
    lp = Path(job["log_path"])
    if lp.exists():
        log_text = clean_log(lp.read_text(encoding="utf-8", errors="replace"))
    elapsed = round((job["finished_at"] or time.time()) - job["started_at"], 1)
    return {**job, "elapsed_s": elapsed, "log": log_text}


@app.get("/api/jobs")
def list_jobs():
    out = []
    for j in sorted(JOBS.values(), key=lambda x: x["started_at"], reverse=True)[:15]:
        out.append({
            "id": j["id"],
            "label": j["label"],
            "status": j["status"],
            "returncode": j["returncode"],
            "elapsed_s": round((j["finished_at"] or time.time()) - j["started_at"], 1),
        })
    return {"jobs": out}


@app.get("/film-files/{name}/{rel_path:path}")
def serve_film_file(name: str, rel_path: str):
    d = safe_film_dir(name)
    target = safe_subpath(d, rel_path)
    if not target.is_file():
        raise HTTPException(status_code=404, detail="File not found")
    media_type = None
    if target.suffix in (".mov", ".mp4"):
        media_type = "video/mp4"
    return FileResponse(target, media_type=media_type)


@app.get("/api/films/{name}/prompt")
def build_antigravity_prompt(name: str):
    d = safe_film_dir(name)
    truth = (d / "truth.md").read_text(encoding="utf-8", errors="replace") if (d / "truth.md").exists() else ""
    notes = (d / "notes.md").read_text(encoding="utf-8", errors="replace") if (d / "notes.md").exists() else ""
    prompt = (
        f"ใช้สกิล blender-motion-graphics ช่วยทำโปรเจกต์ภาพยนตร์ที่โฟลเดอร์ `{d}` ต่อได้เลย:\n\n"
        f"สรุปโจทย์จาก truth.md / notes.md:\n"
        f"---\n{truth.strip()}\n---\n{notes.strip()}\n---\n\n"
        f"ช่วยทำตามขั้นตอนของสกิล (เริ่มจากคิด 3 แนวทางที่ต่างกัน + เรนเดอร์ภาพนิ่ง 3 รูปด้วย ENGINE=cycles ให้เลือก แล้วต่อด้วย Clock, World, Sound, Small/Full และตรวจภาพด้วย view_file)"
    )
    return {"prompt": prompt}
