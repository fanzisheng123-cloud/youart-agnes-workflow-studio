#!/bin/bash
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "请先安装 Node.js LTS: https://nodejs.org/"
  read -n 1 -s -r -p "按任意键退出"
  exit 1
fi
npm run dev
