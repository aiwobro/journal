"""Offline SWPOINT recovery from a downloaded, private directory. No production bindings."""
import argparse
from datetime import datetime, timezone
import os
from pathlib import Path
import re
import stat
import sys

import continuity as c
import recovery as r
from recovery import require


def local_name(value):
    path = Path(value)
    require(not path.is_absolute() and len(path.parts) == 1 and path.name not in ('..', 'restored'), 'path')
    return path.name


def read_key(path):
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(fd, 'rb') as stream:
        info = os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and info.st_uid == os.geteuid() and info.st_nlink == 1 and
                not info.st_mode & 0o077 and info.st_size == 32, 'key')
        key = stream.read(33)
        require(len(key) == 32, 'key')
        return key


def label(stamp):
    date = datetime.fromtimestamp(int(stamp)//10**9, timezone.utc)
    return f'{date:%Y-%m-%d %H:%M:%S} UTC  {stamp}'


def recover(args):
    stage = '请在独立的 0700 私有目录运行，仅使用该目录内的密钥文件和备份子目录。'
    try:
        root = Path.cwd()
        for protected in ('/opt/shanwai', '/var/backups/shanwai', '/etc/shanwai-backup',
                          '/var/lib/shanwai-backup', '/run/shanwai-continuity', '/run/credentials'):
            require(not root.is_relative_to(protected), 'path')
        r.directory(root)
        require(not root.stat().st_mode & 0o077, 'private')
        backup = root/local_name(args.backup)
        key_path = root/local_name(args.key)
        require(key_path.suffix == '.key' and backup != key_path, 'path')
        stage = '请检查 backup/points/ready-编号/ 目录结构。仅支持持续备份，不支持 GPG 或 .swb。'
        r.directory(backup)
        require(not os.path.lexists(backup/'.online-v1'), 'live archive')
        ready, pending = c.history(backup)
        require(ready and not pending, 'points')
        points = backup/'points'
        if args.list:
            print('本地候选（仅目录名，尚未认证；缺索引的目录可能仅提供依赖）：')
            for stamp in reversed(ready):
                path = points/('ready-'+stamp)/'index'
                if os.path.lexists(path):
                    r.regular(path)
                    print(label(stamp))
                else:
                    print(label(stamp), '缺索引')
            return 0
        stage = '所选编号不存在或摘要格式错误，请用 --list 核对。'
        stamp = ready[-1] if args.stamp is None else args.stamp
        require(stamp in ready and (args.sha256 is None or re.fullmatch(c.SHA, args.sha256)), 'selection')
        folder = points/('ready-'+stamp)
        stage = '密钥不可用。请使用本人所有的 32 字节 .key 普通文件，权限 0600 或 0400，不接受链接。'
        key = read_key(key_path)
        stage = '索引认证失败。请核对密钥、所选索引及可信摘要；不会自动改用更旧的备份。'
        index, digest = c.load_index(folder, stamp, key, args.sha256)
        require(index['schema'] == 'v6.5', 'schema')
        print('已认证索引：', label(stamp))
        print('程序提交：', index['release'])
        print('索引 SHA256：', digest)
        if not args.sha256:
            print('未指定外部摘要，请核对时间；无法判断是否缺少更晚的备份。')
        if not args.verify_only:
            stage = 'restored 已存在或空间不足。请换用全新私有目录，并预留恢复空间及 3 GiB 余量。'
            require(not os.path.lexists(root/'restored'), 'destination')
            c.space(root, c.restore_size(index))
        stage = '密文缺失、损坏或不可读。请补齐该时间点引用的所有历史对象。'
        c.verify_objects(folder, index, key)
        if args.verify_only:
            print('密文及全部依赖认证通过。未写出明文，尚未检查恢复库。')
            return 0
        stage = '恢复未完成。禁止使用 .incomplete；请隔离保管现场，在新目录重试。'
        c.recover(folder, index, key, destination=root)
        print('恢复及校验完成：restored/data/。请保持离线，核对账号、权限和撤稿记录后再考虑使用。')
        return 0
    except Exception:
        print('恢复中止：'+stage, file=sys.stderr)
        return 1


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description='山外手记 · 离线恢复（默认选择本地最新编号，不联网、不覆盖）',
                                     allow_abbrev=False)
    parser.add_argument('--key', default='shanwai-backup.key', help='本目录的 .key 文件名')
    parser.add_argument('--backup', default='backup', help='本目录的备份子目录名')
    parser.add_argument('--stamp', help='指定备份编号')
    parser.add_argument('--sha256', help='可选：另存的可信索引摘要')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--list', action='store_true', help='只列出本地候选时间点')
    mode.add_argument('--verify-only', action='store_true', help='只认证索引及密文，不写出明文')
    sys.exit(recover(parser.parse_args()))
