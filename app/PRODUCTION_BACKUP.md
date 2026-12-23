# V7.5.1 第三阶段 · 持续备份启用与恢复手册

**未安装、未启用，不能算作已具备生产备份。** 本阶段仅交付 `scripts/production_backup.py`、`backup-units/` 和隔离验证。持续备份复用[在线引擎](ONLINE_BACKUP.md)，不是原有的发布前停写、全数据目录 GPG 归档、SHA256 和解密逐项比对流程；后者继续保留，不能互相替代。这里不提供清理、上线、切换或上传命令。

第四阶段已补充[Cloudflare R2 异地备份与独立下载](R2_BACKUP.md)，仅模拟验收。若使用新版封存逻辑，每个在线点还会生成一份仅供本机使用的 `transport-摘要` 清单。没有启用联网或自动上传。

## 已验证与未验证

在 `app/` 用项目 Node 24 和 Python 3.13，`umask 077`、禁 core、限额串行执行 `python3 -B tests/recovery.py --production` 和 `python3 -B tests/recovery.py --online`。前者使用随机实验室、虚构 WAL 和密钥，替换主机身份、挂载信息、审批和凭据读取边界；`systemd-analyze verify` 使用独立虚构根目录，不安装或启动单元。后者验证并发保存、检查点、媒体冲突、退避和回退门槛。

**不代表实际内核、文件系统、凭据视图、只读 WAL 或真实容量已验收。** 单独授权后，先在独立测试机按下列固定布局用纯虚构站点验证重启、只读挂载、写入及检查点、权限、超时、漏跑和恢复，再决定是否配置生产。任一不兼容即停，不改用 root、放开目录权限、跳过 WAL 或改为可写源。

## 固定布局（供审核，不自动配置）

- 仅支持同一台主机上根为 `/` 的本地 ext4/XFS，三个来源必须是同一文件系统上的不同实体目录，根路径各级不得为链接、别名或可由不可信用户写入；无子挂载、叠挂或嵌套。管理员须先查实际挂载与属主；入口核对 `mountinfo` 的设备、文件系统、根路径、目标路径、读写标志以及目录身份。非该布局拒绝，不做路径参数或环境变量回退。
- 只使用已有 `shanwai` 账号和同名主组，无附加组、无能力。网站、本地备份和 R2 仍为不同进程，不共用凭据。`/run/shanwai-continuity` 为 root 控制、运行账号可遍历、不可写；重启后也须满足。正式脚本目录 `/usr/local/lib/shanwai-backup/` 及各级父目录为 root 控制；只安装经核对的同版 `production_backup.py`、`online_backup.py`、`online_source.py`、`backup_policy.py`、`continuity.py`、`recovery.py`、`vault.py`、`site_schema.py`，文件 root 所有、不可由服务写入。使用系统 `/usr/bin/python3 -I -B` 和已验收的 cryptography。不要从工作区、网站可写目录或虚构实验室执行生产任务。

| 宿主路径 | `/run/shanwai-continuity/` 下视图 | 要求 |
|---|---|---|
| `/opt/shanwai/data` | `source` | `source.conf` 只在任务内只读绑定。数据根私有，源文件属于 `shanwai`，不改原属主、模式或 ACL。 |
| `/var/backups/shanwai/private/continuous` | `archive` | 新建专用 0700 目录，`shanwai` 所有，预置同属主空普通文件 `.online-v1`；只另允许 `pulse` 和 `points/`。禁止绑定上级 GPG 目录。仅 full/tick 视图可写。 |
| `/var/lib/shanwai-backup/restore` | `restore` | 只供 restore/gate；每次须另行预建独立、全新、空、0700、`shanwai` 所有的目录，禁止网站访问。旧结果另行隔离保管，不复用、不覆盖。 |

按 `backup-units/backup.tmpfiles.in` 核对**新目录**，不得套用到既有数据或 GPG 归档。归档、恢复和上传队列均置于 root 0700 父目录内，网站即使同 UID 也不能通过宿主路径直接穿越；仅由 systemd 在对应任务的私有挂载空间内绑定子目录。无需新账号、常驻挂载或 ID 映射。恢复目录和仓库标记不自动创建。不要在网站服务中配置备份凭据。

**同 UID 不等同于独立账号隔离。** 要求 systemd 257+ 的私有 PID 空间、只读系统、禁调试系统调用；脚本在取凭据前关闭可转储标志，检查宿主别名权限和绑定来源。仍有同 UID 信号干扰、启动窗口等风险。启用前用虚构凭据检查网站侧不可访问任务凭据、私有目录或通过 `/proc/<pid>/root`、`fd` 读取运行中任务，R2 侧不能访问站点数据；若不满足就停止接入。

`shanwai-backup@.service` 仅接受下表实例。将所列片段按原文件名组合到相应 `shanwai-backup@动作.service.d/`，`read-only.conf` 必须先于 `restore.conf` 加载。缺片段、顺序错误或视图错误会拒绝运行。定时器只关联 tick，默认不启用。

| 动作 | 片段 | 审批中额外字段 |
|---|---|---|
| `preflight` | source、read-only | release |
| `full`、`tick` | source | release |
| `status`、`plan` | read-only | 无 |
| `restore` | read-only、restore | stamp、sha256 |
| `gate` | source、read-only、restore | release、stamp、sha256 |

## 审批、密钥与启用顺序

1. **先确认密钥及保管人。** 使用独立高熵 32 字节随机二进制密钥，不能用密码、站点、GPG 或演练密钥。主机密钥 `/etc/shanwai-backup/archive.key` 仅 root 可读、0400、普通单链接文件；由 systemd `OpenFile=` 传入只读文件描述符，校验来源、属主及权限后读取并关闭，不在 `/run/credentials` 放置同 UID 可读的副本，不用 stdin、参数、环境明文或 Git。独立离线异地保存可恢复的密钥副本及对应代次，演练取回。**密钥丢失即不可恢复；泄露后换钥也不能保护旧副本。**
2. `/etc/shanwai-backup/` 为 root 控制，`shanwai` 组仅可遍历。`approval.json` 为 root 所有、0640、`shanwai` 组可读，使用原子配置更新。示例默认 `enabled: false`。授权后才设置布尔 `enabled: true`、单个 `allow` 动作、`key_sha256`（密钥原始字节的 SHA256 小写十六进制）和表中字段；拒绝多余字段。`allow: tick` 也允许 status/plan，保留 release。`release` 是管理员已核实的实际运行 Git 完整 40 位提交，不从 main 或 current 猜测。`stamp`、`sha256` 是外部可信记录中的 19 位编号字符串和索引摘要。**改程序版本前暂停调度，重新核实配对，不能沿用旧配置。**
3. 另行授权后，在低峰先单次 `preflight`：只读检查 WAL/SHM、授权文件元数据、数据库和媒体引用、文件可读性及空间，不创建备份。须有正在使用且可读的 WAL/SHM；不打开 `.auth-epoch` 内容。`required_bytes` 含全量、独立恢复及 3 GiB 余量；`gate_required_bytes` 另计一份恢复，`gate_low` 时不得安排 gate。核对其他业务用量和之后一周增长；预算非配额。10 GiB 警戒或空间不足先处理，不填盘测试。
4. **首次 full、首次恢复、定时启用分别确认。** 批准 `full` 后单次运行，另存成功 JSON 中的编号、摘要、程序版本与时间，检查耗时、峰值、WAL 增长和写作影响。改批 `restore`，使用独立保管的密钥及摘要验证全新离线副本。通过后才考虑批准 `tick` 并启用 `shanwai-backup.timer`；空仓定时任务拒绝自行初始化。随后验收心跳、首个增量、其依赖恢复及首个周全量。不要把首个 full 后尚未出现心跳的状态当成定时成功。
5. 轮换先暂停、保全原仓和旧密钥、核对离线恢复；用**全新独立仓**和新指纹重复首次全量与恢复，不混用代次。旧仓仍须用旧密钥和旧摘要，需在独立恢复机按同一固定布局绑定。换仓、移交、密钥生成与托管均另行确认。

## 运行与处置

- 每 15 分钟检查，最多 90 秒抖动，错过多次只补一次检查，不补灌历史时间点。每 6 小时增量，满 7 天在下一次到期捕获时重建独立全量；非硬性 RPO。归档目录非阻塞排他锁、单实例、45 分钟超时、无立即重启；低 I/O、nice 14、75% CPU、490 MiB 内存、80 MiB 交换。不能保证避开转码，应避开计划构建和批量上传。长任务可能吞掉定时触发。
- 服务 stdout 是脱敏 JSON。退出 0 正常、1 拒绝或失败、2 需关注（可能已生成 verified 点）。`last_success_stamp`、`last_full_stamp`、`last_failure_stamp` 均为尝试开始的 Unix 纳秒，不冒充完成时刻；成功点以 `ready-` 发布为准。`status` 回读认证最新点及直接依赖，`plan` 只核算长度、保留依赖及增长，**不删文件**。只保留最新目录不足以恢复。`last_failure`、`failures`、`retry_after_seconds` 看失败与退避；失败间隔至少半小时、滚动六小时最多三次。`overdue` 为无点或满 7 小时，`full_overdue` 为独立全量满 7 天；心跳缺失或间隔达到 45 分钟报警，补跑也报告前次断档。首次 tick 建立心跳。
- 锁冲突、配置、凭据、时钟、挂载或服务未启动等可能没有 pending；同时看服务退出码、外部心跳和独立摘要，不能只看本机最后成功。无外部通知。`media busy/changed` 等待退避；`space`、`io`、`interrupted`、认证失败或连续过期先暂停排查。保留 pending、旧点、原仓和故障现场，禁强行改名、删除或反复强制 full。停用须独立确认暂停定时、确认无任务后关闭审批；不改网站，不动原有 GPG 备份。

## 恢复、回退与异地保障

- **离线单密钥工具**：在 `app/` 执行 `python3 -I -B scripts/build_restore_kit.py`，从输出目录另存打包后的 `restore.py` 和[恢复说明书](恢复说明书.md)，与密钥分开保管。用 `python3 -B tests/recovery.py --kit` 验证。仅适用于下载的独立副本，不访问云端、不替代生产 restore/gate 的审批与外部摘要要求。离线工具默认用密钥认证索引及对象，可选 `--sha256` 核对独立摘要；无独立记录不能证明最新性。

- 恢复先核外部索引摘要、解密认证全部对象，再在新目录落地，复核 SHA256、SQLite 完整性和外键、`post_likes`、历史版本及媒体。`.incomplete` 可能是明文，严禁启动。保留服务器草稿、私有原片、元数据及未完分片；不含浏览器本机草稿、配置、WAL/SHM 或 `.auth-epoch`。离线复核撤稿、账号、密码、降权和访客数据；匹配版本首次启动使用独立新授权代次，验证旧后台会话、阅读和分享授权失效。绝不覆盖现库或复制旧代次。见[恢复边界](RECOVERY.md)。
- 发布前 GPG 流程保持独立。`gate` 是可选的**额外**检查：外部已停写，最近 15 分钟内同一旧程序的独立 full、无后续失败、源内容未变且恢复成功。停站后若 WAL/SHM 消失则拒绝，不伪造文件、不绕过检查。SIGTERM 的 143 仅在确认预期信号、MainPID=0、原进程退出、cgroup 清空及端口关闭后才可认定停站，其他异常先中止。仅兼容且无新增或不可逆写入时考虑保留当前库及代次、只回退程序；否则保全两侧，另行确认差异和恢复目标。当前和保留程序分别核实签名、完整提交和结构，不凭版本名猜测，不自动切换。
- **本机不是异地。** 同机 Nextcloud 不算独立故障域。拟用独立私有 R2 桶，需不同故障域、独立云端授权及不可被源机删改的保留能力。按 `plan` 的 retained/allocated、未来一周、失败残留、版本开销和带宽/取回费用估算。仅传客户端加密的 ready 索引和完整依赖，先对象后索引；比对远端大小和逐对象密文摘要，失败有限重试，不发布缺件点、不删除本机点。独立保存可信摘要和密钥（与存储分开）；定期从远端取回到隔离机，按固定布局每月验证全量和增量恢复。目标、费用、密钥托管、上传、保留与删除均未授权。
