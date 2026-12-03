# Native Windows PostgreSQL 17 tool source — 2026-12-03

Bounded tool research only. The PostgreSQL official Windows page and EDB binary listing returned HTTP 200. EDB lists Windows x86-64 binaries for PostgreSQL **17.12**, packaging revision **2** from the checksum filename. The official SHA-256 sidecar was retrieved. The archive was not requested, downloaded, extracted, installed, or executed.

| Item | Observed value |
| --- | --- |
| Distribution publisher | EDB / EnterpriseDB, linked by the PostgreSQL project |
| PostgreSQL version | 17.12 |
| Package filename | `postgresql-17.12-2-windows-x64-binaries.zip` |
| Exact official launcher | [EDB getfile launcher, fileid 1260728](https://sbp.enterprisedb.com/getfile.jsp?fileid=1260728) |
| Published SHA-256 | `520c8c6f19abb3b31fa83ec5e486e2f769eedd7593d94e60a7cda8a5bfb4df91` |
| Official checksum source | [EDB SHA-256 sidecar](https://get.enterprisedb.com/postgresql/postgresql-17.12-2-windows-x64-binaries.zip.sha256) |
| Exact archive size | Unknown; absent from inspected listing |
| Launcher / archive reachability | Not probed; launcher extracted from official HTML |
| Final redirect / CDN URL | Unknown; no URL guessed |
| Archive cryptographic verification | Not performed; no archive bytes obtained |
| EXE / DLL signer and certificate issuer | Unknown; no binaries obtained |
| Visual C++ x64 runtime availability | Unknown; host runtime not inspected |

The sidecar returned exactly:

```text
520c8c6f19abb3b31fa83ec5e486e2f769eedd7593d94e60a7cda8a5bfb4df91  postgresql-17.12-2-windows-x64-binaries.zip
```

Sources and access evidence:

1. [PostgreSQL official Windows downloads](https://www.postgresql.org/download/windows/) — HTTP 200; explicitly links an EDB ZIP archive of binaries without the installer. The page says EDB tests PostgreSQL 17 on Windows Server 2022/2019 and generally expects comparable desktop releases to work.
2. [EDB PostgreSQL binaries listing](https://www.enterprisedb.com/download-postgresql-binaries) — HTTP 200; Version 17.12, Windows x86-64 row contains the exact launcher and checksum sidecar above. EDB describes these as archives of files installed by its installers.
3. [EDB checksum sidecar](https://get.enterprisedb.com/postgresql/postgresql-17.12-2-windows-x64-binaries.zip.sha256) — the text-fetch tool failed with a small-text quality error (direct response reported text/plain, 110 bytes). A read-only curl.exe GET of the same URL using --fail returned the exact checksum body and exit code 0. HTTP status and headers were not printed by that fallback.

Three distinct URLs were fetched. Search was performed separately before page fetches; noisy search snippets were not used as evidence. No browser, credential, native database, remote database, Docker, WSL, container, or virtual machine was accessed. Only the two authorized new research files were written.

The root agent can use the exact official launcher to obtain redirects and access metadata, then download with its own script. Record status, final URL, Content-Length when available, actual saved byte length, ETag and Last-Modified. Compare the archive's computed SHA-256 to the published value **before extraction or execution**. This publisher checksum was delivered over HTTPS; no detached signature or independent signing chain was retrieved.

After separately authorized extraction, Windows Get-AuthenticodeSignature can inspect each executable and DLL without running PostgreSQL. Record Status and SignerCertificate Subject/Issuer/Thumbprint plus timestamp certificate. EDB is the distribution publisher; that does not establish the exact Authenticode signer or imply that every bundled third-party DLL is signed. An unsigned DLL needs a recorded classification, not an invented signer. Visual C++ x64 redistributable dependency and installed version remain follow-up checks; this research neither establishes that dependency for this package nor confirms that the runtime is present. No runtime installation is proposed here.

A native portable route is officially offered, but archive access, size, extraction layout, dependency readiness, process startup, and AnyGrok real PostgreSQL acceptance remain unproven. A new temporary data directory and foreground process, without service registration, belong to the root's later authorized validation.

## 中文

本次仅完成有界、只读工具来源调查。PostgreSQL 官方 Windows 页面和 EDB 二进制列表均返回 HTTP 200；EDB 当前列出 Windows x64 的 PostgreSQL **17.12**。上表保留官方启动下载链接及实际取得的 SHA-256。未请求或下载 ZIP，也未解压、安装、启动 PostgreSQL、创建数据库或注册 Windows 服务。

三条已抓取 URL 的额度用于官方说明、EDB 列表及校验值。因此 ZIP 的实际可达性、精确字节数、最终重定向地址均仍未知。EDB 是发行来源；实际 EXE/DLL 的签名主体、证书颁发者及时间戳必须在后续获准取得二进制后逐项验证，不能由发行者名称推断。VC++ x64 运行库是否必需及本机是否已装也未核实。

根代理应使用上表原样取得的官方启动链接，通过自己的脚本保存访问元数据及文件长度，下载后先计算 SHA-256 并与发布值精确比对，再决定后续解压和原生临时数据目录验收。本报告没有声称已完成压缩包密码学验证或 AnyGrok 真实 PostgreSQL 验收。
