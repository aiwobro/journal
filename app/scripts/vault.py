"""Experimental encrypted export for isolated recovery labs, never the live site."""
import argparse
from contextlib import nullcontext
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import sys
import tempfile

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

import recovery
from recovery import CHUNK, DB, FILES, RESERVE, require

MAGIC = b'SHANWAI\x01'
HEADER = len(MAGIC) + 32 + 4  # magic, fresh HKDF salt, encrypted manifest's plaintext length
TAG = 16


def retained(dates, daily, weekly, monthly):
    """Newest snapshot per UTC day, ISO week, calendar month; overlaps count once."""
    keep = set()
    newest = sorted(set(dates), reverse=True)
    for count, bucket in [(daily, lambda d: d), (weekly, lambda d: d.isocalendar()[:2]),
                          (monthly, lambda d: (d.year, d.month))]:
        seen = set()
        for day in newest:
            if len(seen) >= count:
                break
            key = bucket(day)
            if key not in seen:
                seen.add(key)
                keep.add(day)
    return keep


def encrypted_size(manifest_size, files):
    def framed(n):
        return n + TAG * ((n + CHUNK - 1) // CHUNK)
    return HEADER + framed(manifest_size) + sum(framed(n) for n, _ in files.values())


def restore_space(manifest_size, files):
    # One decrypted backup, then one independent same-version restore.
    return manifest_size + 2 * sum(size for size, _ in files.values())


def plan(lab, expected, today, daily, weekly, monthly):
    require(1 <= daily <= 365 and 0 <= weekly <= 52 and 0 <= monthly <= 12, '保留参数超出一年模拟范围')
    report = recovery.verify(lab, expected)
    manifest_size = (lab/'backup/manifest.json').stat().st_size
    size = encrypted_size(manifest_size, report['files'])
    recovery_bytes = restore_space(manifest_size, report['files'])
    samples = [today - timedelta(days=i) for i in range(365)]
    keep = retained(samples, daily, weekly, monthly)
    total = size * len(keep)
    available = max(0, shutil.disk_usage(lab).free - RESERVE)
    return {'simulation_only': True, 'full_bytes': size, 'retained': len(keep),
            'retained_dates': sorted(d.isoformat() for d in keep), 'total_bytes': total,
            'available_after_reserve': available, 'shortfall_bytes': max(0, total - available),
            'unseal_and_restore_bytes': recovery_bytes,
            'restore_shortfall_bytes': max(0, recovery_bytes - available)}


def frames(key, header, decrypt=False):
    # The archive-specific key is never written. Frame 0 starts the manifest;
    # all other frames continue the same sequence in sorted file-name order.
    require(len(key) == 32, '需要独立的 32 字节演练密钥')
    salt = header[len(MAGIC):-4]
    # The authenticated format prefix also separates the key domains of SWB and continuity objects.
    subkey = HKDF(algorithm=hashes.SHA256(), length=32, salt=salt, info=header[:len(MAGIC)]).derive(key)
    cipher = AESGCM(subkey)
    operation = cipher.decrypt if decrypt else cipher.encrypt
    index = 0

    def transform(block):
        nonlocal index
        require(index < 2**32, '归档过大')
        nonce = index.to_bytes(12, 'big')
        index += 1
        return operation(nonce, block, header)
    return transform


def blocks(stream, size, tag=0):
    while size:
        n = min(CHUNK, size)
        block = stream.read(n + tag)
        require(len(block) == n + tag, '数据不完整')
        yield block
        size -= n


def unpack(path, key, expected, extract=False):
    length = recovery.regular(path)[1]
    with path.open('rb') as archive:
        header = archive.read(HEADER)
        require(len(header) == HEADER and header.startswith(MAGIC), '归档格式错误')
        n = int.from_bytes(header[-4:], 'big')
        require(0 < n <= 32 * CHUNK, '清单长度异常')
        decrypt = frames(key, header, decrypt=True)
        raw = b''.join(decrypt(block) for block in blocks(archive, n, TAG))
        require(hmac.compare_digest(hashlib.sha256(raw).hexdigest(), expected), '归档不匹配')
        report = json.loads(raw)
        files = report['files']
        require(report['format'] == 1 and isinstance(files, dict) and DB in files, '清单格式错误')
        for name, (size, checksum) in files.items():
            require(name == DB or FILES.fullmatch(name), '拒绝非预期归档路径')
            require(type(size) is int and size >= 0 and re.fullmatch('[a-f0-9]{64}', checksum), '清单条目异常')
        require(length == encrypted_size(n, files), '归档截断或有多余数据')
        if extract:
            require(shutil.disk_usage(recovery.RUNS).free > RESERVE + restore_space(n, files), '解密及恢复余量不足')
            lab = Path(tempfile.mkdtemp(prefix='recovery-', dir=recovery.RUNS))
            work = recovery.stage(lab, 'backup', n + sum(size for size, _ in files.values()))
        for name in sorted(files):
            size, expected_hash = files[name]
            checksum = hashlib.sha256()
            if extract:
                (work/name).parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            with ((work/name).open('xb') if extract else nullcontext()) as out:
                for block in blocks(archive, size, TAG):
                    plain = decrypt(block)
                    checksum.update(plain)
                    if extract:
                        out.write(plain)
            require(checksum.hexdigest() == expected_hash, '归档内容校验失败')
        require(not archive.read(1), '归档尾部异常')
    result = {'bytes': length, 'files': len(files), 'schema': report['schema']}
    if extract:
        items = recovery.inventory(work)
        require(recovery.hashes(work, items) == files and recovery.validate(work, items) == report['schema'], '还原校验失败')
        with (work.parent/'manifest.json').open('xb') as out:
            out.write(raw)
        work.rename(work.parent/'data')
        result['lab'] = lab.name
    return result


def seal(lab, key, expected):
    report = recovery.verify(lab, expected)
    src = lab/'backup'
    raw = (src/'manifest.json').read_bytes()
    require(hashlib.sha256(raw).hexdigest() == expected, '清单已改变')
    files = report['files']
    require(shutil.disk_usage(lab).free > encrypted_size(len(raw), files) + RESERVE, '磁盘余量不足')
    header = MAGIC + os.urandom(32) + len(raw).to_bytes(4, 'big')
    encrypt = frames(key, header)
    target = lab/'sealed'
    target.mkdir(mode=0o700)
    part = target/'.incomplete'
    with part.open('xb') as archive:
        archive.write(header)
        for offset in range(0, len(raw), CHUNK):
            archive.write(encrypt(raw[offset:offset+CHUNK]))
        for name in sorted(files):
            path = src/'data'/name
            require(recovery.regular(path)[1] == files[name][0], '备份文件已改变')
            with path.open('rb') as source:
                for block in blocks(source, files[name][0]):
                    archive.write(encrypt(block))
        archive.flush()
        os.fsync(archive.fileno())
    result = unpack(part, key, expected)
    part.rename(target/'snapshot.swb')
    return result


def run(action, name, expected, key=None, policy=(7, 4, 6)):
    require(re.fullmatch('[a-f0-9]{64}', expected), '需要可信的原始清单 SHA-256')
    with recovery.workspace(name) as lab:
        if action == 'plan':
            return plan(lab, expected, datetime.now(timezone.utc).date(), *policy)
        if action == 'seal':
            return seal(lab, key, expected)
        require(action in ('verify', 'unseal'), '未知操作')
        recovery.directory(lab/'sealed')
        path = lab/'sealed/snapshot.swb'
        # Authenticate even the last frame before creating any plaintext output.
        # The extraction pass rechecks every frame rather than trusting the first pass.
        result = unpack(path, key, expected)
        if action == 'verify':
            return result
        return unpack(path, key, expected, extract=True)


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['plan', 'seal', 'verify', 'unseal'])
    parser.add_argument('lab')
    parser.add_argument('--sha256', required=True)
    parser.add_argument('--policy', nargs=3, type=int, default=(7, 4, 6), metavar=('DAYS', 'WEEKS', 'MONTHS'))
    args = parser.parse_args()
    try:
        key = None
        if args.action != 'plan':
            require(not sys.stdin.isatty(), '仅从标准输入管道读取临时演练密钥')
            key = sys.stdin.buffer.read(33)
        print(json.dumps(run(args.action, args.lab, args.sha256, key, args.policy)))
    except (InvalidTag, ValueError, OSError, KeyError, TypeError, sqlite3.Error) as error:
        print('演练中止：', type(error).__name__, file=sys.stderr)
        sys.exit(1)
