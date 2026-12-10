# cnrkuo/yato-judge

[![CI 狀態](https://img.shields.io/github/actions/workflow/status/cnrkuo/yato-judge/ci.yaml)](https://github.com/cnrkuo/yato-judge/actions/workflows/ci.yaml)
[![版本發布](https://img.shields.io/github/v/release/cnrkuo/yato-judge)](https://github.com/cnrkuo/yato-judge/releases/)
[![授權條款](https://shields.io/badge/license-Apache%202.0-blue)](https://github.com/cnrkuo/yato-judge/blob/master/LICENSE)
[![codecov](https://codecov.io/gh/cnrkuo/yato-judge/branch/master/graph/badge.svg)](https://codecov.io/gh/cnrkuo/yato-judge)

[English](README.md) | 正體中文

**YATO Judge** 是 **Y**et **A**nother **T**rashy **O**nline **Judge** 的縮寫，一套為學校電腦教室打造的開源線上評測系統，支援多種程式語言。網站本身是以 TypeScript 開發的全端應用程式（[React Router](https://reactrouter.com/) + [NestJS](https://nestjs.com/) + [oRPC](https://orpc.dev/)），每份提交都會由 [Go](https://go.dev/) 撰寫的評測常駐程式（judge daemon）放進 [nsjail](https://github.com/google/nsjail) 沙箱中執行。

## 示範網站

示範網站在 <https://yato.cnrkuo.cc>，跑在洛杉磯一台 4C4G 的 VPS 上（Ubuntu 24.04）。快速預覽：

![首頁](https://upload.cc/i1/2026/12/08/92TaLj.png)
![題目頁面](https://upload.cc/i1/2026/12/08/HKnqv8.png)
![提交頁面](https://upload.cc/i1/2026/12/08/ijeUFH.png)

## 部署

用 [Docker Compose](https://docs.docker.com/compose/) 來跑 YATO 是最簡單的方式：安裝 [Git](https://git-scm.com/)、[Docker](https://www.docker.com/) 與 Docker Compose 之後，照著〈[Starting YATO on a server](docs/getting-started.md#starting-yato-on-a-server)〉一節操作。Ubuntu 24.04 以上版本在安裝前，還要先調整[一項核心設定](docs/getting-started.md#ubuntu-2404-needs-one-kernel-setting-first)，全部完成後再設定[反向代理](#反向代理)。

YATO 在任何支援 Docker 的 x86_64 環境下都應該能正常運作，不過我們推薦 **Debian 13** 或 **Ubuntu LTS**：我們的測試與自架的站台，主要就是在這些平台上進行。YATO 也可以手動安裝，但專案還在開發初期，我們目前不建議這麼做，詳細的安裝指南不久後會發布。

### 從發布包安裝

有版本發布之後，x86_64 伺服器只需要 Docker 就夠了，不必 clone 專案，也不必自行建置，發布的映像檔也只有 `linux/amd64` 一種。請從 [Releases 頁面](https://github.com/cnrkuo/yato-judge/releases)下載 `yato-vX.Y.Z.tar.gz`，再[執行發布包內附的腳本](docs/getting-started.md#running-the-script)。指令裡出現 `compose.prod.yaml` 或 `.env.production` 時，請在 `yato/` 目錄內執行。

升級之前請先備份資料庫，因為系統啟動時會執行資料庫遷移（migration）。〈[Operating the instance](docs/diving-deeper/operating.md#design-decisions)〉一節說明升級流程，以及其他需要備份的項目。

## 反向代理

網站**必須**透過 TLS 反向代理對外提供服務，〈[Serving the site through TLS](docs/getting-started.md#serving-the-site-through-tls)〉一節有 Caddy 的設定範例，並說明什麼情況下要設定 `TRUSTED_PROXIES`：這個變數除了規範 `X-Forwarded-For`，也規範 `X-Forwarded-Proto`。該設而未設時，表單會被拒絕。

如果反向代理跑在 Docker host 上，而 `WEB_BIND` 綁定的範圍大於 loopback，可以把 `TRUSTED_PROXIES` 設成 `gateway`：

- 在 rootless Docker 或 Docker Desktop 上**不要**這樣設：這類環境裡，直接連上網站的訪客看起來也會像來自 gateway，因此可能假冒成任何位址。請改把 `WEB_BIND` 綁在 loopback 上。
- `gateway` 只代表 IPv4 閘道。如果反向代理是走 IPv6 連到 web 容器（Docker Compose 預設不啟用），請列出它連線時的來源位址。

觸發速率限制的請求會收到 HTTP 429（Too Many Requests），訊息會註明要等幾分鐘。清除計數的方式，請見〈[Troubleshooting a stuck site](docs/diving-deeper/operating.md#troubleshooting-a-stuck-site)〉。

## 發布

推送一個版本標籤，剩下的交給工作流程處理，細節見〈[Releasing a version](docs/diving-deeper/operating.md#releasing-a-version)〉。首次發布之後，要到套件設定手動把 `ghcr.io/cnrkuo/yato-judge/{api,web,judge}` 三個套件設為公開：GitHub 建立套件時會把它們設成私有。

## 致謝

&copy; 2026 Conor Kuo 等人，採用 [Apache 2.0](https://github.com/cnrkuo/yato-judge/blob/master/LICENSE) 授權。  
滿懷熱情為開源社群打造，並在 [Claude Code](https://claude.com/product/claude-code) 的協助下完成。

特別感謝 [Sky Online Judge](https://github.com/TFcis/SkyOnlinejudge) 帶來架構上的靈感。
