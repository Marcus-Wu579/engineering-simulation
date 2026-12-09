#!/bin/zsh
set -e
cd "${0:A:h}"
if [[ ! -d node_modules ]]; then
  print "首次运行需要安装项目依赖。请在本目录运行 npm ci。"
  read "?按回车退出"
  exit 1
fi
if curl -fsS --max-time 2 http://127.0.0.1:5173/ | /usr/bin/grep -q '开放式转运堆垛'; then
  open http://127.0.0.1:5173/
  exit 0
fi
print "正在启动仓库场景。关闭此终端窗口会停止预览。"
npm run dev -- --open
