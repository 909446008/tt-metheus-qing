# 柏宝绘 · A1111 / Metheus

为 SillyTavern 酒馆正文 `<bbi_image>...</bbi_image>` 提供自动配图卡片，兼容 A1111-compatible、ComfyUI、NovelAI 与 Metheus Local API。基于上游 [ST-BaiBai-Image](https://github.com/stilljy-commits/ST-BaiBai-Image) 0.4.62 魔改，当前版本 `0.4.62+a1111.19`。

![柏宝绘 · 渠道 · A1111](docs/screenshots/channel-a1111.png)
*渠道 · A1111 配置*

![柏宝绘 · 设置](docs/screenshots/settings.png)
*设置*

## 快速安装

在酒馆扩展安装入口填入仓库地址，刷新页面后从魔杖菜单 **柏宝绘** 进入。不要与原版柏宝绘同时启用，两者共享设置与图库。

```text
https://github.com/909446008/tt-metheus-qing
```

<details>
<summary>展开安装前提与上游说明</summary>

- **酒馆客户端**：最低版本 `1.12.13`。
- **构建产物**：仓库已包含 `dist/index.js`，直接安装即可运行；从源码构建见下方「开发校验」。
- **与原版关系**：本仓库替换原版柏宝绘，保留 NAI 与 ComfyUI 原有流程，并增加 Metheus Local API 的裸 RGB SSE 与直连 JPEG 传输支持。上游仓库：https://github.com/stilljy-commits/ST-BaiBai-Image

</details>

## 核心功能

### 渠道与 Metheus Local API

在 **渠道** 页配置后端，支持 A1111-compatible、ComfyUI、NovelAI 与 Metheus Local API。Metheus 方言下可选「酒馆服务端转发 /api/sd」或「页面直连 /generate SSE」，并提供直连优先 JPEG 传输与 Metheus LoRA 目录名配置。

<details>
<summary>展开渠道配置、传输方式与跨网直连</summary>

**Metheus Local API**
1. 在 Metheus App 打开 **Settings → Local picture API**。手机同机使用 `http://127.0.0.1:8081` 不需要开启 LAN；跨设备时才开 LAN，接口无认证，不应暴露在不可信网络。
2. 在 **渠道 → A1111-compatible** 将 **API 方言** 选为 `Metheus Local API`，接口地址填 `http://127.0.0.1:8081`，点 **测试连接**；显示「Metheus Local API 已连通」后启用。
3. **传输方式**：手机同机推荐「酒馆服务端转发 /api/sd（手机推荐）」，由宿主调用 Metheus `/sdapi/v1/txt2img`，返回 PNG JSON；「页面直连 /generate SSE」调用原生 `/generate`，把 RGB 数据在本地封装为 PNG。两种方式发送相同的单图提示词、宽高、步数、种子与可选 LoRA，模型与未下发的采样参数由 Metheus App 当前选择。传输失败不会自动切换或重新提交出图。
4. **直连优先 JPEG 传输**：勾选后使用 Metheus-Qing hex.18+ 的 JPEG 直连（体积约缩至 1/10），不支持时回落裸 RGB。
5. **Metheus LoRA**：每行一项，填 Metheus App LoRA 列表里的目录名（不是 `.safetensors` 文件名），权重 0–2；留空沿用 Metheus App 当前屏幕上的 LoRA。API 不提供 LoRA 清单，目录名需手动核对。
6. **负面提示**：Metheus 没有独立负面 conditioning，默认不把面板 / 画面的 negative 合入正向 prompt，以保持与 Metheus 原生输入一致。勾选「将面板/画面 negative 作为 `avoid: …` 文字追加（会改变正向 prompt）」后才会以文字追加，不等同真正的负面引导。

**A1111-compatible**
标准 A1111、Forge、reForge 等兼容服务使用 `/sdapi/v1` 接口。原扩展中的 Nightmare 默认地址为 `http://127.0.0.1:8820`，标准 A1111 / Forge 常见地址为 `http://127.0.0.1:7860`，以服务自身监听地址为准。认证、模型、采样器、调度器、步数、CFG 与尺寸按服务端支持情况配置。

**跨网直连手机 Metheus-Qing**

链路：`浏览器 → 云服务器 Nginx (HTTPS) → frps → 手机 frpc (WSS) → 手机 127.0.0.1:8081`。生图端口只监听回环，不暴露到 `0.0.0.0`。

1. 部署 [frp](https://github.com/fatedier/frp) 服务端：

```toml
# frps.toml
bindPort = 7000
transport.tls.force = false
auth.method = "token"
auth.token = "<你的FRP连接密钥>"
vhostHTTPPort = 0
```

2. 云服务器 Nginx 与酒馆同域复用 443 端口，增加路径鉴权通道：

```nginx
location ^~ /_metheus/bbi-<自定义生图鉴权Token>/ {
    proxy_pass http://127.0.0.1:35121/;
    proxy_http_version 1.1;
    proxy_set_header Host 127.0.0.1:8081;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 600s;
}
```

未带正确 Token 的请求返回 403。

3. 手机端 `frpc` 配置：

```toml
serverAddr = "<你的云端酒馆域名>"
serverPort = 443
transport.protocol = "wss"
auth.method = "token"
auth.token = "<与服务器一致的FRP连接密钥>"

[[proxies]]
name = "metheus-img-8081"
type = "tcp"
localIP = "127.0.0.1"
localPort = 8081
remotePort = 35121
```

4. 在 **渠道 → A1111-compatible → API 方言** 选 `Metheus Local API`，接口地址填 `https://<你的云端酒馆域名>/_metheus/bbi-<自定义生图鉴权Token>/`，传输方式选「页面直连 /generate SSE」，点 **测试连接**。

**参考**
- Metheus-Qing：https://github.com/zhanghaiqing123/Metheus
- Metheus v0.12.1 Local API 实现：https://github.com/Pixfanthav/Metheus/blob/v0.12.1/app/src/main/java/dev/kroma/open/LocalApi.kt
- Android `usesCleartextTraffic`：https://developer.android.com/guide/topics/manifest/application-element#usesCleartextTraffic

</details>

### 提示词来源与标签协议

在 **设置 → 自动生成 tag → 提示词来源** 选择「副模型分析（原有）」或「正文已有提示词（免副 API）」。正文模式下只提取完整 `<bbi_image>...</bbi_image>` 标签交给出图流程，不再调用副 API 或二次分析正文。

<details>
<summary>展开正文标签语法、MOSS 规范与自定义提示词</summary>

- **正文模式**：让酒馆当前正文生成模型把完整生图提示词写在剧情正文里，每个提示词一组无属性的 `<bbi_image>...</bbi_image>`，不能嵌套同名标签。内部裸文本就是正向提示词，也可用 `<tag>...</tag>` 显式包住；`<nl>...</nl>` 追加另一段自然语言正向描述；`<negative>...</negative>` 为可选排除项；`<size>portrait</size>` 或 `<size>landscape</size>` 选方向，像素尺寸仍由后端设置决定。示例：

```text
<bbi_image>A person reading a book beside a window, warm morning light, a quiet study, medium shot, soft natural colors.<size>portrait</size></bbi_image>
```

- **自动生成图片**：与提示词提取分开控制。关闭时保留图片卡片，可在卡片上手动点「生成」；开启时正文落地后按提取到的标签自动出图。正文里没有完整标签时不会另行分析或补图。
- **MOSS-Image 规范**：仅在 Metheus Local API 方言下拼入自动 tag 请求，普通画面优先连贯 caption，也可用有序 tag 序列；官方实验性 Layout JSON 未接入自动配图协议。NAI 后端只读取 NAI 自己的规范，普通 A1111-compatible 方言不附加 MOSS 规则。
- **自定义提示词**：**设置 → 自定义提示词** 中可单独编辑 NAI 规范与 NAI 思维链、MOSS-Image 规范与思维检查、ComfyUI 规范与思维检查及通用破限词，支持 **恢复默认**。所有后端的自动画面描述要求忠实英文，人名、技术标识与画面中可见原文保持原样；已有自定义规范不会被覆盖，手写提示词不做本地强制翻译。
- **参考**：[OpenMOSS/MOSS-Image README](https://github.com/OpenMOSS/MOSS-Image/blob/a8b4ca1e2b4b6e863fb9ba054addf084fa5a4484/README.md) · [OpenMOSS/MOSS-Image User Guide](https://github.com/OpenMOSS/MOSS-Image/blob/a8b4ca1e2b4b6e863fb9ba054addf084fa5a4484/USERGUIDE.md)

</details>

### 图库、角色管理与请求历史

面板分为 **渠道 / 角色管理 / 图库 / 请求历史 / 设置** 五个页签，覆盖出图队列、角色外观设定、已生成图片与请求记录。窄屏下导航收为图标，再次点当前页可关闭面板。

<details>
<summary>展开页面与设置项</summary>

- **渠道**：A1111-compatible、ComfyUI、NAI 与 Metheus 方言的连接与测试。
- **角色管理**：角色外貌、服装与锚点设定，供自动配图保持一致。
- **图库**：按卡片浏览与导出已生成图片。
- **请求历史**：查看出图请求与错误记录。
- **设置**：自动生成 tag、提示词来源、自定义提示词与运行选项。

</details>

### 开发校验

源码使用 TypeScript + Vue + Vite 构建，产物为 `dist/index.js`。测试使用本地替身，不请求真实模型。

<details>
<summary>展开构建与测试命令</summary>

```bash
npm install
npm run test
npm run build
```

`npm run test` 从当前源码构建离线测试 bundle，运行 A1111 / Metheus API 合约、提示词隔离、设置迁移、图片标签与校验测试；更新 `dist/index.js` 后提交推送。

</details>
