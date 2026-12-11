# PoseGuide iOS

第一次构建前，在仓库根目录运行 `./ios/prepare-mediapipe.sh`。脚本下载并校验网页使用的 MediaPipe 1.2.3 和姿态模型。运行库缓存于 `ios/.cache`，Xcode 构建时会将它与姿势库一起装入 App。

打开 `ios/PoseGuide.xcodeproj`，选择 PoseGuide scheme。通过 Xcode 直接调试真机时，在 Signing & Capabilities 选择自己的签名团队。SideStore 使用 `CODE_SIGNING_ALLOWED=NO` 构建的真机 `.app`，包装成 `Payload/PoseGuide.app` 结构的 `.ipa` 后，由 SideStore 签名。

首次验证时开启飞行模式，检查图库搜索、姿势详情、收藏和清单，再试照片分析及实时相机。升级时保持同一个应用标识，以保留本机收藏和清单。
