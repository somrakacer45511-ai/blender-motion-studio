# Blender Motion Studio

เว็บสตูดิโอ 1 คลิกสำหรับสร้างวิดีโอ 3D Motion Graphics ด้วย **Blender 5.0+** และ **FFmpeg** (ต่อยอดจาก [`Opus-5.6_blender_motion_graphics_skill`](https://github.com/Hash-7777/Opus-5.6_blender_motion_graphics_skill) โดย Seif Hashish, MIT License)

---

## สิ่งที่ต้องมีในเครื่องก่อนรัน (ฟรีทั้งหมด)
1. **Blender 5.0 ขึ้นไป** — โหลดได้ฟรีที่ [blender.org/download](https://www.blender.org/download/) (หรือ macOS: `brew install --cask blender`)
2. **FFmpeg** — macOS: `brew install ffmpeg` | Ubuntu/Linux: `sudo apt install ffmpeg` | Windows: `winget install Gyan.FFmpeg`
3. **Python 3.9+** — (สคริปต์รันจะสร้าง `.venv` และติดตั้ง `fastapi`, `uvicorn`, `numpy`, `scipy`, `pillow` ให้อัตโนมัติ)

---

## วิธีติดตั้งและเปิดใช้งานแบบ 1 คำสั่ง

### macOS / Linux
```bash
git clone https://github.com/somrakacer45511-ai/blender-motion-studio.git
cd blender-motion-studio
chmod +x start.sh
./start.sh
```
จากนั้นเบราว์เซอร์จะเปิดไปที่ `http://127.0.0.1:8765` อัตโนมัติ

### Windows
```bat
git clone https://github.com/somrakacer45511-ai/blender-motion-studio.git
cd blender-motion-studio
start.bat
```
*(หรือดับเบิลคลิกไฟล์ `start.bat` ได้เลย)*

---

## ความสามารถในหน้าเว็บ
1. **สร้างโปรเจกต์ใหม่ (`+ สร้างโปรเจกต์ใหม่`)**: กำหนดชื่อ โจทย์ 1 ประโยค และขนาดภาพ (`1920x1080` แนวนอน / `1080x1920` แนวตั้ง)
2. **1. โจทย์ & บันทึก (`truth.md`, `brand.md`, `notes.md`)**: จดรายละเอียดงาน พร้อมปุ่มคัดลอก Prompt สำหรับสั่งให้ AI Agent (Antigravity / อื่นๆ) ช่วยเขียนโค้ดฉาก 3D ต่อ
3. **2. จังหวะ & ไทม์ไลน์ (`cut.py`)**: คำนวณความยาวแต่ละช็อตตรงบีตดนตรี (`film_clock.py`) พร้อมแถบไทม์ไลน์
4. **3. ฉาก 3D & ภาพนิ่ง (`scenes/*.py`)**: แก้โค้ด Blender และกดเรนเดอร์ภาพนิ่งตรวจสอบในหน้าเว็บ (ระบบเลือก `EEVEE` บนเครื่องมี GPU/Mac หรือ `Cycles` ให้อัตโนมัติ)
5. **4. เสียง & ดนตรี (`sound/score.py`)**: สร้างไฟล์เสียง `-14 LUFS` และกดฟังในเว็บทันที
6. **5. เรนเดอร์ & วิดีโอ (`render_film.py`)**: กดเรนเดอร์ `Draft` / `Glance` / `Small` / `Full`, รวมเป็น `.mov` / `.mp4`, ดู Contact Sheet, ตรวจ Flicker / Master Check และดาวน์โหลดไฟล์วิดีโอได้ทันที
7. **Showcase 8 สไตล์**: ดูวิดีโอตัวอย่างทั้ง 8 สไตล์พร้อมโค้ด `scene.py` ต้นแบบ
