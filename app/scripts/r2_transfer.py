"""Keyless uploader. The archive is immutable and read-only; checkpoints live separately."""
import hashlib
import json
import os
import re
import sqlite3
import time
import xml.etree.ElementTree as ET

import continuity as c
import recovery as r
from r2_s3 import PART, Failure, check, xml


def receipt(archive, stamp):
    folder = archive/'points'/('ready-'+stamp)
    r.directory(folder)
    files = [p for p in folder.iterdir() if p.name.startswith('transport-')]
    check(len(files) == 1 and r.regular(files[0])[1] <= c.MAX_INDEX, 'receipt')
    raw = files[0].read_bytes()
    check(files[0].name == 'transport-'+hashlib.sha256(raw).hexdigest(), 'receipt')
    point, full, rows, size, sha = json.loads(raw)
    check(point == stamp and re.fullmatch(c.STAMP, full) and full <= point and
          0 < len(rows) <= c.MAX_FILES and size <= c.MAX_INDEX+1024, 'receipt')
    seen = set()
    for origin, number, length, digest in rows:
        check(re.fullmatch(c.STAMP, origin) and full <= origin <= stamp and type(number) is int and
              0 <= number < c.MAX_FILES and (origin, number) not in seen, 'receipt')
        seen.add((origin, number))
    check(any(origin == stamp for origin, _ in seen), 'receipt')
    rows.append([stamp, 'index', size, sha])  # publication barrier: always last
    for _, _, length, digest in rows:
        check(type(length) is int and 60 <= length <= 2**32+65580 and re.fullmatch(c.SHA, digest), 'receipt')
    return full, rows


def open_state(path, *, readonly=False):
    if os.path.lexists(path):
        r.regular(path)
        if readonly:
            db = sqlite3.connect(path.as_uri()+'?mode=ro', uri=True, timeout=0)
            db.execute('PRAGMA trusted_schema=OFF')
            return db
    db = sqlite3.connect(':memory:' if readonly else path, isolation_level=None, timeout=0)
    db.execute('PRAGMA trusted_schema=OFF')
    db.execute('CREATE TABLE IF NOT EXISTS attempts (id INTEGER PRIMARY KEY, started INTEGER, failures INTEGER, reason TEXT)')
    db.execute('CREATE TABLE IF NOT EXISTS parts (name TEXT PRIMARY KEY, sha TEXT, upload TEXT, tags TEXT)')
    db.execute('CREATE TABLE IF NOT EXISTS done (stamp TEXT PRIMARY KEY, sha TEXT, base TEXT, bytes INTEGER, verified INTEGER)')
    return db


def multipart(client, db, name, stream, digest):
    saved = db.execute('SELECT sha,upload,tags FROM parts WHERE name=?', (name,)).fetchone()
    if saved:
        check(saved[0] == digest, 'local mismatch')
    if saved and saved[1]:
        upload, tags = saved[1], json.loads(saved[2])
    else:
        status, body = client.request('POST', name, params={'uploads': ''})
        check(status == 200, 'multipart')
        upload, tags = xml(body).findtext('UploadId'), []
        check(upload and len(upload) <= 2048, 'multipart')
        db.execute('INSERT OR REPLACE INTO parts VALUES (?,?,?,?)', (name, digest, upload, '[]'))

    def valid(status):
        if status == 404:  # Expired/consumed ID. Next attempt starts with HEAD.
            db.execute("UPDATE parts SET upload='' WHERE name=?", (name,))
            raise Failure('multipart expired')

    complete = ET.Element('CompleteMultipartUpload')
    n = 0
    while chunk := stream.read(PART):
        n += 1
        if n > len(tags):
            status, tag = client.request('PUT', name, params={'uploadId': upload, 'partNumber': str(n)}, body=chunk)
            valid(status)
            check(status == 200 and tag and len(tag) <= 128, 'multipart')
            tags.append(tag)
            db.execute('UPDATE parts SET tags=? WHERE name=?', (json.dumps(tags), name))
        part = ET.SubElement(complete, 'Part')
        ET.SubElement(part, 'PartNumber').text = str(n)
        ET.SubElement(part, 'ETag').text = tags[n-1]
    check(n == len(tags), 'multipart')
    status, raw = client.request('POST', name, params={'uploadId': upload}, body=ET.tostring(complete), create=True)
    valid(status)
    if status == 200:
        check(xml(raw).tag == 'CompleteMultipartUploadResult', 'multipart')
    else:
        check(status in (409, 412), 'multipart')


def transfer(client, db, source, name, size, digest):
    status, length = client.request('HEAD', name)
    if status == 404:
        r.directory(source.parent)
        check(r.regular(source)[1] == size, 'local mismatch')
        with os.fdopen(os.open(source, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as stream:
            check(stream.read(len(c.MAGIC)) == c.MAGIC, 'local mismatch')
            stream.seek(0)
            check(hashlib.file_digest(stream, 'sha256').hexdigest() == digest, 'local mismatch')
            stream.seek(0)
            if size > PART:
                multipart(client, db, name, stream, digest)
            else:
                data = stream.read(size+1)
                check(len(data) == size and hashlib.sha256(data).hexdigest() == digest, 'local mismatch')
                result, _ = client.request('PUT', name, body=data, create=True)
                check(result in (200, 409, 412), 'remote')
    else:
        check(status == 200 and length == size, 'remote mismatch')
    # Never trust an ETag, user metadata, successful PUT, or a conditional conflict as proof.
    client.verify(name, size, digest)
    return status == 404


def sync(archive, db, config, client=None):
    first, mode = config['first'], config['mode']
    check(mode in ('plan', 'sync', 'audit'), 'configuration')
    ready, _ = c.history(archive)
    check(first in ready, 'anchor')
    ready = ready[ready.index(first):]
    check(int(ready[-1]) <= time.time_ns(), 'clock')
    base, anchor = receipt(archive, first)
    check(first == base and anchor[-1][-1] == config['first_sha256'], 'anchor')
    done = list(db.execute('SELECT stamp,sha,base,bytes,verified FROM done ORDER BY stamp'))
    check([row[0] for row in done] == ready[:len(done)] and
          (not done or done[0][1] == config['first_sha256']), 'history')
    allocated = sum(row[3] for row in done)
    todo = ready[len(done):]
    result = dict(state=mode, uploaded=0, verified_objects=0)
    if mode == 'plan':
        # No network and no pruning. Estimate only this prefix; not an account bill.
        estimate = allocated
        for stamp in todo:
            full, rows = receipt(archive, stamp)
            check(full >= first, 'anchor')
            estimate += sum(row[2] for row in rows if row[0] == stamp)
        result.update(projected_bytes=estimate, over_budget=estimate > config['max_bytes'])
    elif mode == 'audit' or todo:
        # One generation per invocation; no upload ever holds the local capture lock.
        if mode == 'audit':
            check(done, 'missing remote')
        stamp = done[-1][0] if mode == 'audit' else todo[0]
        full, rows = receipt(archive, stamp)
        check(full >= first and (full == stamp or done and full == done[-1][2]), 'anchor')
        size = sum(row[2] for row in rows if row[0] == stamp)
        if mode == 'sync':
            check(allocated+size <= config['max_bytes'], 'budget')
        else:
            check(done[-1][1] == rows[-1][-1], 'history')
        for origin, number, length, digest in rows:
            path = f'points/ready-{origin}/{number}'
            name = f'v1/{first}/full-{full}/{path}'
            if mode == 'audit':
                client.verify(name, length, digest)
            else:
                result['uploaded'] += int(transfer(client, db, archive/path, name, length, digest))
            result['verified_objects'] += 1
        if mode == 'sync':
            entry = (stamp, rows[-1][-1], full, size, time.time_ns())
            db.execute('INSERT INTO done VALUES (?,?,?,?,?)', entry)
            done.append(entry)
            allocated += size
    now = time.time_ns()
    age = now-int(done[-1][0]) if done else None
    check(age is None or age >= 0, 'clock')
    result.update(pending=len(ready)-len(done), verified_bytes=allocated,
                  overdue=age is None or age >= 8*c.HOUR, retries=client.retries if client else 0)
    if done:
        stamp, sha, full, _, verified = done[-1]
        result.update(verified_stamp=stamp, sha256=sha, full_stamp=full, completed_ns=verified)
    return result
