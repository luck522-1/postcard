# 第 9 阶段 · 安卓 APK

应用名、欢迎信、署名与首次示例合集集中在根目录的 `gift.json`。修改后重新运行准备脚本并签名，新版安装时请沿用原来的密钥。包名为 `io.github.luck5221.postcards`。Android 构建从 `dist-android` 读取随包资源。普通网页构建继续输出到 `dist`。

## 1. 准备工具

使用 Node.js 22.12 或更新版本（需符合项目中 Vite 的 Node 版本设置）、Android Studio 2025.2.1 或更新版本。用 Android Studio 的 SDK Manager 安装 Android SDK Platform 36、Build-Tools 36.0.0、Platform-Tools。可选装 Emulator 和 API 36 系统镜像。

在项目根目录打开 PowerShell。以下路径按你的安装位置调整。

```powershell
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:Path"
node --version
java -version
adb devices -l
```

## 2. 安装固定版本、构建网页并生成安卓工程

```powershell
pwsh -NoProfile -File .\scripts\prepare-android.ps1
```

脚本按顺序执行以下操作，并将 `android-res` 内的主题、图标和 MainActivity 应用到生成的工程。只有首次运行会执行 `cap add android`。

```powershell
npm.cmd install --save-exact '@capacitor/core@8.0.0' '@capacitor/android@8.0.0' '@capacitor/filesystem@8.0.0' '@capacitor/share@8.0.0' '@capacitor/app@8.0.0'
npm.cmd install --save-dev --save-exact '@capacitor/cli@8.0.0'
npm.cmd run build:android
npx.cmd cap add android
npx.cmd cap sync android
```

应用名、包名和内置 SystemBars 配置位于 `capacitor.config.json`。Android 16 使用系统的 edge-to-edge 机制，状态栏区域由深色应用背景承托。SystemBars 负责旧版 WebView 内边距兼容，新版 WebView 使用页面的安全区变量。启动画面由 AndroidX SplashScreen 主题和应用图标提供。

## 3. 实测 WebView

连接启用 USB 调试的安卓手机，或启动模拟器。打开生成的工程亦可运行 `npx.cmd cap open android`。

```powershell
adb devices -l
Push-Location .\android
.\gradlew.bat assembleDebug
Pop-Location
adb install -r .\android\app\build\outputs\apk\debug\app-debug.apk
adb shell am start -n io.github.luck5221.postcards/.MainActivity
```

- 点击金色加号，在系统选图器中一次选两张真实图片。确认出现两条待保存记录、取消选图不会创建记录。若只返回一张，记录设备型号、Android 版本、WebView 版本和选用的文件提供器，再评估选择插件。
- 保存后强制停止并重开，在飞行模式下检查缩略图，打开正面原图，再删除其中一张。
- 在设置中按合集分享 ZIP，使用系统分享面板保存到应用外，再用另一台设备或不同的测试安装导入。分享缓存可被系统清除，请把需长期保存的 ZIP 分享到应用外。
- 在详情按系统返回，应先回列表。列表返回首页，首页再按返回退出。打开编辑对话框时先处理弹窗。
- 检查刘海、手势条、深色启动背景和状态栏图标。

网页版收藏通过应用设置中的 ZIP 备份导入。原图文件保存在应用私有目录，卸载应用或清除应用数据前应先备份。

## 4. 生成签名密钥并构建 release APK

脚本首次使用时生成密钥库，并在终端提示输入口令。后续升级沿用同一密钥与别名。密钥保存在项目目录外。

```powershell
$key = Join-Path $env:USERPROFILE 'postcards-signing\postcards-release.p12'
pwsh -NoProfile -File .\scripts\sign-android.ps1 -Keystore $key
```

脚本执行的签名步骤如下。若 SDK 安装了不同版本的 Build-Tools，可给脚本传入 `-BuildToolsVersion`。

```powershell
New-Item -ItemType Directory -Force (Split-Path -Parent $key)
& "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -v -keystore $key -storetype PKCS12 -alias postcards -keyalg RSA -keysize 3072 -validity 10000
Push-Location .\android
.\gradlew.bat assembleRelease
Pop-Location
New-Item -ItemType Directory -Force .\apk-output
$bt = Join-Path $env:ANDROID_HOME 'build-tools\36.0.0'
& "$bt\zipalign.exe" -f -P 16 4 .\android\app\build\outputs\apk\release\app-release-unsigned.apk .\apk-output\postcards-aligned.apk
& "$bt\apksigner.bat" sign --ks $key --ks-key-alias postcards --out .\apk-output\postcards-release.apk .\apk-output\postcards-aligned.apk
& "$bt\apksigner.bat" verify --verbose --print-certs .\apk-output\postcards-release.apk
adb install -r .\apk-output\postcards-release.apk
```

同包名的 debug 和 release 使用不同签名。若设备已装 debug 版，先用应用备份需保留的图片，再在设备上移除 debug 版或使用另一台测试设备安装 release。

## 送礼前验收

1. 在全新测试安装中打开信封，检查信和署名。跳过昵称后重开应用，应直接进入收藏册。去「设置」再读信，应能直接返回设置。
2. 挑几张相册照片，放进「旅行」，点开翻面，用「编辑」留下手记。把示例合集删光后重开，检查它们不会又出现。
3. 删除明信片，取消一次，再确认一次。在「设置 → 最近删除」放回，检查原图、手记和标签。删除合集后把其中一张移到别处，再恢复合集，检查这张仍在新位置。
4. 收藏满 20 张，点首页的「备份回忆」。检查多个合集只出现一次系统分享面板。取消分享或选择「还没存好」，上次时间应保留；在接收处核对文件，选择「已经存好了」，提醒应消失。
5. 在另一台测试设备选择「恢复回忆」，查看各合集、原图与手记。在「关于」复制诊断信息，粘贴查看是否只有型号、安卓版本、网页显示组件版本、应用版本。
6. 在系统设置对照手机剩余空间。最近删除按实际经过的 7 天计算；关闭期间到期的内容会在下次打开应用时清理。时间边界用临时测试数据验证，避免改动收礼人的系统时间。

## 官方参考

- [Capacitor Android](https://capacitorjs.com/docs/android) · [Capacitor 8 迁移要求](https://capacitorjs.com/docs/updating/8-0)
- [Filesystem](https://capacitorjs.com/docs/apis/filesystem) · [Share](https://capacitorjs.com/docs/apis/share) · [App](https://capacitorjs.com/docs/apis/app) · [SystemBars](https://capacitorjs.com/docs/apis/system-bars)
- [Android 启动画面](https://developer.android.com/develop/ui/views/launch/splash-screen) · [命令行构建与签名](https://developer.android.com/build/building-cmdline) · [apksigner](https://developer.android.com/tools/apksigner)
- [MDN 持久化存储](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist)

