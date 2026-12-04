// 决定聊天走哪种模式，并把接口交给 friends.js：
//   ?chat=mock          → 模拟接口（chat-mock.js，同一浏览器两个标签页可以互聊）
//   chat-config.js 填好 → 真实 CloudBase
//   都没有              → null，friends.js 保持原来的本机演示
import { createChatApi, newClientId } from './chat-api.js?v=20261204-chat-profile';

function loadScript(src) {
  return new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = ok; s.onerror = () => no(new Error('CHAT_SDK_LOAD_FAILED'));
    document.head.append(s);
  });
}

async function boot() {
  const url = new URL(location.href);
  if (url.searchParams.get('chat') === 'mock') {
    const { createMockApp, resetMockServer } = await import('./chat-mock.js?v=20261204-chat-profile');
    if (url.searchParams.get('reset') === '1') resetMockServer();
    return { mode: 'mock', api: createChatApi(createMockApp()), newClientId };
  }
  const cfg = window.POSTCARD_CHAT || {};
  if (!cfg.env || !cfg.publishableKey || !cfg.sdkUrl) return null;
  if (!window.cloudbase) await loadScript(cfg.sdkUrl);
  const app = window.cloudbase.init({ env: cfg.env, region: cfg.region || 'ap-shanghai', accessKey: cfg.publishableKey });
  return { mode: 'live', api: createChatApi(app), newClientId };
}

window.postcardChatReady = boot().catch((e) => { console.warn('聊天后端没能启动', e); return { mode: 'error', error: e }; });
