#!/usr/bin/env bash
set -euo pipefail

echo '## OECT 构建报告'
echo
if [[ -s "$OEC_BUILD_DIR/upstream.txt" ]]; then
    sed 's/^/    /' "$OEC_BUILD_DIR/upstream.txt"
    echo
fi
case "${TOOLCHAIN_HIT:-}" in
    true) echo '工具链缓存命中' ;;
    false) echo '工具链缓存未命中' ;;
    *) echo '工具链缓存未恢复' ;;
esac
if [[ -s "$RUNNER_TEMP/oect-times" ]]; then
    echo
    echo '| 构建阶段 | 耗时 | 退出码 |'
    echo '|---|---:|---:|'
    total=0
    while read -r phase seconds status; do
        printf '| %s | %d 分 %02d 秒 | %d |\n' "$phase" "$((seconds / 60))" "$((seconds % 60))" "$status"
        total=$((total + seconds))
    done < "$RUNNER_TEMP/oect-times"
    printf '| 阶段合计 | %d 分 %02d 秒 | |\n' "$((total / 60))" "$((total % 60))"
fi
if [[ -s "$OEC_BUILD_DIR/artifacts/firmware-space.md" ]]; then
    echo
    cat "$OEC_BUILD_DIR/artifacts/firmware-space.md"
fi
