#!/bin/sh
# 맥 온도 도구(mactemp)를 애플실리콘·인텔 둘 다 되는 하나의 파일로 빌드 → resources/mactemp
set -e
cd "$(dirname "$0")/.."
mkdir -p resources
swiftc -O -target arm64-apple-macos11 native/mactemp.swift -o /tmp/mactemp-arm64
swiftc -O -target x86_64-apple-macos10.15 native/mactemp.swift -o /tmp/mactemp-x64
lipo -create /tmp/mactemp-arm64 /tmp/mactemp-x64 -output resources/mactemp
rm -f /tmp/mactemp-arm64 /tmp/mactemp-x64
echo "resources/mactemp 완료"
