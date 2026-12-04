# 双人聊天接入

这份接口基于 PR 13 的聊天界面。后端负责账号、好友关系、消息分页、真实已读和附件权限。界面负责登录表单、相册、预览、消息渲染和状态提示。

## Claude 可以直接做的部分

在 PR 13 的界面基础上做这些流程：

- 好友页加入登录入口和退出。保留好友码，支持等待对方确认、接受、拒绝。
- 沿用 PR 13 新增的「从相册选」、缩图和重试界面。选一张时发送普通照片，显式选择正反两张时发送双面卡，从收藏册选择时发送现有明信片。上传前显示正反面预览和交换顺序入口，让发送者确认要附带的文字、标题和备注。读取收藏数据时沿用当前只读路径。
- 支持发送中、失败和重试。同一条消息的重试必须保留原 `clientId` 和内容。用户改内容后再发是新消息。消息确认写入后才显示「已发送」，对方真的读到后才显示「已读」。
- 原来的自动通过、自动回复、在线和正在输入仅用于演示。真实模式使用下表的数据。聊天内容、昵称、标题、备注和日期都当作纯文本渲染。现有明信片邮戳里使用 HTML 拼接的日期也换成文本节点。
- 验收 vivo S60 的软键盘、底部安全区、选图取消、发送失败、双面卡翻面和返回操作。用模拟数据开发时，明确标注演示状态，并可与实际接口互换。

本分支只添加数据库和客户端接口。PR 13 的 `friends.js`、`friends.css` 由界面分支维护。两个 PR 准备就绪后，再统一接入脚本入口和更新 Service Worker。

## 浏览器接口

从 `assets/chat-api.js` 引入 `createChatApi(app)` 和 `newClientId()`。传入初始化完成的 CloudBase Web JS SDK v3 应用，选 PostgreSQL 环境。调接口失败会抛异常。显示提示时按 `error.message` 中的 `CHAT_…` 值映射成可读文案，SDK 的网络和认证错误可用通用提示。

| 接口 | 返回值或行为 |
| --- | --- |
| `isSignedIn()` | 会话是否存在 |
| `signIn({username, password})` | 登录并返回好友概况 |
| `signOut()` | 退出，界面清空私聊内容并回收图片 URL |
| `getOverview()` | `{me:{id,name,friendCode}, peer:{id,name} 或 null, connection, unreadCount, readThrough, peerReadThrough}` |
| `requestFriend(code)` | 发送申请，返回最新概况，可接受带中划线的好友码 |
| `respondToFriendRequest(accept)` | 接受或拒绝收到的申请，返回最新概况 |
| `listMessages({before, after, limit})` | `{items, more}`，每页按消息 ID 升序。省略游标取最近一页，`before` 取更旧的一页，`after` 补收新消息 |
| `sendText({clientId, text})` | 返回写入后的消息 |
| `sendPhoto({clientId, image, text?, onPhase?})` | `image` 是确认发送后用现有缩图函数得到的 JPEG Blob |
| `sendPostcard({clientId, front, back?, ratio, title?, note?, place?, date?, text?, onPhase?})` | `front` 和 `back` 是已经缩图并校正旋转的 JPEG Blob，`ratio` 是正面宽高比，日期可留空或用 `YYYY.MM.DD` |
| `downloadImage(path)` | 用当前账号鉴权下载私有图片，返回 Blob |
| `markRead(id)` | 对已经显示的最新一条**收到的**消息标记已读，返回概况 |

`connection` 有 `none`、`incoming`、`outgoing` 和 `connected` 四种状态。只有 `connected` 能读取和发送消息。某个账号没有加入两人白名单时，返回 `CHAT_ACCESS_DENIED`。

`onPhase` 依次收到 `uploading`、`sending`。读取和缩图时由界面自己显示准备状态。首次点击发送生成并保留 `newClientId()`。在上传某一面后失败，使用原附件和同一 ID 重试，会跳过已经上传的图。沿用 PR 13 的缩图函数，默认最长边 960 px，单个 JPEG 文件上限 2 MiB。界面可用返回的 Blob 创建临时图片 URL，关闭查看器、离开会话或退出后回收。

每条消息形状如下：

    {
      id: "42",
      clientId: "发送端生成的 UUID",
      senderId: "发送账号 ID",
      createdAt: "带时区的 ISO 日期",
      kind: "text | photo | postcard",
      text: "正文或附言",
      card: { title, note, place, date, ratio } 或 null,
      media: { front: "图片路径", back: "图片路径" 或 null } 或 null
    }

按 `senderId === overview.me.id` 区分发送方。游标是十进制字符串。判断已读可用 `BigInt(message.id) <= BigInt(overview.peerReadThrough)`，仅对自己发送的消息显示标记。

初次进入取最近一页。会话可见时，每 5 秒用最后收到的 ID 补收一次，防止并发轮询。恢复可见和网络恢复时立即补收，遇到 `more` 继续按游标拉取。用消息 ID 去重，同时用 `clientId` 对应本地发送状态。退到后台或离开聊天时停止消息轮询。首版在打开网页时收取消息，浏览器关闭期间的系统推送留待单独设计。

## 云环境配置

1. 用一个专用的腾讯云 CloudBase 上海 PostgreSQL 环境。先核对控制台免费体验额度和开通状态。前端仍可托管在 GitHub Pages。
2. 在 CloudBase 的用户管理里创建两个用户名密码账号。记录 Web 登录后用于 `auth.uid()` 的用户 ID。不在仓库放账号密码、服务端密钥或真实好友码。
3. 以 SQL 管理员在此环境执行 `001-chat.sql`。它创建专用私有桶 `postcard-chat`、按参与人控制的权限和公开给已认证用户的 RPC。RPC 本身还会验证白名单。如果环境已经有同名对象，先核对用途。
4. 以管理员分别给两位账号插入名单。在下面示例中填后台查到的实际用户 ID，并用你自己生成的两组独立六位好友码。仅示例，勿直接把示例码作为真实码。

       insert into postcard_chat.members (slot, user_id, display_name, friend_code) values
         (1, '<第一个账号的 ID>', '<显示名>', '<六位大写字母或数字>'),
         (2, '<第二个账号的 ID>', '<显示名>', '<另一组六位大写字母或数字>');

5. 在 CloudBase 配置 Web 来源 `luck522-1.github.io`。前端初始化 SDK 仅需要公开的环境 ID 和 Publishable Key，管理员密钥留在后台。先在手机的移动数据和 Wi-Fi 验证两个域名均可访问。
6. 用两个独立账号验收：A 输入 B 的码，B 确认，A 发文字，B 回文字。再分别发送普通照片和双面卡。B 关闭网页后重新打开，确认补收成功。验证读取失败有提示、重试不重复入库、未受邀的账号访问不到会话和图片。

上传已开始但未完成的图片会留在专用桶里用于重试。它们在消息写入前对收件人不可见。做环境维护时，先核对 `media_drafts` 是否存在对应消息，再通过 CloudBase 存储管理删除废弃对象。仅删除数据库里的存储元数据会留下实际对象。

官方说明：[Web SDK 初始化](https://docs.cloudbase.net/api-reference/webv3-pg/initialization) · [PG 桶和上传配置](https://docs.cloudbase.net/storage/pg/bucket) · [CloudBase 定价](https://tcb.cloud.tencent.com/pricing)
