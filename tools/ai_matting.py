"""本地 AI 抠图桥接：从 stdin 读取 JSON，输出透明 PNG 的 data URL。

输入: {"image": "data:image/png;base64,...", "model": "u2net"|"u2netp"}
输出: {"ok": true, "image": "data:image/png;base64,...", "engine": "rembg-u2net", "width": w, "height": h}
      {"ok": false, "error": "..."}

首次运行会下载 U2-Net ONNX 模型到 ~/.deskpetforge/models（约 176MB），之后完全离线。
"""

import base64
import io
import json
import os
import sys
from collections import deque
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    Image = None

MAX_SIDE = 1024
PADDING = 6


def decode_data_url(value):
    if "," in value and value.startswith("data:"):
        value = value.split(",", 1)[1]
    return base64.b64decode(value)


def encode_data_url(image):
    buf = io.BytesIO()
    image.save(buf, format="PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def clean_edge_colors(image):
    """用最近的不透明邻域颜色替换半透明边缘的 RGB，去掉红底/白底残留色边。"""
    import numpy as np

    arr = np.array(image.convert("RGBA"), dtype=np.uint8)
    alpha = arr[:, :, 3]
    solid = alpha >= 245
    if not solid.any():
        return image

    # 距离变换式扩散：把不透明像素颜色逐步向半透明边缘传播 3 轮
    rgb = arr[:, :, :3].astype(np.float32)
    known = solid.copy()
    for _ in range(3):
        acc = np.zeros_like(rgb)
        cnt = np.zeros(arr.shape[:2], dtype=np.float32)
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)):
            sy0, sy1 = max(0, -dy), arr.shape[0] - max(0, dy)
            sx0, sx1 = max(0, -dx), arr.shape[1] - max(0, dx)
            ty0, ty1 = max(0, dy), arr.shape[0] - max(0, -dy)
            tx0, tx1 = max(0, dx), arr.shape[1] - max(0, -dx)
            m = known[sy0:sy1, sx0:sx1]
            acc[ty0:ty1, tx0:tx1] += rgb[sy0:sy1, sx0:sx1] * m[:, :, None]
            cnt[ty0:ty1, tx0:tx1] += m
        fill = (~known) & (cnt > 0) & (alpha > 4)
        if not fill.any():
            break
        rgb[fill] = acc[fill] / cnt[fill, None]
        known |= fill

    edge = (alpha > 4) & (alpha < 245)
    arr[:, :, :3][edge] = np.clip(rgb[edge], 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def fill_small_holes(image):
    """回填被主体包围的极小透明空洞（例如误判的眼白），保留手指间隙等外部连通区域。"""
    import numpy as np

    arr = np.array(image.convert("RGBA"), dtype=np.uint8)
    transparent = arr[:, :, 3] <= 16
    h, w = transparent.shape
    if not transparent.any():
        return image
    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if transparent[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if transparent[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < h and 0 <= nx < w and transparent[ny, nx] and not visited[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))
    holes = transparent & (~visited)
    total = int((arr[:, :, 3] > 16).sum())
    if holes.any() and int(holes.sum()) <= max(8, total * 0.003):
        arr[:, :, 3][holes] = 255
        return Image.fromarray(arr, "RGBA")
    return image


def auto_crop(image, padding=PADDING):
    import numpy as np

    arr = np.array(image.convert("RGBA"), dtype=np.uint8)
    ys, xs = np.where(arr[:, :, 3] > 16)
    if not len(xs):
        return image
    x0 = max(0, int(xs.min()) - padding)
    y0 = max(0, int(ys.min()) - padding)
    x1 = min(arr.shape[1], int(xs.max()) + padding + 1)
    y1 = min(arr.shape[0], int(ys.max()) + padding + 1)
    return image.crop((x0, y0, x1, y1))


def main():
    try:
        payload = json.loads(sys.stdin.read())
        raw = decode_data_url(payload["image"])
        model = payload.get("model") or "u2net"
        if model not in ("u2net", "u2netp"):
            model = "u2net"

        if Image is None:
            raise ImportError("缺少 Pillow，请运行 py -3.11 -m pip install rembg")
        from rembg import new_session, remove

        image = Image.open(io.BytesIO(raw))
        image.seek(0)
        image = image.convert("RGBA")
        if max(image.size) > MAX_SIDE:
            image.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)

        models_dir = Path(os.path.expanduser("~/.deskpetforge/models"))
        models_dir.mkdir(parents=True, exist_ok=True)
        session = new_session(model, models_dir=str(models_dir))
        cutout = remove(image, session=session, alpha_matting=False, post_process_mask=True)
        cutout = fill_small_holes(cutout)
        cutout = clean_edge_colors(cutout)
        cutout = auto_crop(cutout)
        result = {
            "ok": True,
            "image": encode_data_url(cutout),
            "engine": "rembg-" + model,
            "width": cutout.width,
            "height": cutout.height,
        }
    except Exception as exc:
        result = {"ok": False, "error": f"{type(exc).__name__}: {exc}"}
    sys.stdout.write(json.dumps(result, ensure_ascii=False))
    sys.stdout.flush()


if __name__ == "__main__":
    main()
