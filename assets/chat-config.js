// 双人聊天的公开配置。三项都填好才会启用真实聊天，否则仍是本机演示。
// 只放公开信息：环境 ID、Publishable Key 和 SDK 地址。账号密码、管理员密钥不要写进仓库。
window.POSTCARD_CHAT = {
  env: 'secure-rat-d2gnhhty74bcb9f86', // CloudBase 环境 ID
  publishableKey: '',  // 控制台「API Key 配置」生成的 Publishable Key
  region: 'ap-shanghai',
  sdkUrl: ''           // 例如 https://static.cloudbase.net/cloudbase-js-sdk/<版本号>/cloudbase.full.js（需含 rdb / storage）
}
