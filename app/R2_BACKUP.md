# V7.5.1 第四阶段 · Cloudflare R2 异地备份（未启用）

**目前只有代码、模板和模拟验收。** 没有登录 Cloudflare、创建桶、配置凭据、安装服务、上传正式数据或实测公网。先完成[本地持续备份验收](PRODUCTION_BACKUP.md)，再另行授权 R2。异地故障不应阻止本地备份和写作；原发布前 GPG 备份仍独立保留。

## 日常使用与灾难恢复

用户仍只需保管同一个 `shanwai-backup.key`（离线安全副本）、打包的 `restore.py` 和[恢复说明书](恢复说明书.md)。另须能独立登录 Cloudflare 取回文件；丢失 R2 访问凭据可以重新签发，丢失解密密钥则无法恢复。

1. 从私有桶 `shanwai-private-backups` 找到 `v1/首个全量编号/full-所选全量编号/points/`。每周全量使用独立目录。**只有出现 `index` 的时间点才是候选**，不要仅下载最新一层。下载该全量目录下整个 `points/`，放进新目录 `backup/`，保留数字原名。如有未传完的较新目录，请明确指定已完成的 `--stamp`，不要自动降级。
2. 也可在独立下载机使用同版 `scripts/r2_download.py` 和 `scripts/r2_s3.py`。在全新 0700 工作目录准备仅本人可读的 `r2-read.json`：仅含 `account_id`、`access_key_id`、`secret_access_key` 和正整数 `max_bytes`（本次下载字节上限）。只用指定桶的 **Object Read** 临时凭据，不使用上传账号，不在此处存解密密钥。运行 `python3 -I -B r2_download.py --list`，再运行 `python3 -I -B r2_download.py --download 19位编号`。它分页列举、下载所选全量组从起点到该编号的密文，包括可能已不再引用的对象。下载失败保留 `download.incomplete/`，换全新目录重试；不会覆盖 `backup/`。
3. **只把 `backup/` 带到离线恢复机**，不要复制 R2 凭据。用原来的 `python3 -I restore.py`，或加 `--stamp 编号 --sha256 独立记录的索引摘要`。下载成功不代表认证成功，以离线恢复、SQLite 和媒体复核通过为准。旧授权代次不恢复，恢复副本不直接上线。账号失陷或完整目录回滚只能靠外部可信记录发现。

## 传输与安全边界

- 本地封存时，利用已有密文回读认证计算 SHA256，生成 `transport-摘要` 本机清单（仅编号、长度和密文摘要，不含媒体名、明文哈希或密钥）。与 `ready-` 一并原子发布，不改 SWPOINT 格式。清单不上传；其摘要用于发现意外损坏，不是防本机管理员篡改的签名。上传器信任隔离的本地封存进程，不能自行解密。旧点没有清单时不补扫、不改写；须从新版另行批准的独立全量开始。
- 上传器仅见只读密文仓。用根配置固定首个全量编号及独立索引摘要，从该点按顺序每次最多复制一个点。仅允许数字对象和加密 `index`；排除 `pending-`、传输清单、网站、配置、凭据及原始 GPG 归档。所有直接依赖按原编号复用，**全部远端回读 SHA256 和长度核验后才提交索引**，索引也回读成功才记入本机完成表。空转不发请求；历史完成记录不是远端仍健全的证明，须定期 `audit` 和离线恢复。
- 使用 Python 标准库 HTTPS、S3 SigV4、区域 `auto`，直连核准账号的 `*.r2.cloudflarestorage.com`，固定桶、不跟随跳转。不支持自定义端点、临时会话令牌或特殊管辖区端点。单对象 PUT 和分片完成均用 `If-None-Match: *`，409/412 必须重新回读完全一致才接受。无删除、覆盖、配置桶或生命周期操作。
- 大于 16 MiB 的密文使用等长分片（末片除外），每片成功后将上传 ID 和 ETag 写入独立本机 SQLite。重启时重用已确认的片，ID 过期则下次重新开始。ETag 只用于完成分片，不作整体校验。网络超时、429 和指定 5xx 最多尝试 3 次；不盲重放分片初始化和已写部分文件的下载。中断后重查对象，重新回读验证，**不支持下载断点续传**。未完成分片的费用和过期规则需上线前另核，不自动清理。

## 启用前清单（每项生产操作须先确认）

1. 在独立故障域配置专用私有 **R2 Standard** 桶，禁公共 `r2.dev`、自定义域名和其他公开入口；不与网站公开媒体混用。建议先确认 30 天 Bucket Lock，禁自动删旧。增量引用可能早于索引创建日期；锁过期也不能按文件年龄裁剪依赖。桶级 Object Read & Write 仍包含删除能力，**必须限制到单桶，不给予改锁、管理桶或账号权限**。锁不能防有权修改规则的管理员。独立保管账号恢复码和可信摘要。
2. 另行批准独立非登录用户和同名组 `shanwai-r2`，无附加组。沿用本地已验收的同版 root 控制脚本目录，再安装 `r2_sync.py`、`r2_transfer.py`、`r2_s3.py`。用 `backup-units/r2-archive.mount.in` 替换十进制 `R2_UID` 与 `BACKUP_UID`，单元名由 `systemd-escape --path --suffix=mount /run/shanwai-r2/archive` 得到。仅把 `/var/backups/shanwai/continuous` 的备份 UID 在此只读视图映射为 R2 UID。固定源、挂载根、权限、文件系统与无子挂载要求同本地备份。需实测原仓不可写、源数据和解密密钥不可访问，不能改用网站/本地备份账号或 root 上传。
3. `/etc/shanwai-r2/` 及配置由 root 控制。`approval.json`（0640、组 `shanwai-r2`）参考 `backup-units/r2-approval.json.example`，默认禁止。`first` 为本版首个获准独立全量的编号字符串，`first_sha256` 为其可信索引摘要。确认 `account_id`、`max_bytes`、`mode` 后才可改为 `enabled: true`。`r2.json`（root 0400）只含 `access_key_id` 与 `secret_access_key`，由 `LoadCredential` 注入。不要放进参数、环境、仓库或日志。换仓或换密钥须使用独立新基线，不能直接复用原队列。
4. `shanwai-r2.service` 使用独立私有 `/var/lib/shanwai-r2/` 串行锁和检查点。先 `plan`（只读、不发网络请求；单元启动前 systemd 仍需加载凭据和挂载），审核 `projected_bytes`。`max_bytes` 限制该前缀按本机成功点及待传点计算的密文字节，不是账户配额；不含其他前缀、未完成上传、请求费用和未来增长。预算不足拒绝新点，不删除旧点。按一周一次全量及约 27 次增量估算月增长，另计服务器出口流量。每个新点都回读全部引用，须评估请求数、带宽和时长。
5. 先在授权的**独立测试桶和虚构站点**实测签名、锁、断网、重启续传、只读下载、跨机恢复及开销。正式首次 `sync`、首次 `audit`、取回恢复与启用 `shanwai-r2.timer` 均另行确认。`audit` 只回读最近已完成点及全部依赖，不上传。定时器每小时约 07/22/37/52 分检查，错过只补一轮；正常仍跟随本地 6 小时增量、7 天独立全量。CPU 40%、内存 224 MiB、交换 32 MiB、超时 90 分钟。大仓重试会重新回读先前对象；若单次验证无法在超时内完成须暂停评估，不跳过校验。

退出 0 正常，1 失败，2 有积压、过期、预算警告或退避。`verified_stamp` 为已回读的源快照时间，`completed_ns` 为异地完成时间，`pending` 为未同步点数，`overdue` 表示没有已验证点或快照已满 8 小时。连续任务失败从 30 分钟退避到最多 6 小时，状态库保留失败类别及未完成尝试；锁、挂载、凭据等前置失败还要看单元退出状态。远端不符、权限失效或积压持续增加时暂停调度、保留两端、核查独立摘要，不强行覆盖。没有自动外部告警。

## 隔离验证

从 `app/` 使用项目 Node 24 和受限 scope 串行运行 `python3 -B tests/recovery.py --r2`。以进程内 S3 模拟端替换 HTTPS 连接，检查签名请求、条件写入、限额、分片重启、退避、损坏阻断、分页下载和独立工具恢复。没有访问真实 R2。参考 Cloudflare [S3 兼容性](https://developers.cloudflare.com/r2/api/s3/api/)、[条件操作](https://developers.cloudflare.com/r2/api/s3/conditional-operations/)、[分片上传](https://developers.cloudflare.com/r2/objects/upload-objects/)、[保留锁](https://developers.cloudflare.com/r2/buckets/bucket-locks/)。
