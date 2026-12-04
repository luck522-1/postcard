# 注册和多位好友接入

在已有的 001-chat.sql、002-profile.sql 环境上执行 003-friends.sql，然后发布本分支的页面。迁移在单个事务中完成，保留旧成员、好友码、已接受的关系、聊天记录和已读进度。迁移文件执行一次，失败会回滚整个事务。

## 控制台准备

1. 进入现有 CloudBase 环境，在「身份认证 → 登录方式」启用邮箱验证码注册和邮箱密码登录。配置可用的邮件发送服务，保留现有用户名密码登录。
2. 确认网页来源包含实际访问域名和预览域名。
3. 使用 PostgreSQL SQL 编辑器的管理员角色执行 003-friends.sql。
4. 在 SQL 编辑器验证下面的查询返回两列 true。

```sql
select
  to_regprocedure('public.postcard_chat_join(text)') is not null as registration_ready,
  to_regprocedure('public.postcard_chat_social_messages(text,bigint,bigint,integer)') is not null as conversations_ready;
```

5. 发布页面，用三个独立浏览器会话验收。第三个账号通过页面邮箱注册，输入邮件收到的验证码完成注册，自动获取独立好友码。

当前沿用 CloudBase Web SDK 3.11.2。注册使用 signUp 返回的 data.verifyOtp({token})，邮箱或用户名都可用于密码登录。邮件发送功能和真实跨设备行为需要在实际环境中验收。

官方文档

- https://docs.cloudbase.net/api-reference/webv3/authentication
- https://docs.cloudbase.net/authentication-v2/method/username-login
- https://docs.cloudbase.net/changelog/updates/auth-email-sms-limit

## 验收

- 新注册用户有独立好友码，无需管理员录入 members。禁用账号继续无法访问。
- A 加 B、A 加 C，B 与 C 分别接受。反向申请继续等待原申请接收者确认。
- A 分别发送文字、普通照片和双面明信片。B 只能看到 AB 会话及附件，C 只能看到 AC 会话及附件。拒绝申请后可重新申请。
- 刷新、切换好友、离线失败后重试，消息仍在原会话中。正在发送时会提示稍后切换，避免中断发送。
- B 的已读只影响 AB。对 AC 的读取、已读或附件请求，B 均无法获得内容。
- 从收藏册寄卡时先选择收件人。核对标题、附言、正反面、头像和昵称。
- 在 vivo 真机验证注册验证码输入、好友码输入、聊天键盘开合与返回，确认发送和确认按钮可见。

## 本地回归测试

安装测试依赖后运行数据库权限和迁移测试。

```sh
npm install --no-save --package-lock=false @electric-sql/pglite
node tests/friends-database.mjs
```

模拟模式 ?chat=mock 可测试三个标签页，内置账号为 xiaoman / demo1234、aqing / demo1234。模拟注册验证码为 123456，仅用于本地界面。真实模式使用邮箱实际收到的验证码。

多会话接口保持原来返回值的 me、peer、connection 等字段，并新增 socialVersion 和 conversations。新的 social_* RPC 显式接收 p_peer，在事务内验证双方已接受好友关系。旧接口继续选择最早接受的好友，兼容更新前打开的页面。媒体草稿在准备阶段绑定收件人，相同 clientId 无法换人重试。
