#!/usr/bin/env python3
"""Build static GitHub Pages bundle under docs/ from blender-studio-web."""
import json
import os
import shutil
from pathlib import Path

os.environ["VERCEL"] = "1"
os.environ["BLENDER"] = "/nonexistent/blender"

import server  # noqa: E402

ROOT = Path(__file__).resolve().parent
DOCS = ROOT / "docs"
API_STATIC = DOCS / "api-static"


def main():
    if DOCS.exists():
        shutil.rmtree(DOCS)
    DOCS.mkdir(parents=True, exist_ok=True)
    API_STATIC.mkdir(parents=True, exist_ok=True)
    (DOCS / ".nojekyll").write_text("", encoding="utf-8")

    shutil.copy2(ROOT / "static" / "index.html", DOCS / "index.html")
    shutil.copytree(ROOT / "static", DOCS / "static")
    shutil.copytree(ROOT / "showcase", DOCS / "showcase-media")

    health = {
        "status": "ok",
        "pid": 0,
        "uptime_s": 0.0,
        "active_jobs": 0,
        "has_blender": False,
        "blender_found": False,
        "ffmpeg_found": False,
        "cloud_mode": True,
        "static_cloud": True,
        "films_dir": "Browser Workspace (Cloud)",
    }
    (API_STATIC / "health.json").write_text(json.dumps(health, ensure_ascii=False, indent=2), encoding="utf-8")

    doctor = {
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
                "text": "เปิดดูคลิป 8 สไตล์และจัดการ truth.md / cut.py / scene.py ได้บนเบราว์เซอร์",
            },
            {
                "name": "Local Blender 5.0+",
                "state": "note",
                "found": False,
                "verified": None,
                "text": "ไม่ได้รันบนเครื่องท้องถิ่น (ใช้โหมด Web 3D บนเบราว์เซอร์แทนได้ทันที)",
                "fix": "git clone https://github.com/somrakacer45511-ai/blender-motion-studio.git && ./blender-motion-studio/start.sh",
            },
        ],
    }
    (API_STATIC / "doctor.json").write_text(json.dumps(doctor, ensure_ascii=False, indent=2), encoding="utf-8")

    showcase = server.api_showcase()
    for it in showcase.get("items", []):
        if it.get("video_url"):
            it["video_url"] = it["video_url"].lstrip("/")
        if it.get("thumb_url"):
            it["thumb_url"] = it["thumb_url"].lstrip("/")
    if showcase.get("banner", {}).get("thumb_url"):
        showcase["banner"]["thumb_url"] = showcase["banner"]["thumb_url"].lstrip("/")
    if showcase.get("banner", {}).get("avif_url"):
        showcase["banner"]["avif_url"] = showcase["banner"]["avif_url"].lstrip("/")
    (API_STATIC / "showcase.json").write_text(json.dumps(showcase, ensure_ascii=False), encoding="utf-8")

    memory = server.api_memory()
    (API_STATIC / "memory.json").write_text(json.dumps(memory, ensure_ascii=False), encoding="utf-8")

    films_payload = server.list_films()
    (API_STATIC / "films.json").write_text(json.dumps(films_payload, ensure_ascii=False), encoding="utf-8")
    for f in films_payload.get("films", []):
        name = f["name"]
        detail = server.get_film(name)
        detail["stills"] = []
        detail["outputs"] = []
        detail["sound_url"] = None
        (API_STATIC / f"film-{name}.json").write_text(json.dumps(detail, ensure_ascii=False), encoding="utf-8")

    print(f"Built GitHub Pages static bundle at {DOCS}")


if __name__ == "__main__":
    main()
