#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
swift --version
cp ../dist/nodeshift.pw.html Messenger/
icons=Messenger/Assets.xcassets/AppIcon.appiconset
mkdir -p "$icons"
cp ../assets/favicon.png "$icons/Icon.png"
echo '{"info":{"author":"xcode","version":1}}' > Messenger/Assets.xcassets/Contents.json
echo '{"images":[{"filename":"Icon.png","idiom":"universal","platform":"ios","size":"1024x1024"}],"info":{"author":"xcode","version":1}}' > "$icons/Contents.json"
xcodegen generate
xcodebuild -project Messenger.xcodeproj -scheme Messenger -sdk iphoneos -configuration Release \
  -derivedDataPath build -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build
app=build/Build/Products/Release-iphoneos/Messenger.app
test -s "$app/nodeshift.pw.html"
test -s "$app/Assets.car"
/usr/libexec/PlistBuddy -c "Add :NSBonjourServices array" -c "Add :NSBonjourServices:0 string _nsmsg._tcp" -c "Add :NSCameraUsageDescription string Видеозвонки" -c "Add :NSMicrophoneUsageDescription string Аудиозвонки" "$app/Info.plist"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes array" -c "Add :CFBundleURLTypes:0 dict" -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes array" -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string nsmsgpw" "$app/Info.plist"
plutil -lint "$app/Info.plist"
lipo "$app/Messenger" -verify_arch arm64
mkdir -p Payload
ditto "$app" Payload/Messenger.app
zip -qr ../dist/nodeshift.pw-unsigned.ipa Payload
unzip -tq ../dist/nodeshift.pw-unsigned.ipa


