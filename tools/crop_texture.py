"""将背面俯视图裁剪到板框，输出 1:1 的 Board_Texture。

用法：
    python tools/crop_texture.py <原图路径> [输出路径]

默认裁剪框(像素)：x 72~1272，y 11~1211（1200x1200），排除左侧伸出的 FPC 模型。
圆角处的黑色背景会被设为透明（AR 加色显示中黑色本就透明）。
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw

# 裁剪框：left, top, right, bottom
CROP_BOX = (72, 11, 1272, 1211)
DEFAULT_OUT = Path(__file__).resolve().parent.parent / "Assets" / "SolderSight" / "textures" / "board_back.png"


def crop_texture(src: Path, dst: Path) -> None:
    if not src.is_file():
        raise FileNotFoundError(f"原图不存在: {src}")
    img = Image.open(src).convert("RGB")
    w, h = img.size
    l, t, r, b = CROP_BOX
    if r > w or b > h:
        raise ValueError(f"裁剪框 {CROP_BOX} 超出原图尺寸 {w}x{h}")
    board = img.crop(CROP_BOX).convert("RGBA")
    # 从四个角向内泛洪，把圆角外的近黑像素设为透明
    for corner in [(0, 0), (board.width - 1, 0), (0, board.height - 1), (board.width - 1, board.height - 1)]:
        ImageDraw.floodfill(board, corner, (0, 0, 0, 0), thresh=40)
    dst.parent.mkdir(parents=True, exist_ok=True)
    board.save(dst)
    print(f"已输出 {dst}，尺寸 {board.size}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    crop_texture(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else DEFAULT_OUT)
