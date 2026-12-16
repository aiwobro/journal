"""Known SQLite structures, independent of column order after ALTER TABLE."""
import hashlib
import json
from pathlib import Path

MIGRATIONS = Path(__file__).resolve().parents[1] / 'migrations'
# Fingerprints of schema metadata only, not database pages or user content.
SCHEMAS = {
    'v5.3': '7140176c560626255c919a16160dba17b2ac845040754df0abf6d62da05b963a',
    'v5.4': '8b93624bd0712a104a8e95fcdfba6628b7629312c183e9703019708c89142da2',
    'v6.1': '451053d29c315234b5ca2f9022a782447097b663de9a46b35400c0b93dcc31d6',
    'v6.2': '434614f7a79e7abfccbd2e4ffca6245cf830fb52fa83cb6443113c5024c8923d',
    'v6.3': '541cf70925cc74b71af81599eacbde6fcda0d02149be7e37a1d5ddaf895b53b6',
    'v6.4': '3dda3cf951028f0de037f3ebc867e49b449e3edbbee52b660aebc23c3f98a085',
    'v6.5': '2f40cb136068aff05f4d11e8874654f36a5c617fe84c4b24fda557b79fdf4860',
}


def fingerprint(db):
    definitions = []
    for name, kind, ddl in db.execute("SELECT name,type,sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' ORDER BY name"):
        if kind != 'table':
            if kind != 'index':
                raise ValueError('不支持的数据库对象')
            continue
        columns = sorted(row[1:] for row in db.execute('SELECT * FROM pragma_table_xinfo(?)', (name,)))
        keys = {}
        for group, *fields in db.execute('SELECT * FROM pragma_foreign_key_list(?)', (name,)):
            keys.setdefault(group, []).append(fields)
        indexes = []
        for _, idx, unique, origin, partial in db.execute('SELECT * FROM pragma_index_list(?)', (name,)):
            parts = list(db.execute('SELECT name,desc,coll,key FROM pragma_index_xinfo(?) ORDER BY seqno', (idx,)))
            where = db.execute('SELECT sql FROM sqlite_schema WHERE name=?', (idx,)).fetchone()[0] if partial else None
            indexes.append((idx, unique, origin, parts, where))
        definitions.append((name, columns, sorted(keys.values()), sorted(indexes), 'AUTOINCREMENT' in ddl.upper()))
    return hashlib.sha256(json.dumps(definitions, separators=(',', ':')).encode()).hexdigest()


def identify(db):
    digest = fingerprint(db)
    if db.execute('PRAGMA user_version').fetchone()[0] == 0:
        for version, expected in SCHEMAS.items():
            if digest == expected:
                return version
    raise ValueError('数据库版本未知或结构不匹配，禁止升级')


def upgrade_copy(db):
    """Only called on a fresh, unpublished restore. Never guess or retry a step."""
    versions = list(SCHEMAS)
    start = versions.index(identify(db))
    if start == len(versions) - 1:
        raise ValueError('已经是最新数据库结构')
    db.execute('PRAGMA foreign_keys=ON')
    for target in versions[start + 1:]:
        db.executescript((MIGRATIONS / f'{target}.sql').read_text(encoding='utf8'))
        if db.in_transaction or identify(db) != target or db.execute('PRAGMA foreign_key_check').fetchone():
            raise ValueError('升级后结构或外键检查失败')
    return versions[-1]
