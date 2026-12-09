#!/bin/zsh
set -e
cd "${0:A:h}"
"/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" --locale zh-cn "仓库场景.code-workspace"
