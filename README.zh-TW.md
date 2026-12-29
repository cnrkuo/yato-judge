# cnrkuo/yato-judge

[![CI 狀態](https://img.shields.io/github/actions/workflow/status/cnrkuo/yato-judge/ci.yaml)](https://github.com/cnrkuo/yato-judge/actions/workflows/ci.yaml)
[![版本發布](https://img.shields.io/github/v/release/cnrkuo/yato-judge)](https://github.com/cnrkuo/yato-judge/releases/)
[![授權條款](https://shields.io/badge/license-Apache%202.0-blue)](https://github.com/cnrkuo/yato-judge/blob/master/LICENSE)
[![codecov](https://codecov.io/gh/cnrkuo/yato-judge/branch/master/graph/badge.svg)](https://codecov.io/gh/cnrkuo/yato-judge)

[English](README.md) | 正體中文

**YATO Judge** 是為學校電腦教室打造的開源線上程式碼判題系統，支援多種程式語言，名稱是 **Y**et **A**nother **T**rashy **O**nline **Judge** 的縮寫。網站本身是以 TypeScript 開發的全端應用程式（[React Router](https://reactrouter.com/) + [NestJS](https://nestjs.com/) + [oRPC](https://orpc.dev/)），每份提交都會由 [Go](https://go.dev/) 撰寫的判題常駐程式放進 [nsjail](https://github.com/google/nsjail) 沙箱中執行。

## 示範網站

示範網站是 <https://yato.cnrkuo.cc>，跑在一台美國洛杉磯的 Ubuntu 24.04 4C4G VPS 上。以下是截圖預覽：

![題目頁面（題敘，深色）](https://upload.cc/i1/2026/12/15/1uSOHI.png)
![題目頁面（程式碼編輯器，深色）](https://upload.cc/i1/2026/12/15/3VicH9.png)
![提交結果頁面（深色）](https://upload.cc/i1/2026/12/15/cjvEkS.png)
![提交紀錄頁面（深色）](https://upload.cc/i1/2026/12/15/BEs8S6.png)
![題目頁面（題敘，淺色）](https://upload.cc/i1/2026/12/15/j87MSF.png)
![題目頁面（程式碼編輯器，淺色）](https://upload.cc/i1/2026/12/15/b0u7fB.png)
![提交結果頁面（淺色）](https://upload.cc/i1/2026/12/15/9yfnBq.png)
![提交紀錄頁面（淺色）](https://upload.cc/i1/2026/12/15/WcFvGi.png)

## 部署

在 x86_64 架構的 Ubuntu 22.04、24.04、26.04 或 Debian 12、13 上，一行指令就能安裝 YATO：

```sh
curl -fsSL https://github.com/cnrkuo/yato-judge/releases/latest/download/install.sh | sh
```

伺服器上如果沒有 `curl`，可以把 `curl -fsSL` 換成 `wget -qO-`，如果沒有 `sudo`，請先用 `su -` 切換成 root。

安裝程式會先檢查伺服器，詢問網站名稱、哪些人會使用網站，以及站長帳號的資料，再把所有答案列在同一個畫面上，按下 Enter 之前不會更動伺服器。按下 Enter 之後，安裝程式才會視需要安裝 Docker，套用 [Ubuntu 24.04 需要的核心設定](docs/getting-started.md#ubuntu-2404-needs-one-kernel-setting-first)，把 YATO 解壓縮到 `/opt/yato`，設定 HTTPS，最後實際打開網站，確認能正常使用。整個安裝過程見〈[Starting YATO on a server](docs/getting-started.md#starting-yato-on-a-server)〉。

只供校內使用的網站通常會自行產生憑證，[電腦教室的電腦](docs/getting-started.md#lab-computers)要先信任這張憑證，才不會出現警告。

安裝完成後，在伺服器上執行 `yato status` 就能確認一切是否正常。升級 YATO 或修改答案時，重新執行上面的安裝指令即可，細節見〈[Operating the instance](docs/diving-deeper/operating.md)〉。

每個答案都可以事先用參數或環境變數指定，加上 `--yes` 後，其餘問題會採用預設值，所以也能[在無人操作的情況下安裝](docs/getting-started.md#installing-without-questions)。YATO 在任何支援 Docker 的 x86_64 環境下都應該能正常運作，但筆者強力推薦 **Debian 13** 或 **Ubuntu LTS**，因為我們的開發測試與自架站台主要都跑在這兩個發行版上。

### 從發布包安裝

發布的映像檔只支援 `linux/amd64`。如果想改用手動方式執行發布版本，請從 [Releases 頁面](https://github.com/cnrkuo/yato-judge/releases)下載 `yato-vX.Y.Z.tar.gz`，再[執行發布包內附的指令稿](docs/getting-started.md#running-a-downloaded-bundle-by-hand)。指令裡出現 `compose.prod.yaml` 或 `.env.production` 時，請在 `yato/` 目錄內執行。

升級之前請先備份資料庫，因為系統啟動時會執行資料庫遷移。升級流程和其他需要備份的項目，見〈[Operating the instance](docs/diving-deeper/operating.md#design-decisions)〉。

## 反向代理

網站**必須**透過 TLS 反向代理對外提供服務，安裝程式會設定好 Caddy 來負責。〈[Serving the site through TLS](docs/getting-started.md#serving-the-site-through-tls)〉一節有 nginx 和 Caddy 的設定範例，並說明什麼情況下要設定 `TRUSTED_PROXIES`。這個變數規範 `X-Forwarded-For` 和 `X-Forwarded-Proto`，該設而未設時，表單會被拒絕。

如果反向代理跑在 Docker host 上，而 `WEB_BIND` 綁定的範圍大於 loopback，可以把 `TRUSTED_PROXIES` 設成 `gateway`：

- 在 rootless Docker 或 Docker Desktop 上**不要**這樣設：這類環境裡，直接連上網站的訪客看起來也可能像來自 gateway，進而假冒成任何位址。請改把 `WEB_BIND` 綁在 loopback 上。
- `gateway` 只代表 IPv4 閘道，如果反向代理是走 IPv6 連到 Web 容器（Docker Compose 預設不啟用 IPv6），請列出反向代理連線時的來源位址。

觸發速率限制的請求會收到 HTTP 429 (Too Many Requests) 錯誤，訊息會註明要等幾分鐘。清除計數的方式，請見〈[Troubleshooting a stuck site](docs/diving-deeper/operating.md#troubleshooting-a-stuck-site)〉。

## 發布

推送版本標籤後，剩下的交給工作流程處理，細節見〈[Releasing a version](docs/diving-deeper/operating.md#releasing-a-version)〉。GitHub 建立套件時會設成私有，因此首次發布之後，要到套件設定手動把 `ghcr.io/cnrkuo/yato-judge/{api,web,judge}` 三個套件設為公開。

## 致謝

&copy; 2026 Conor Kuo 等人，採用 [Apache 2.0](https://github.com/cnrkuo/yato-judge/blob/master/LICENSE) 授權。  
滿懷熱情為開源社群打造，並在 [Claude Code](https://claude.com/product/claude-code) 的協助下完成。

特別感謝 [Sky Online Judge](https://github.com/TFcis/SkyOnlinejudge) 帶來架構上的靈感。

C++ 參考手冊是 [cppreference.com](https://en.cppreference.com/) 的離線版，由 [PeterFeicht/cppreference-doc](https://github.com/PeterFeicht/cppreference-doc) 打包，著作權屬於 cppreference.com 及其貢獻者，採用 [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) 與 [GFDL](https://www.gnu.org/licenses/fdl.html) 授權。
