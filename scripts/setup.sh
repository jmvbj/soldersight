#!/usr/bin/env bash
# 一键脚本:调用 Parser 从 .kicad_pcb 生成 board.json 与 board_data.ts,并准备 remote_config.local.ts。
#
# 用法:
#   ./scripts/setup.sh <路径/xxx.kicad_pcb> [--side F.Cu|B.Cu] [--out-dir <目录>]
#
# 退出码:0 成功;1 运行失败(路径不存在、找不到 Python、Parser 失败等);2 参数非法。
# Parser 先写入临时目录,成功后才替换已有文件;失败时不改动已有的 board.json 与 board_data.ts。

set -u

fail() {
    echo "[setup] 错误:$1" >&2
    exit "${2:-1}"
}

usage() {
    echo "用法:./scripts/setup.sh <路径/xxx.kicad_pcb> [--side F.Cu|B.Cu] [--out-dir <目录>]"
}

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
PARSER="$REPO_ROOT/tools/parse_pcb.py"
CONFIG_DIR="$REPO_ROOT/Assets/SolderSight/config"

PCB=""
SIDE="B.Cu"
OUT_DIR="$REPO_ROOT/Assets/SolderSight/data"

# 1. 参数解析
while [ $# -gt 0 ]; do
    case "$1" in
        --side)
            [ $# -ge 2 ] || { usage >&2; fail "--side 缺少取值。" 2; }
            SIDE="$2"; shift 2 ;;
        --out-dir)
            [ $# -ge 2 ] || { usage >&2; fail "--out-dir 缺少取值。" 2; }
            OUT_DIR="$2"; shift 2 ;;
        -h|--help)
            usage; exit 0 ;;
        -*)
            usage >&2; fail "未知参数:$1" 2 ;;
        *)
            [ -z "$PCB" ] || { usage >&2; fail "只能指定一个 PCB 路径。" 2; }
            PCB="$1"; shift ;;
    esac
done

[ -n "$PCB" ] || { usage >&2; fail "缺少 Source_PCB 路径。" 2; }
if [ "$SIDE" != "F.Cu" ] && [ "$SIDE" != "B.Cu" ]; then
    fail "--side 只能是 F.Cu 或 B.Cu,当前为 '$SIDE'。" 2
fi
[ -f "$PCB" ] || fail "找不到 PCB 文件:$PCB"
case "$PCB" in
    *.kicad_pcb|*.KICAD_PCB) ;;
    *) fail "输入文件扩展名应为 .kicad_pcb:$PCB" ;;
esac
[ -f "$PARSER" ] || fail "找不到 Parser:$PARSER"

# 2. 查找 Python 3
PYTHON=""
for cand in python3 python; do
    if command -v "$cand" >/dev/null 2>&1 \
        && "$cand" -c 'import sys; sys.exit(0 if sys.version_info[0] >= 3 else 1)' >/dev/null 2>&1; then
        PYTHON="$cand"
        break
    fi
done
[ -n "$PYTHON" ] || fail "未找到 Python 3。请先安装 Python 3 并加入 PATH。"

# 3. Parser 先写入临时目录
mkdir -p "$OUT_DIR" || fail "无法创建输出目录:$OUT_DIR"
TMP_DIR="$(mktemp -d "$OUT_DIR/.setup_tmp_XXXXXX")" || fail "无法在输出目录创建临时目录:$OUT_DIR"
trap 'rm -rf "$TMP_DIR"' EXIT

PYTHONUTF8=1 "$PYTHON" "$PARSER" "$PCB" -o "$TMP_DIR/board.json" --side "$SIDE" --ts-out "$TMP_DIR/board_data.ts"
PARSER_EXIT=$?
if [ "$PARSER_EXIT" -ne 0 ]; then
    fail "Parser 返回非零退出码 $PARSER_EXIT,已有的 board.json 与 board_data.ts 未被改动。"
fi
for f in "$TMP_DIR/board.json" "$TMP_DIR/board_data.ts"; do
    [ -s "$f" ] || fail "Parser 未生成有效输出:$f,已有文件未被改动。"
done

# 4. 替换目标文件
mv -f "$TMP_DIR/board.json" "$OUT_DIR/board.json" || fail "无法写入 $OUT_DIR/board.json"
mv -f "$TMP_DIR/board_data.ts" "$OUT_DIR/board_data.ts" || fail "无法写入 $OUT_DIR/board_data.ts"
echo "[setup] 已生成 $OUT_DIR/board.json"
echo "[setup] 已生成 $OUT_DIR/board_data.ts"

# 5. remote_config.local.ts 不存在时从示例复制(已存在则不覆盖)
CONFIG_EXAMPLE="$CONFIG_DIR/remote_config.example.ts"
CONFIG_LOCAL="$CONFIG_DIR/remote_config.local.ts"
if [ -e "$CONFIG_LOCAL" ]; then
    echo "[setup] remote_config.local.ts 已存在,保持不变。"
elif [ -f "$CONFIG_EXAMPLE" ]; then
    cp "$CONFIG_EXAMPLE" "$CONFIG_LOCAL" || fail "无法创建 $CONFIG_LOCAL"
    echo "[setup] 已从示例创建 $CONFIG_LOCAL,请填写你自己的云端地址与匿名密钥(该文件已被 .gitignore 排除)。"
else
    fail "找不到配置示例:$CONFIG_EXAMPLE"
fi
exit 0
