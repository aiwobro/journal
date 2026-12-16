"""Extra checks for tests/recovery.py --vault. Keys and damage are test-only."""
from datetime import date, timedelta
from pathlib import Path
import secrets
import tempfile
from unittest.mock import patch

from cryptography.exceptions import InvalidTag
import recovery
import vault


def reject(fn):
    try:
        fn()
    except (InvalidTag, ValueError, FileExistsError):
        return
    raise AssertionError('invalid operation accepted')


def exercise(lab, sha):
    day = date(2025, 1, 1)
    dates = [day - timedelta(days=i) for i in range(365)]
    assert vault.retained(dates, 1, 1, 1) == {day}
    assert vault.retained(dates, 1, 2, 2) == {day, date(2024, 12, 31), date(2024, 12, 29)}
    assert vault.retained(dates, 7, 0, 0) == set(dates[:7])
    assert vault.retained([date(2024, 2, 29), date(2024, 2, 28)], 1, 1, 1) == {date(2024, 2, 29)}
    before = recovery.inventory(lab/'backup/data')
    plan = vault.run('plan', lab.name, sha)
    assert plan['total_bytes'] == plan['retained'] * plan['full_bytes']
    assert not (lab/'sealed').exists() and recovery.inventory(lab/'backup/data') == before
    reject(lambda: vault.run('plan', lab.name, sha, policy=(0, 0, 0)))
    key = secrets.token_bytes(32)
    with patch('vault.shutil.disk_usage') as usage:
        usage.return_value.free = vault.RESERVE + 1
        assert vault.run('plan', lab.name, sha)['shortfall_bytes'] == plan['total_bytes'] - 1
        reject(lambda: vault.run('seal', lab.name, sha, key))
    assert not (lab/'sealed').exists()
    reject(lambda: vault.run('seal', lab.name, sha, b'short'))
    result = vault.run('seal', lab.name, sha, key)
    reject(lambda: vault.run('seal', lab.name, sha, key))
    archive = lab/'sealed/snapshot.swb'
    assert not archive.stat().st_mode & 0o077
    blob = archive.read_bytes()
    assert len(blob) == result['bytes'] == plan['full_bytes']
    for value in [key, b'TEST-RESTRICTED', b'SQLite format 3', b'media/demo.webp', b'x'*64]:
        assert value not in blob
    print('PASS read-only calendar retention, capacity guard and encrypted export:', len(blob), 'bytes')

    # Start with just the sealed file, no dependency on the original backup.
    detached = Path(tempfile.mkdtemp(prefix='recovery-', dir=recovery.RUNS))
    (detached/'sealed').mkdir()
    path = detached/'sealed/snapshot.swb'
    path.write_bytes(blob)
    assert vault.run('verify', detached.name, sha, key) == result
    reject(lambda: vault.run('unseal', detached.name, sha, secrets.token_bytes(32)))
    reject(lambda: vault.run('unseal', detached.name, '0'*64, key))
    with patch('vault.shutil.disk_usage') as usage, patch('vault.tempfile.mkdtemp') as create:
        usage.return_value.free = vault.RESERVE + plan['unseal_and_restore_bytes'] - 1
        reject(lambda: vault.run('unseal', detached.name, sha, key))
        create.assert_not_called()
    unpacked = vault.run('unseal', detached.name, sha, key)
    assert unpacked['lab'] != lab.name
    assert recovery.run('restore', unpacked['lab'], sha)['schema'] == result['schema']
    target = recovery.RUNS/unpacked['lab']
    assert (target/'backup/manifest.json').read_bytes() == (lab/'backup/manifest.json').read_bytes()
    assert recovery.hashes(target/'restored/data', before) == recovery.hashes(lab/'backup/data', before)
    for damaged in [blob[:-1], blob+b'!', bytes([blob[0]^1])+blob[1:]]:
        path.write_bytes(damaged)
        reject(lambda: vault.run('verify', detached.name, sha, key))
    for pos in [vault.HEADER, len(blob)//2, len(blob)-1]:
        path.write_bytes(blob[:pos]+bytes([blob[pos]^1])+blob[pos+1:])
        reject(lambda: vault.run('verify', detached.name, sha, key))
    with patch('vault.tempfile.mkdtemp') as create:
        reject(lambda: vault.run('unseal', detached.name, sha, key))
        create.assert_not_called()
    assert vault.run('verify', lab.name, sha, key) == result
    print('PASS no plaintext staging on late authentication failure or low recovery space')
    print('PASS independent decrypt/restore, wrong key, wrong digest, header, tamper, truncation and extra bytes')
    return target
